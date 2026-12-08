export * from './gestaoImportacaoCore'
import { collection, doc, getDocs, query, serverTimestamp, setDoc, where, writeBatch } from 'firebase/firestore'
import { db } from '../lib/firebase'
import type { Protocolo } from './gestaoContratos'
import {
  normalizeKey,
  planejarGrupoImportacao,
  protocoloImportKey,
  type ImportPreview,
  type ImportResult,
} from './gestaoImportacaoCore'

export const importarProtocolosEPontos = async (contratoId: string, preview: ImportPreview): Promise<ImportResult> => {
  const existing = (await getDocs(query(collection(db, 'gestaoProtocolos'), where('contratoId', '==', contratoId)))).docs.map((item) => ({ id: item.id, ...item.data() }) as Protocolo)
  const result: ImportResult = { importados: 0, pontosCriados: 0, pontosIgnorados: 0, erros: [] }
  for (const group of preview.protocolos) {
    try {
      const protocol = existing.find((item) => protocoloImportKey(item) === group.key)
      const currentPoints = protocol
        ? (await getDocs(query(collection(db, 'gestaoPontos'), where('contratoId', '==', contratoId), where('protocoloId', '==', protocol.id)))).docs.map((item) => normalizeKey(String(item.data().codigo)))
        : []
      const planejamento = planejarGrupoImportacao(group, protocol, currentPoints)
      result.pontosIgnorados += planejamento.codigosIgnorados.length
      if (planejamento.excedeLimite) {
        throw new Error(`Limite de ${planejamento.limitePontos} pontos novos por gravação atômica${protocol ? ' em protocolo existente' : ' em protocolo novo'}. Divida a planilha.`)
      }
      if (protocol && !planejamento.pontosNovos.length && group.pontos.length) continue
      const protocolRef = protocol ? doc(db, 'gestaoProtocolos', protocol.id) : doc(collection(db, 'gestaoProtocolos'))
      if (!protocol) {
        await setDoc(protocolRef, {
          titulo: group.input.titulo.trim(),
          concessionaria: group.input.concessionaria.trim(),
          rodovia: group.input.rodovia.trim(),
          numero: group.input.numero?.trim() || '',
          ...(group.input.processoAnaliseId?.trim() ? { processoAnaliseId: group.input.processoAnaliseId.trim() } : {}),
          ...(group.input.previsao ? { previsao: group.input.previsao } : {}),
          ...(group.input.realizadoEm ? { realizadoEm: group.input.realizadoEm } : {}),
          contratoId,
          etapa: 'planejamento',
          status: 'nao_iniciado',
          createdAt: serverTimestamp(),
        })
      }
      if (!planejamento.pontosNovos.length) {
        if (!protocol) {
          existing.push({ id: protocolRef.id, contratoId, titulo: group.input.titulo, concessionaria: group.input.concessionaria, rodovia: group.input.rodovia, etapa: 'planejamento', status: 'nao_iniciado' })
          result.importados += 1
        }
        continue
      }
      const batch = writeBatch(db)
      planejamento.pontosNovos.forEach((point) => {
        batch.set(doc(collection(db, 'gestaoPontos')), { ...point, contratoId, protocoloId: protocolRef.id })
      })
      await batch.commit()
      if (!protocol) existing.push({ id: protocolRef.id, contratoId, titulo: group.input.titulo, concessionaria: group.input.concessionaria, rodovia: group.input.rodovia, etapa: 'planejamento', status: 'nao_iniciado' })
      result.importados += 1
      result.pontosCriados += planejamento.pontosNovos.length
    } catch (error) {
      result.erros.push({ protocolo: group.input.titulo, erro: error instanceof Error ? error.message : 'Erro ao importar grupo.' })
    }
  }
  return result
}