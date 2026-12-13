import { addDoc, collection, deleteDoc, deleteField, doc, getDoc, getDocs, query, runTransaction, serverTimestamp, updateDoc, where, writeBatch, type WriteBatch } from 'firebase/firestore'
import { deleteObject, getDownloadURL, ref, uploadBytes } from 'firebase/storage'
import { auth, db, storage } from '../lib/firebase'
import { validarInputPonto, validarInputProtocolo, validarInputContrato, type ContratoInput, type PontoInput, type ProtocoloInput } from './gestaoValidacao'
import { ehReinicio, progressoEtapaFluxo, type Etapa } from './gestaoFluxoGrafo'
import { validarCombinacaoEtapaStatus, validarTransicao } from './gestaoTransicoes'
import type { GestaoDashboardConfig } from './gestaoDashboardConfig'
import type { StatusPersonalizado } from './gestaoStatusCatalogo'
import { anexoGestaoPermitido, mimeAnexoGestao } from './gestaoAnexos'

export type SituacaoContrato = 'ativo' | 'suspenso' | 'encerrado'

export type Contrato = {
  id: string
  nome: string
  clienteId?: string
  numero?: string
  objeto?: string
  vigenciaInicio?: string
  vigenciaFim?: string
  situacao?: SituacaoContrato
  observacoes?: string
  dashboardConfig?: GestaoDashboardConfig
  statusPersonalizados?: StatusPersonalizado[]
  createdAt?: unknown
}
export type { Etapa } from './gestaoFluxoGrafo'
export type Situacao = 'nao_iniciado' | 'em_andamento' | 'em_analise' | 'em_correcao' | 'aguardando_terceiros' | 'paralisado' | 'aprovado_concessionaria' | 'concluido'
export type MovimentoLink = { url: string; rotulo?: string }
export type Protocolo = {
  id: string; contratoId: string; titulo: string; concessionaria: string; rodovia: string
  numero?: string; etapa: Etapa; status: Situacao | string; previsao?: string; realizadoEm?: string
  processoAnaliseId?: string; rodada?: number; createdAt?: unknown
}
export type Ponto = {
  id: string; contratoId: string; protocoloId: string | null; codigo: string; estado: string
  concessionaria: string; rodovia: string; km: string; tipo: 'regularizacao' | 'nova_implantacao'
  resultado?: 'regularizado' | 'aprovado_implantacao'; latitude?: number; longitude?: number
  precisao?: 'confirmada' | 'aproximada'; previsao?: string; realizadoEm?: string
}
export type Movimento = {
  id: string; tipo: string; em: string; autor: string; observacao: string
  etapa: Etapa; status: Situacao | string; anexos: { nome: string; url: string }[]
  links?: MovimentoLink[]; rodada?: number; createdAt?: unknown
}
export type { ContratoInput, PontoInput, ProtocoloInput } from './gestaoValidacao'

export const validarProtocoloInput = (input: ProtocoloInput): string | null => validarInputProtocolo(input)[0] ?? null
export const validarCoordenadas = (latitude?: number, longitude?: number): string | null => validarInputPonto({ codigo: 'x', estado: 'x', km: 'x', tipo: 'nova_implantacao', concessionaria: '', rodovia: '', latitude, longitude }, { concessionaria: '', rodovia: '' }).find((error) => error === 'Coordenadas inválidas.') ?? null
export const validarPontoInput = (input: PontoInput, protocolo?: Pick<Protocolo, 'concessionaria' | 'rodovia'>): string | null => validarInputPonto(input, protocolo)[0] ?? null
export const validarEdicaoPonto = (input: PontoInput, protocolo: Pick<Protocolo, 'concessionaria' | 'rodovia'>) => validarInputPonto(input, protocolo)

export {
  aplicarIntencaoTransicao,
  descreverTransicao,
  listarEtapasPermitidas,
  listarSituacoesAlcancaveis,
  motivoTransicaoIndisponivel,
  validarCombinacaoEtapaStatus,
  validarConclusaoProtocolo,
  validarTransicao,
} from './gestaoTransicoes'
export type { DescricaoTransicao, IntencaoTransicao, SituacaoAlcancavel } from './gestaoTransicoes'

export const progressoEtapa = (etapa: Etapa) => {
  const p = progressoEtapaFluxo(etapa)
  return { indice: p.indice, total: p.total, percentual: p.percentual }
}

export const ordenarMovimentosCronologico = <T extends Pick<Movimento, 'em' | 'id'>>(lista: T[]): T[] =>
  [...lista].sort((a, b) => {
    const byEm = String(a.em ?? '').localeCompare(String(b.em ?? ''))
    if (byEm !== 0) return byEm
    return String(a.id ?? '').localeCompare(String(b.id ?? ''))
  })

export const situacaoVigenteDosMovimentos = (movimentos: Pick<Movimento, 'etapa' | 'status' | 'em' | 'id'>[]) => {
  const ultimo = ordenarMovimentosCronologico(movimentos).at(-1)
  return {
    etapa: (ultimo?.etapa ?? 'planejamento') as Etapa,
    status: ultimo?.status ?? 'nao_iniciado',
  }
}

const validarLinksMovimento = (links: MovimentoLink[] | undefined): string | null => {
  if (!links?.length) return null
  for (const item of links) {
    const url = item.url.trim()
    if (!/^https?:\/\//i.test(url)) return 'Cada link deve começar com http:// ou https://.'
  }
  return null
}

const mensagemErroUploadGestao = (err: unknown): string => {
  const texto = err instanceof Error ? err.message : String(err)
  if (/permission|unauthorized|403/i.test(texto)) {
    return 'Permissão negada ao enviar o anexo. Verifique login e tente de novo sem fechar o formulário.'
  }
  if (/size|payload|413/i.test(texto)) return 'Anexo excede 20 MB.'
  if (/invalid|type|mime/i.test(texto)) return 'Tipo de arquivo não permitido. Use PDF, Word, TXT, PNG ou JPEG.'
  return texto || 'Erro ao enviar anexo.'
}
const gestaoAutorAtual = () => {
  const user = auth.currentUser
  if (!user) return ''
  return user.email?.trim() || user.uid
}

const rows = async <T>(name: string): Promise<T[]> =>
  (await getDocs(collection(db, name))).docs.map((item) => ({ id: item.id, ...item.data() }) as T)
const scoped = async <T extends { id: string; contratoId: string }>(name: string, contratoId: string): Promise<T[]> =>
  (await getDocs(query(collection(db, name), where('contratoId', '==', contratoId)))).docs.map((item) => ({ ...item.data(), id: item.id }) as T)

export const getContratoCascadeCollections = () => ['gestaoContratos', 'gestaoProtocolos', 'gestaoPontos', 'gestaoMovimentos'] as const

export const listContratos = async (ids?: string[]) => {
  if (ids) {
    const unique = [...new Set(ids.map((id) => String(id).trim()).filter(Boolean))]
    const snaps = await Promise.all(unique.map((id) => getDoc(doc(db, 'gestaoContratos', id))))
    return snaps
      .filter((snap) => snap.exists())
      .map((snap) => ({ id: snap.id, ...snap.data() }) as Contrato)
  }
  return rows<Contrato>('gestaoContratos')
}
export const getContrato = async (id: string) => {
  const snap = await getDoc(doc(db, 'gestaoContratos', id))
  return snap.exists() ? ({ id: snap.id, ...snap.data() } as Contrato) : null
}
export const validarContratoInput = (input: ContratoInput): string | null => validarInputContrato(input)[0] ?? null

const normalizeContratoPayload = (input: ContratoInput) => ({
  nome: input.nome.trim(),
  clienteId: input.clienteId?.trim() || null,
  numero: input.numero?.trim() || '',
  objeto: input.objeto?.trim() || '',
  vigenciaInicio: input.vigenciaInicio || '',
  vigenciaFim: input.vigenciaFim || '',
  situacao: input.situacao || 'ativo',
  observacoes: input.observacoes?.trim() || '',
})

export const criarContrato = async (input: ContratoInput) => {
  const error = validarInputContrato(input)[0]
  if (error) throw new Error(error)
  return (await addDoc(collection(db, 'gestaoContratos'), { ...normalizeContratoPayload(input), createdAt: serverTimestamp() })).id
}
export const atualizarContrato = async (id: string, input: ContratoInput) => {
  const error = validarInputContrato(input)[0]
  if (error) throw new Error(error)
  if (!(await getContrato(id))) throw new Error('Contrato não encontrado.')
  await updateDoc(doc(db, 'gestaoContratos', id), normalizeContratoPayload(input))
}

export const atualizarDashboardContrato = async (id: string, dashboardConfig: GestaoDashboardConfig) => {
  if (!(await getContrato(id))) throw new Error('Contrato não encontrado.')
  await updateDoc(doc(db, 'gestaoContratos', id), { dashboardConfig })
}

export const atualizarPreferenciasIndicadoresContrato = async (
  id: string,
  preferencias: { dashboardConfig?: GestaoDashboardConfig; statusPersonalizados?: StatusPersonalizado[] },
) => {
  if (!(await getContrato(id))) throw new Error('Contrato não encontrado.')
  const payload: Record<string, unknown> = {}
  if (preferencias.dashboardConfig) payload.dashboardConfig = preferencias.dashboardConfig
  if (preferencias.statusPersonalizados) payload.statusPersonalizados = preferencias.statusPersonalizados
  if (!Object.keys(payload).length) return
  await updateDoc(doc(db, 'gestaoContratos', id), payload)
}

export const excluirContrato = async (id: string) => {
  if (!(await getContrato(id))) throw new Error('Contrato não encontrado.')
  const [protocolos, pontos, movimentos] = await Promise.all([
    getDocs(query(collection(db, 'gestaoProtocolos'), where('contratoId', '==', id))),
    getDocs(query(collection(db, 'gestaoPontos'), where('contratoId', '==', id))),
    getDocs(query(collection(db, 'gestaoMovimentos'), where('contratoId', '==', id))),
  ])
  const refs = [...protocolos.docs.map((item) => item.ref), ...pontos.docs.map((item) => item.ref), ...movimentos.docs.map((item) => item.ref), doc(db, 'gestaoContratos', id)]
  for (let index = 0; index < refs.length; index += 450) {
    const batch = writeBatch(db)
    refs.slice(index, index + 450).forEach((ref) => batch.delete(ref))
    await batch.commit()
  }
}
export const listProtocolos = (contratoId: string) => scoped<Protocolo>('gestaoProtocolos', contratoId)
export const listPontos = (contratoId: string) => scoped<Ponto>('gestaoPontos', contratoId)
export const getProtocolo = async (contratoId: string, id: string) => {
  const snap = await getDoc(doc(db, 'gestaoProtocolos', id))
  return snap.exists() && snap.data().contratoId === contratoId ? ({ id: snap.id, ...snap.data() } as Protocolo) : null
}
export const criarProtocolo = async (contratoId: string, input: ProtocoloInput) => {
  const error = validarInputProtocolo(input)[0]
  if (error) throw new Error(error)
  if (!(await getContrato(contratoId))) throw new Error('Contrato não encontrado.')
  return (await addDoc(collection(db, 'gestaoProtocolos'), { ...input, contratoId, etapa: 'planejamento', status: 'nao_iniciado', createdAt: serverTimestamp() })).id
}
const codigoPontoKey = (codigo: string) => codigo.trim().toLocaleLowerCase('pt-BR')

const codigoPontoDuplicado = async (contratoId: string, protocoloId: string | null, codigo: string, ignoreId?: string) => {
  const rows = await getDocs(query(collection(db, 'gestaoPontos'), where('contratoId', '==', contratoId)))
  const key = codigoPontoKey(codigo)
  return rows.docs.some((item) => item.id !== ignoreId && (item.data().protocoloId ?? null) === protocoloId && codigoPontoKey(String(item.data().codigo ?? '')) === key)
}

export const criarPonto = async (contratoId: string, protocoloId: string | null, input: PontoInput) => {
  if (!protocoloId) throw new Error('Vincule o ponto a um protocolo.')
  const protocolo = await getProtocolo(contratoId, protocoloId)
  if (!protocolo) throw new Error('Protocolo não encontrado neste contrato.')
  const error = validarInputPonto(input, protocolo)[0]
  if (error) throw new Error(error)
  if (await codigoPontoDuplicado(contratoId, protocoloId, input.codigo)) throw new Error('Já existe um ponto com este código neste protocolo.')
  return (await addDoc(collection(db, 'gestaoPontos'), { ...input, contratoId, protocoloId })).id
}
export const atualizarProtocolo = async (contratoId: string, id: string, patch: Pick<ProtocoloInput, 'titulo' | 'concessionaria' | 'rodovia' | 'numero' | 'previsao' | 'realizadoEm'>) => {
  const protocolo = await getProtocolo(contratoId, id)
  if (!protocolo) throw new Error('Protocolo não encontrado neste contrato.')
  const next = { ...protocolo, ...patch }
  const error = validarInputProtocolo(next)[0]
  if (error) throw new Error(error)
  await updateDoc(doc(db, 'gestaoProtocolos', id), { titulo: next.titulo.trim(), concessionaria: next.concessionaria.trim(), rodovia: next.rodovia.trim(), numero: next.numero?.trim() || '', previsao: next.previsao || '', realizadoEm: next.realizadoEm || '' })
}

const commitEmLotes = async (operations: Array<(batch: WriteBatch) => void>, size = 450) => {
  for (let index = 0; index < operations.length; index += size) {
    const batch = writeBatch(db)
    operations.slice(index, index + size).forEach((operation) => operation(batch))
    await batch.commit()
  }
}

const caminhoStorageGestao = (url: string) => {
  try {
    const parsed = new URL(url)
    const marker = '/o/'
    const index = parsed.pathname.indexOf(marker)
    if (index < 0) return null
    return decodeURIComponent(parsed.pathname.slice(index + marker.length))
  } catch {
    return null
  }
}

const apagarAnexosMovimento = async (anexos: { url?: string }[]) => {
  await Promise.all(anexos.map(async (anexo) => {
    const path = anexo.url ? caminhoStorageGestao(anexo.url) : null
    if (!path) return
    await deleteObject(ref(storage, path)).catch(() => undefined)
  }))
}

export const situacaoAposExcluirMovimento = (restantes: Pick<Movimento, 'etapa' | 'status' | 'em' | 'id'>[]) =>
  situacaoVigenteDosMovimentos(restantes)

export const excluirProtocolo = async (contratoId: string, id: string) => {
  const protocolo = await getProtocolo(contratoId, id)
  if (!protocolo) throw new Error('Protocolo não encontrado neste contrato.')
  const [pontosSnap, movimentosSnap] = await Promise.all([
    getDocs(query(collection(db, 'gestaoPontos'), where('contratoId', '==', contratoId), where('protocoloId', '==', id))),
    getDocs(query(collection(db, 'gestaoMovimentos'), where('protocoloId', '==', id))),
  ])
  const movimentos = movimentosSnap.docs.filter((item) => item.data().contratoId === contratoId)
  await apagarAnexosMovimento(movimentos.flatMap((item) => (item.data().anexos as { url?: string }[] | undefined) ?? []))
  const operations: Array<(batch: WriteBatch) => void> = [
    ...pontosSnap.docs.map((item) => (batch: WriteBatch) => { batch.update(item.ref, { protocoloId: null }) }),
    ...movimentos.map((item) => (batch: WriteBatch) => { batch.delete(item.ref) }),
    (batch) => { batch.delete(doc(db, 'gestaoProtocolos', id)) },
  ]
  await commitEmLotes(operations)
}

export const atualizarPontoCompleto = async (contratoId: string, id: string, input: PontoInput) => {
  const snap = await getDoc(doc(db, 'gestaoPontos', id))
  if (!snap.exists() || snap.data().contratoId !== contratoId) throw new Error('Ponto não encontrado neste contrato.')
  const point = snap.data() as Ponto
  const protocolo = point.protocoloId ? await getProtocolo(contratoId, point.protocoloId) : undefined
  if (point.protocoloId && !protocolo) throw new Error('Protocolo não encontrado neste contrato.')
  const errors = validarInputPonto(input, protocolo ?? undefined)
  if (errors.length) throw new Error(errors[0])
  if (await codigoPontoDuplicado(contratoId, point.protocoloId ?? null, input.codigo, id)) throw new Error('Já existe um ponto com este código neste protocolo.')
  await updateDoc(doc(db, 'gestaoPontos', id), { ...input, contratoId, protocoloId: point.protocoloId, ...(input.resultado ? { realizadoEm: input.realizadoEm || point.realizadoEm || new Date().toISOString().slice(0, 10) } : {}) })
}
export const vincularPontoProtocolo = async (contratoId: string, pontoId: string, protocoloId: string) => {
  const [pointSnap, protocolo] = await Promise.all([getDoc(doc(db, 'gestaoPontos', pontoId)), getProtocolo(contratoId, protocoloId)])
  if (!pointSnap.exists() || pointSnap.data().contratoId !== contratoId) throw new Error('Ponto não encontrado neste contrato.')
  if (!protocolo) throw new Error('Protocolo não encontrado neste contrato.')
  const point = pointSnap.data() as Ponto
  const errors = validarInputPonto({ ...point, protocoloId: undefined } as PontoInput, protocolo)
  if (errors.length) throw new Error(errors[0])
  await updateDoc(doc(db, 'gestaoPontos', pontoId), { protocoloId })
}

export const vincularPontosProtocolo = async (contratoId: string, pontoIds: string[], protocoloId: string) => {
  const ids = [...new Set(pontoIds)]
  if (!ids.length) throw new Error('Selecione ao menos um ponto.')
  const protocolo = await getProtocolo(contratoId, protocoloId)
  if (!protocolo) throw new Error('Protocolo não encontrado neste contrato.')
  const snaps = await Promise.all(ids.map((id) => getDoc(doc(db, 'gestaoPontos', id))))
  if (snaps.some((snap) => !snap.exists() || snap.data()?.contratoId !== contratoId)) throw new Error('Ponto não encontrado neste contrato.')
  const vistos = new Set<string>()
  for (const snap of snaps) {
    const point = snap.data() as Ponto
    const errors = validarInputPonto({ ...point, protocoloId: undefined } as PontoInput, protocolo)
    if (errors.length) throw new Error(`${point.codigo}: ${errors[0]}`)
    const key = codigoPontoKey(point.codigo)
    if (vistos.has(key)) throw new Error(`Há mais de um ponto selecionado com o código ${point.codigo}.`)
    vistos.add(key)
  }
  const atuais = await getDocs(query(collection(db, 'gestaoPontos'), where('contratoId', '==', contratoId), where('protocoloId', '==', protocoloId)))
  const idsSelecionados = new Set(ids)
  for (const item of atuais.docs) {
    if (idsSelecionados.has(item.id)) continue
    const codigo = String(item.data().codigo ?? '')
    if (vistos.has(codigoPontoKey(codigo))) throw new Error(`Já existe um ponto com o código ${codigo} neste protocolo.`)
  }
  await commitEmLotes(snaps.map((snap) => (batch: WriteBatch) => { batch.update(snap.ref, { protocoloId }) }))
}

export const criarProtocoloComPontos = async (contratoId: string, input: ProtocoloInput, pontos: PontoInput[]) => {
  const protocoloError = validarInputProtocolo(input)[0]
  if (protocoloError) throw new Error(protocoloError)
  if (pontos.length > 499) throw new Error('Limite de 499 pontos por protocolo para gravação atômica.')
  const codigos = new Set<string>()
  for (const ponto of pontos) {
    const key = codigoPontoKey(ponto.codigo)
    if (codigos.has(key)) throw new Error('Código de ponto duplicado neste protocolo.')
    codigos.add(key)
  }
  if (!(await getContrato(contratoId))) throw new Error('Contrato não encontrado.')
  const pontoError = pontos.flatMap((ponto) => validarInputPonto(ponto, input))[0]
  if (pontoError) throw new Error(pontoError)
  const protocoloData = {
    titulo: input.titulo.trim(),
    concessionaria: input.concessionaria.trim(),
    rodovia: input.rodovia.trim(),
    numero: input.numero?.trim() || '',
    ...(input.processoAnaliseId?.trim() ? { processoAnaliseId: input.processoAnaliseId.trim() } : {}),
    ...(input.previsao ? { previsao: input.previsao } : {}),
    ...(input.realizadoEm ? { realizadoEm: input.realizadoEm } : {}),
    contratoId,
    etapa: 'planejamento' as const,
    status: 'nao_iniciado' as const,
    createdAt: serverTimestamp(),
  }
  const protocoloRef = doc(collection(db, 'gestaoProtocolos'))
  const batch = writeBatch(db)
  batch.set(protocoloRef, protocoloData)
  if (pontos.length) {
    pontos.forEach((ponto) => {
      const data: Record<string, unknown> = {
        codigo: ponto.codigo.trim(),
        estado: ponto.estado.trim(),
        km: ponto.km.trim(),
        tipo: ponto.tipo,
        concessionaria: ponto.concessionaria.trim(),
        rodovia: ponto.rodovia.trim(),
        contratoId,
        protocoloId: protocoloRef.id,
      }
      if (ponto.resultado) data.resultado = ponto.resultado
      if (ponto.latitude !== undefined && ponto.longitude !== undefined) {
        data.latitude = ponto.latitude
        data.longitude = ponto.longitude
        if (ponto.precisao) data.precisao = ponto.precisao
      }
      if (ponto.previsao) data.previsao = ponto.previsao
      if (ponto.realizadoEm) data.realizadoEm = ponto.realizadoEm
      batch.set(doc(collection(db, 'gestaoPontos')), data)
    })
  }
  await batch.commit()
  return protocoloRef.id
}
export const excluirPonto = async (contratoId: string, id: string) => {
  const snap = await getDoc(doc(db, 'gestaoPontos', id))
  if (!snap.exists() || snap.data().contratoId !== contratoId) {
    throw new Error('Ponto não encontrado neste contrato.')
  }
  await deleteDoc(snap.ref)
}

export const excluirPontos = async (contratoId: string, ids: string[]) => {
  const unique = [...new Set(ids.filter(Boolean))]
  if (!unique.length) return
  for (let index = 0; index < unique.length; index += 450) {
    const slice = unique.slice(index, index + 450)
    const snaps = await Promise.all(slice.map((id) => getDoc(doc(db, 'gestaoPontos', id))))
    const batch = writeBatch(db)
    for (const snap of snaps) {
      if (!snap.exists() || snap.data().contratoId !== contratoId) {
        throw new Error('Ponto não encontrado neste contrato.')
      }
      batch.delete(snap.ref)
    }
    await batch.commit()
  }
}

export const atualizarPonto = async (contratoId: string, id: string, patch: Partial<Pick<Ponto, 'latitude' | 'longitude' | 'precisao' | 'previsao' | 'realizadoEm' | 'resultado'>>) => {
  const snap = await getDoc(doc(db, 'gestaoPontos', id))
  if (!snap.exists() || snap.data().contratoId !== contratoId) throw new Error('Ponto não encontrado neste contrato.')
  const point = snap.data() as Ponto
  const latitude = patch.latitude ?? point.latitude
  const longitude = patch.longitude ?? point.longitude
  if ((latitude === undefined) !== (longitude === undefined) || (latitude !== undefined && (!Number.isFinite(latitude) || !Number.isFinite(longitude) || latitude < -90 || latitude > 90 || longitude! < -180 || longitude! > 180))) throw new Error('Coordenadas inválidas.')
  if (patch.resultado && ((point.tipo === 'regularizacao') !== (patch.resultado === 'regularizado'))) throw new Error('Resultado incompatível com classificação do ponto.')
  await updateDoc(doc(db, 'gestaoPontos', id), { ...patch, ...(patch.resultado ? { realizadoEm: patch.realizadoEm || point.realizadoEm || new Date().toISOString().slice(0, 10) } : {}), ...(patch.resultado === undefined && 'resultado' in patch ? { resultado: deleteField(), realizadoEm: deleteField() } : {}) })
}
export const listMovimentos = async (contratoId: string, protocoloId: string) => {
  if (!(await getProtocolo(contratoId, protocoloId))) throw new Error('Protocolo não encontrado neste contrato.')
  const snap = await getDocs(query(collection(db, 'gestaoMovimentos'), where('protocoloId', '==', protocoloId)))
  return snap.docs
    .map((item) => ({ id: item.id, ...item.data() }) as Movimento & { contratoId: string; protocoloId: string })
    .filter((item) => item.contratoId === contratoId)
    .sort((a, b) => a.em.localeCompare(b.em) || a.id.localeCompare(b.id))
}
export const listMovimentosContrato = async (contratoId: string) => {
  const snap = await getDocs(query(collection(db, 'gestaoMovimentos'), where('contratoId', '==', contratoId)))
  return snap.docs.map((item) => ({ id: item.id, ...item.data() }) as Movimento & { contratoId: string; protocoloId: string })
}
export const atualizarMovimento = async (
  contratoId: string,
  protocoloId: string,
  movimentoId: string,
  input: Pick<Movimento, 'tipo' | 'observacao' | 'em' | 'etapa' | 'status'> & {
    files?: File[]
    links?: MovimentoLink[]
  },
) => {
  if (!input.tipo.trim() || !input.em || !Number.isFinite(Date.parse(input.em))) throw new Error('Informe tipo e data válida.')
  const linksError = validarLinksMovimento(input.links)
  if (linksError) throw new Error(linksError)
  const movimentos = await listMovimentos(contratoId, protocoloId)
  const atual = movimentos.find((item) => item.id === movimentoId)
  if (!atual) throw new Error('Movimentação não encontrada neste protocolo.')
  const contrato = await getContrato(contratoId)
  const combinacao = validarCombinacaoEtapaStatus(input.etapa, input.status, contrato?.statusPersonalizados ?? [])
  if (combinacao) throw new Error(combinacao)
  if (['em_correcao', 'paralisado'].includes(String(input.status)) && !input.observacao.trim()) {
    throw new Error('Informe observação para correção ou paralisação.')
  }
  const files = input.files ?? []
  if (files.some((file) => file.size > 20 * 1024 * 1024)) throw new Error('Cada anexo deve ter até 20 MB.')
  if (files.some((file) => !anexoGestaoPermitido(file))) throw new Error('Anexe apenas PDF, Word, TXT, PNG ou JPEG.')
  const ordenados = ordenarMovimentosCronologico(movimentos)
  const idMaisRecente = ordenados.at(-1)?.id
  const alteraCabecalho = idMaisRecente === movimentoId
  const anexos = [...(atual.anexos ?? [])]
  const enviados: string[] = []
  const links = (input.links ?? atual.links ?? []).map((item) => ({
    url: item.url.trim(),
    ...(item.rotulo?.trim() ? { rotulo: item.rotulo.trim().slice(0, 120) } : {}),
  }))
  try {
    for (const file of files) {
      const path = `gestaoContratos/${contratoId}/${protocoloId}/${movimentoId}/${crypto.randomUUID()}/${file.name}`
      const uploaded = await uploadBytes(ref(storage, path), file, { contentType: mimeAnexoGestao(file) })
      enviados.push(path)
      anexos.push({ nome: file.name, url: await getDownloadURL(uploaded.ref) })
    }
    const protocolo = await getProtocolo(contratoId, protocoloId)
  const patchMovimento: Record<string, unknown> = {
      tipo: input.tipo.trim(),
      observacao: input.observacao.trim(),
      em: input.em,
      etapa: input.etapa,
      status: input.status,
      anexos,
      links,
    }
    if (alteraCabecalho && protocolo) {
      const reinicio = ehReinicio(atual.etapa, input.etapa)
      const rodadaAtual = protocolo.rodada ?? 1
      const proximaRodada = reinicio ? rodadaAtual + 1 : rodadaAtual
      if (reinicio) patchMovimento.rodada = proximaRodada
      await runTransaction(db, async (transaction) => {
        const current = await transaction.get(doc(db, 'gestaoProtocolos', protocoloId))
        if (!current.exists() || current.data().contratoId !== contratoId) throw new Error('Protocolo não encontrado neste contrato.')
        transaction.update(doc(db, 'gestaoMovimentos', movimentoId), patchMovimento)
        transaction.update(current.ref, {
          etapa: input.etapa,
          status: input.status,
          ...(reinicio ? { rodada: proximaRodada } : {}),
        })
      })
    } else {
      await updateDoc(doc(db, 'gestaoMovimentos', movimentoId), patchMovimento)
    }
  } catch (err) {
    await Promise.all(
      enviados.map((path) =>
        deleteObject(ref(storage, path)).catch(() => undefined),
      ),
    )
    if (enviados.length) throw new Error(mensagemErroUploadGestao(err))
    throw err instanceof Error ? err : new Error('Erro ao atualizar movimentação.')
  }
}

export const excluirMovimento = async (contratoId: string, protocoloId: string, movimentoId: string) => {
  const movimentos = await listMovimentos(contratoId, protocoloId)
  const ordenados = ordenarMovimentosCronologico(movimentos)
  const alvo = movimentos.find((item) => item.id === movimentoId)
  if (!alvo) throw new Error('Movimentação não encontrada neste protocolo.')
  const eraAMaisRecente = ordenados.at(-1)?.id === movimentoId
  await apagarAnexosMovimento(alvo.anexos ?? [])
  const situacao = situacaoAposExcluirMovimento(movimentos.filter((item) => item.id !== movimentoId))
  await runTransaction(db, async (transaction) => {
    const current = await transaction.get(doc(db, 'gestaoProtocolos', protocoloId))
    const movement = await transaction.get(doc(db, 'gestaoMovimentos', movimentoId))
    if (!current.exists() || current.data().contratoId !== contratoId) throw new Error('Protocolo não encontrado neste contrato.')
    if (!movement.exists() || movement.data().contratoId !== contratoId || movement.data().protocoloId !== protocoloId) throw new Error('Movimentação não encontrada neste protocolo.')
    transaction.delete(movement.ref)
    if (eraAMaisRecente) transaction.update(current.ref, situacao)
  })
}
export const registrarMovimento = async (
  contratoId: string,
  protocoloId: string,
  input: Pick<Movimento, 'tipo' | 'observacao' | 'etapa' | 'status'> & {
    em: string
    files?: File[]
    links?: MovimentoLink[]
    numero?: string
    previsao?: string
    realizadoEm?: string
  },
) => {
  if (!input.tipo.trim() || !input.em || !Number.isFinite(Date.parse(input.em))) throw new Error('Informe tipo e data válida.')
  const linksError = validarLinksMovimento(input.links)
  if (linksError) throw new Error(linksError)
  const protocolo = await getProtocolo(contratoId, protocoloId)
  if (!protocolo) throw new Error('Protocolo não encontrado neste contrato.')
  const pontosVinculados = (await getDocs(query(collection(db, 'gestaoPontos'), where('contratoId', '==', contratoId), where('protocoloId', '==', protocoloId)))).docs.map((item) => item.data() as Ponto)
  const contrato = await getContrato(contratoId)
  const transitionError = validarTransicao(
    protocolo.etapa,
    protocolo.status,
    input.etapa,
    input.status,
    input.observacao,
    pontosVinculados,
    contrato?.statusPersonalizados ?? [],
  )
  if (transitionError) throw new Error(transitionError)
  const files = input.files ?? []
  if (files.some((file) => file.size > 20 * 1024 * 1024)) throw new Error('Cada anexo deve ter até 20 MB.')
  if (files.some((file) => !anexoGestaoPermitido(file))) throw new Error('Anexe apenas PDF, Word, TXT, PNG ou JPEG.')
  const reinicio = ehReinicio(protocolo.etapa, input.etapa)
  const rodadaAtual = protocolo.rodada ?? 1
  const proximaRodada = reinicio ? rodadaAtual + 1 : rodadaAtual
  const links = (input.links ?? []).map((item) => ({
    url: item.url.trim(),
    ...(item.rotulo?.trim() ? { rotulo: item.rotulo.trim().slice(0, 120) } : {}),
  }))
  const movementRef = doc(collection(db, 'gestaoMovimentos'))
  const anexos: Movimento['anexos'] = []
  const enviados: string[] = []
  try {
    for (const file of files) {
      const path = `gestaoContratos/${contratoId}/${protocoloId}/${movementRef.id}/${crypto.randomUUID()}/${file.name}`
      const uploaded = await uploadBytes(ref(storage, path), file, { contentType: mimeAnexoGestao(file) })
      enviados.push(path)
      anexos.push({ nome: file.name, url: await getDownloadURL(uploaded.ref) })
    }
    await runTransaction(db, async (transaction) => {
      const current = await transaction.get(doc(db, 'gestaoProtocolos', protocoloId))
      if (!current.exists() || current.data().contratoId !== contratoId) throw new Error('Protocolo não encontrado neste contrato.')
      transaction.set(movementRef, {
        contratoId,
        protocoloId,
        tipo: input.tipo.trim(),
        observacao: input.observacao.trim(),
        em: input.em,
        etapa: input.etapa,
        status: input.status,
        autor: gestaoAutorAtual(),
        anexos,
        links,
        rodada: proximaRodada,
        createdAt: serverTimestamp(),
      })
      transaction.update(current.ref, {
        etapa: input.etapa,
        status: input.status,
        rodada: proximaRodada,
        ...(input.numero !== undefined ? { numero: input.numero.trim() } : {}),
        ...(input.previsao !== undefined ? { previsao: input.previsao } : {}),
        ...(input.realizadoEm !== undefined ? { realizadoEm: input.realizadoEm } : {}),
      })
    })
  } catch (err) {
    await Promise.all(enviados.map((path) => deleteObject(ref(storage, path)).catch(() => undefined)))
    if (enviados.length) throw new Error(mensagemErroUploadGestao(err))
    throw err instanceof Error ? err : new Error('Erro ao registrar movimentação.')
  }
}
export const atualizarPlanejamento = async (contratoId: string, protocoloId: string, previsao: string, realizadoEm: string) => {
  if (!(await getProtocolo(contratoId, protocoloId))) throw new Error('Protocolo não encontrado neste contrato.')
  await updateDoc(doc(db, 'gestaoProtocolos', protocoloId), { previsao, realizadoEm })
}
export const atualizarPlanejamentoPonto = async (contratoId: string, id: string, previsao: string, realizadoEm: string) =>
  atualizarPonto(contratoId, id, { previsao, realizadoEm })
export const filtrarGestao = (protocolos: Protocolo[], pontos: Ponto[], filtro: { estado?: string; concessionaria?: string; rodovia?: string; protocoloId?: string; pontoCodigo?: string; busca?: string; status?: string; tipo?: string; etapa?: string; inicio?: string; fim?: string }) => {
  const termoBusca = (filtro.busca ?? '').trim().toLocaleLowerCase('pt-BR')
  const termoPonto = (filtro.pontoCodigo ?? '').trim().toLocaleLowerCase('pt-BR')
  const textoPonto = (p: Ponto) => [p.codigo, p.estado, p.concessionaria, p.rodovia, p.km].some((value) => value.toLocaleLowerCase('pt-BR').includes(termoBusca))
  const pontoMatchesBusca = (p: Ponto, protocolo?: Protocolo) => {
    if (termoPonto && ![p.codigo, p.estado, p.concessionaria, p.rodovia, p.km].some((value) => value.toLocaleLowerCase('pt-BR').includes(termoPonto))) return false
    if (!termoBusca) return true
    const noProtocolo = protocolo ? [protocolo.titulo, protocolo.concessionaria, protocolo.rodovia, protocolo.numero ?? ''].some((value) => value.toLocaleLowerCase('pt-BR').includes(termoBusca)) : false
    return textoPonto(p) || noProtocolo
  }
  const protocoloMatchesBusca = (p: Protocolo) =>
    !termoBusca
    || [p.titulo, p.concessionaria, p.rodovia, p.numero ?? ''].some((value) => value.toLocaleLowerCase('pt-BR').includes(termoBusca))
    || pontos.some((ponto) => ponto.protocoloId === p.id && textoPonto(ponto))
  const hasPointFilters = Boolean(filtro.estado || filtro.tipo || termoBusca || termoPonto)
  const pontoNoRecorte = (p: Ponto, protocolo?: Protocolo) => {
    const periodo = protocolo?.previsao || p.previsao || ''
    return (!filtro.estado || p.estado === filtro.estado) && (!filtro.concessionaria || p.concessionaria === filtro.concessionaria) && (!filtro.rodovia || p.rodovia === filtro.rodovia) && (!filtro.protocoloId || p.protocoloId === filtro.protocoloId) && pontoMatchesBusca(p, protocolo) && (!filtro.tipo || p.tipo === filtro.tipo) && (!filtro.etapa || protocolo?.etapa === filtro.etapa) && (!filtro.inicio || periodo >= filtro.inicio) && (!filtro.fim || periodo <= filtro.fim)
  }
  const protocolMatches = (p: Protocolo) => (!filtro.protocoloId || p.id === filtro.protocoloId) && (!filtro.concessionaria || p.concessionaria === filtro.concessionaria) && (!filtro.rodovia || p.rodovia === filtro.rodovia) && (!filtro.status || p.status === filtro.status) && (!filtro.etapa || p.etapa === filtro.etapa) && (!filtro.inicio || (p.previsao || '') >= filtro.inicio) && (!filtro.fim || (p.previsao || '') <= filtro.fim) && protocoloMatchesBusca(p)
  const visibleProtocols = protocolos.filter((p) => {
    if (!protocolMatches(p)) return false
    if (!hasPointFilters) return true
    return pontos.some((ponto) => ponto.protocoloId === p.id && pontoNoRecorte(ponto, p))
  })
  const ids = new Set(visibleProtocols.map((p) => p.id))
  const selecionados = pontos.filter((p) => {
    const protocolo = p.protocoloId ? protocolos.find((item) => item.id === p.protocoloId) : undefined
    if (p.protocoloId && !ids.has(p.protocoloId)) return false
    if (!p.protocoloId && (filtro.status || filtro.etapa || filtro.protocoloId)) return false
    return pontoNoRecorte(p, protocolo)
  })
  return { protocolos: visibleProtocols, pontos: selecionados }
}
export const indicadoresGestao = (protocolos: Protocolo[], pontos: Ponto[]) => {
  const hoje = new Date().toISOString().slice(0, 10)
  return {
    protocolos: protocolos.length, pontos: pontos.length,
    regularizados: pontos.filter((p) => p.resultado === 'regularizado').length,
    aprovadosImplantacao: pontos.filter((p) => p.resultado === 'aprovado_implantacao').length,
    previstos: pontos.filter((p) => !!p.previsao).length,
    realizados: pontos.filter((p) => !!p.realizadoEm).length,
    paralisados: protocolos.filter((p) => p.status === 'paralisado').length,
    atrasados: protocolos.filter((p) => !!p.previsao && p.previsao < hoje && !p.realizadoEm && p.status !== 'concluido').length,
  }
}
export { calcularDashboardGestao } from './gestaoDashboard'
export const pontoStatus = (ponto: Ponto, protocolo?: Protocolo) => ponto.resultado ? { valor: ponto.resultado, herdado: false } : { valor: protocolo?.status ?? 'nao_iniciado', herdado: true }
