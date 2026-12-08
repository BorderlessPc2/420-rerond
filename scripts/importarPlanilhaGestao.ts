/**
 * Importa planilha completa (protocolos + pontos) para um contrato existente.
 *
 * Uso:
 *   npx tsx scripts/importarPlanilhaGestao.ts --arquivo "C:\path\planilha.xlsx" --contrato midialand
 *   npx tsx scripts/importarPlanilhaGestao.ts --arquivo planilha.xlsx --contrato-id <id> --dry-run
 */
import { readFileSync, existsSync } from 'node:fs'
import path from 'node:path'
import dotenv from 'dotenv'
import { createRequire } from 'node:module'
const require = createRequire(import.meta.url)
const XLSX = require('xlsx') as typeof import('xlsx')
import { cert, getApps, initializeApp } from 'firebase-admin/app'
import { FieldValue, getFirestore } from 'firebase-admin/firestore'
import {
  agruparLinhasImportacao,
  planejarGrupoImportacao,
  protocoloImportKey,
  normalizeKey,
  type RawImportRow,
} from '../src/services/gestaoImportacaoCore'

dotenv.config({ path: path.resolve(process.cwd(), '.env'), override: true })

const args = process.argv.slice(2)
const getArg = (flag: string) => {
  const index = args.indexOf(flag)
  return index >= 0 ? args[index + 1] : undefined
}
const arquivo = getArg('--arquivo')
const contratoIdArg = getArg('--contrato-id')
const contratoBusca = getArg('--contrato')?.toLowerCase()
const dryRun = args.includes('--dry-run')
const listContratos = args.includes('--list-contratos')
const limparPontosSemProtocolo = args.includes('--limpar-pontos-sem-protocolo')

if (!arquivo && !args.includes('--list-contratos')) {
  console.error('Informe --arquivo com o caminho do .xlsx')
  process.exit(1)
}

const initAdmin = () => {
  if (getApps().length > 0) return
  const configured = process.env.GOOGLE_APPLICATION_CREDENTIALS?.trim()
  const serviceAccountPath = configured
    ? path.isAbsolute(configured) ? configured : path.resolve(process.cwd(), configured)
    : path.resolve(process.cwd(), 'firebase-service-account.json')
  if (!existsSync(serviceAccountPath)) {
    throw new Error(`Service account não encontrado: ${serviceAccountPath}`)
  }
  const serviceAccount = JSON.parse(readFileSync(serviceAccountPath, 'utf8')) as {
    project_id: string; client_email: string; private_key: string
  }
  initializeApp({
    credential: cert({
      projectId: serviceAccount.project_id,
      clientEmail: serviceAccount.client_email,
      privateKey: serviceAccount.private_key,
    }),
    projectId: process.env.FIREBASE_PROJECT_ID ?? serviceAccount.project_id,
  })
}

const lerPlanilha = (filePath: string) => {
  const workbook = XLSX.readFile(filePath)
  const sheetName =
    workbook.SheetNames.find((name) => /importa|pontos/i.test(name.normalize('NFD').replace(/[\u0300-\u036f]/g, ''))) ??
    workbook.SheetNames[0]
  const rows = XLSX.utils
    .sheet_to_json<Record<string, unknown>>(workbook.Sheets[sheetName], { defval: '' })
    .map((row) => Object.fromEntries(Object.entries(row).filter(([key]) => !key.startsWith('__EMPTY'))))
  const linhas = rows.map((row, index) => ({ ...row, linha: index + 2 }) as RawImportRow)
  return { sheetName, linhas }
}

const contratoSearchHaystack = (data: FirebaseFirestore.DocumentData) =>
  [data.nome, data.numero, data.objeto, data.vigenciaInicio, data.vigenciaFim, data.observacoes]
    .filter(Boolean)
  .join(' ')
    .toLowerCase()

const resolveContratoId = async (db: FirebaseFirestore.Firestore) => {
  if (contratoIdArg) return contratoIdArg
  if (!contratoBusca) throw new Error('Informe --contrato-id ou --contrato (trecho do nome)')
  const snap = await db.collection('gestaoContratos').get()
  const matches = snap.docs.filter((doc) => contratoSearchHaystack(doc.data()).includes(contratoBusca))
  if (matches.length === 0) {
    throw new Error(`Nenhum contrato encontrado para "${contratoBusca}". Disponíveis: ${snap.docs.map((d) => d.data().nome).join(', ')}`)
  }
  if (matches.length > 1) {
    console.log('Vários contratos encontrados; usando o primeiro:', matches.map((d) => ({ id: d.id, ...d.data() })))
  }
  return matches[0].id
}

async function main() {
  initAdmin()
  const db = getFirestore()
  if (listContratos) {
    const snap = await db.collection('gestaoContratos').get()
    snap.docs.forEach((doc) => console.log(doc.id, doc.data().nome, doc.data().numero, doc.data().vigenciaInicio, doc.data().vigenciaFim))
    return
  }
  const resolvedPath = path.isAbsolute(arquivo) ? arquivo : path.resolve(process.cwd(), arquivo)
  const { sheetName, linhas } = lerPlanilha(resolvedPath)
  const preview = agruparLinhasImportacao(linhas)
  const contratoId = await resolveContratoId(db)

  const contratoDoc = await db.collection('gestaoContratos').doc(contratoId).get()
  console.log(
    JSON.stringify(
      {
        contratoId,
        contratoNome: contratoDoc.data()?.nome,
        aba: sheetName,
        protocolos: preview.protocolos.length,
        pontos: preview.protocolos.reduce((n, g) => n + g.pontos.length, 0),
        linhasInvalidas: preview.linhasInvalidas.length,
        dryRun,
      },
      null,
      2,
    ),
  )

  if (preview.linhasInvalidas.length) {
    console.error('Primeiras linhas inválidas:', preview.linhasInvalidas.slice(0, 5))
    process.exit(1)
  }

  if (dryRun) return

  if (limparPontosSemProtocolo) {
    const orfaos = await db.collection('gestaoPontos').where('contratoId', '==', contratoId).where('protocoloId', '==', null).get()
    if (orfaos.size) {
      let deleted = 0
      const chunkSize = 400
      const refs = orfaos.docs.map((item) => item.ref)
      for (let i = 0; i < refs.length; i += chunkSize) {
        const batch = db.batch()
        refs.slice(i, i + chunkSize).forEach((ref) => batch.delete(ref))
        await batch.commit()
        deleted += Math.min(chunkSize, refs.length - i)
      }
      console.log(JSON.stringify({ pontosOrfaosRemovidos: deleted }, null, 2))
    }
  }

  const existing = (await db.collection('gestaoProtocolos').where('contratoId', '==', contratoId).get()).docs.map(
    (item) => ({ id: item.id, ...item.data() }) as { id: string; titulo: string; concessionaria: string; rodovia: string; numero?: string },
  )

  let importados = 0
  let pontosCriados = 0
  let pontosIgnorados = 0

  for (const group of preview.protocolos) {
    const protocol = existing.find((item) => protocoloImportKey(item) === group.key)
    const currentPoints = protocol
      ? (
          await db
            .collection('gestaoPontos')
            .where('contratoId', '==', contratoId)
            .where('protocoloId', '==', protocol.id)
            .get()
        ).docs.map((item) => normalizeKey(String(item.data().codigo)))
      : []
    const planejamento = planejarGrupoImportacao(group, protocol, currentPoints)
    pontosIgnorados += planejamento.codigosIgnorados.length
    if (planejamento.excedeLimite) {
      throw new Error(`Limite de pontos excedido no protocolo ${group.input.titulo}`)
    }
    if (protocol && !planejamento.pontosNovos.length && group.pontos.length) continue

    const protocolRef = protocol ? db.collection('gestaoProtocolos').doc(protocol.id) : db.collection('gestaoProtocolos').doc()
    if (!protocol) {
      await protocolRef.set({
        titulo: group.input.titulo.trim(),
        concessionaria: group.input.concessionaria.trim(),
        rodovia: group.input.rodovia.trim(),
        numero: group.input.numero?.trim() || '',
        contratoId,
        etapa: 'planejamento',
        status: 'nao_iniciado',
        createdAt: FieldValue.serverTimestamp(),
      })
      existing.push({
        id: protocolRef.id,
        titulo: group.input.titulo,
        concessionaria: group.input.concessionaria,
        rodovia: group.input.rodovia,
        numero: group.input.numero,
      })
    }

    if (!planejamento.pontosNovos.length) {
      if (!protocol) importados += 1
      continue
    }

    const batch = db.batch()
    planejamento.pontosNovos.forEach((point) => {
      const ref = db.collection('gestaoPontos').doc()
      batch.set(ref, { ...point, contratoId, protocoloId: protocolRef.id })
    })
    await batch.commit()
    importados += 1
    pontosCriados += planejamento.pontosNovos.length
  }

  console.log(JSON.stringify({ importados, pontosCriados, pontosIgnorados }, null, 2))
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})