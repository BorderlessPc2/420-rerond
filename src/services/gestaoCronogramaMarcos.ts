import {
  addDoc,
  collection,
  deleteDoc,
  getDocs,
  query,
  serverTimestamp,
  updateDoc,
  where,
  doc,
} from 'firebase/firestore'
import { db } from '../lib/firebase'
import type { Etapa } from './gestaoFluxoGrafo'
import { PRAZO_ETAPA_REF } from './gestaoFluxoGrafo'
import { somarDiasUteis } from './gestaoDiasUteis'
import type { Protocolo } from './gestaoContratos'
import type { MovimentoComId } from './gestaoAlertaConcessionaria'
import { deveCobrarConcessionaria } from './gestaoAlertaConcessionaria'

export type MarcoTipo =
  | 'entrega_elaboracao'
  | 'protocolo_concessionaria'
  | 'cobrar_concessionaria'
  | 'analise_devolutiva'
  | 'prioridade_pax'
  | 'reorganizar'
  | 'outro'

export type MarcoOrigem = 'sugerido' | 'confirmado' | 'manual'

export type CronogramaMarco = {
  id: string
  contratoId: string
  protocoloId: string
  tipo: MarcoTipo
  data: string
  titulo?: string
  origem: MarcoOrigem
  etapaRef?: Etapa
  semanaInicio?: string
  criadoEm?: unknown
  atualizadoEm?: unknown
}

export const ROTULO_MARCO: Record<MarcoTipo, string> = {
  entrega_elaboracao: 'Entregar elaboração',
  protocolo_concessionaria: 'Protocolar na concessionária',
  cobrar_concessionaria: 'Cobrar devolutiva',
  analise_devolutiva: 'Prazo análise da devolutiva',
  prioridade_pax: 'Definir prioridade',
  reorganizar: 'Reorganizar cronograma',
  outro: 'Marco',
}

const ETAPA_PARA_TIPO: Partial<Record<Etapa, MarcoTipo>> = {
  elaboracao: 'entrega_elaboracao',
  protocolo_concessionaria: 'protocolo_concessionaria',
  analise_devolutiva: 'analise_devolutiva',
  ordem_prioridade: 'prioridade_pax',
  reorganizacao_cronograma: 'reorganizar',
}

function ultimaMovimentacao(movimentos: MovimentoComId[]): string | null {
  if (!movimentos.length) return null
  return [...movimentos].sort((a, b) => a.em.localeCompare(b.em))[movimentos.length - 1]?.em ?? null
}

function dataSugeridaPorEtapa(etapa: Etapa, baseIso: string): string | null {
  const ref = PRAZO_ETAPA_REF[etapa]
  if (!ref) return null
  return somarDiasUteis(baseIso, ref.max)
}

export type MarcoSugerido = {
  tipo: MarcoTipo
  data: string
  titulo: string
  etapaRef?: Etapa
}

export function sugerirMarcosPendentes(
  protocolo: Protocolo,
  marcosConfirmados: CronogramaMarco[],
  movimentos: MovimentoComId[],
  hoje = new Date().toISOString().slice(0, 10),
): MarcoSugerido[] {
  const tiposConfirmados = new Set(
    marcosConfirmados.filter((m) => m.origem === 'confirmado' || m.origem === 'manual').map((m) => m.tipo),
  )
  const sugestoes: MarcoSugerido[] = []

  const etapaEspera = protocolo.etapa === 'aguardando_concessionaria' || protocolo.etapa === 'fase_1'
  if (
    etapaEspera
    && deveCobrarConcessionaria(protocolo, movimentos, hoje)
    && !tiposConfirmados.has('cobrar_concessionaria')
  ) {
    sugestoes.push({
      tipo: 'cobrar_concessionaria',
      data: hoje,
      titulo: ROTULO_MARCO.cobrar_concessionaria,
      etapaRef: protocolo.etapa,
    })
  }

  const tipoEtapa = ETAPA_PARA_TIPO[protocolo.etapa]
  if (tipoEtapa && !tiposConfirmados.has(tipoEtapa)) {
    const base = ultimaMovimentacao(movimentos) ?? hoje
    const data = protocolo.previsao || dataSugeridaPorEtapa(protocolo.etapa, base) || base
    sugestoes.push({
      tipo: tipoEtapa,
      data,
      titulo: ROTULO_MARCO[tipoEtapa],
      etapaRef: protocolo.etapa,
    })
  }

  return sugestoes
}

export async function listarMarcosContrato(contratoId: string): Promise<CronogramaMarco[]> {
  const snap = await getDocs(query(collection(db, 'gestaoCronogramaMarcos'), where('contratoId', '==', contratoId)))
  return snap.docs
    .map((item) => ({ id: item.id, ...item.data() }) as CronogramaMarco)
    .sort((a, b) => a.data.localeCompare(b.data) || a.tipo.localeCompare(b.tipo))
}

export async function confirmarMarco(
  contratoId: string,
  protocoloId: string,
  input: {
    tipo: MarcoTipo
    data: string
    titulo?: string
    etapaRef?: Etapa
    semanaInicio?: string
    marcoId?: string
  },
): Promise<string> {
  if (!input.data || !Number.isFinite(Date.parse(input.data))) throw new Error('Informe uma data válida.')
  if (input.tipo === 'outro' && !input.titulo?.trim()) throw new Error('Informe o título do marco.')
  const payload = {
    contratoId,
    protocoloId,
    tipo: input.tipo,
    data: input.data,
    titulo: input.titulo?.trim() || ROTULO_MARCO[input.tipo],
    origem: 'confirmado' as const,
    etapaRef: input.etapaRef,
    semanaInicio: input.semanaInicio,
    atualizadoEm: serverTimestamp(),
  }
  if (input.marcoId) {
    await updateDoc(doc(db, 'gestaoCronogramaMarcos', input.marcoId), payload)
    return input.marcoId
  }
  const ref = await addDoc(collection(db, 'gestaoCronogramaMarcos'), {
    ...payload,
    criadoEm: serverTimestamp(),
  })
  return ref.id
}

export async function criarMarcoManual(
  contratoId: string,
  protocoloId: string,
  tipo: MarcoTipo,
  data: string,
  titulo: string,
  semanaInicio?: string,
): Promise<string> {
  if (!titulo.trim()) throw new Error('Informe o título do marco.')
  const ref = await addDoc(collection(db, 'gestaoCronogramaMarcos'), {
    contratoId,
    protocoloId,
    tipo,
    data,
    titulo: titulo.trim(),
    origem: 'manual' as const,
    semanaInicio,
    criadoEm: serverTimestamp(),
    atualizadoEm: serverTimestamp(),
  })
  return ref.id
}

export async function atualizarMarcoCronograma(
  marcoId: string,
  patch: { data?: string; titulo?: string },
): Promise<void> {
  if (patch.data && !Number.isFinite(Date.parse(patch.data))) throw new Error('Informe uma data válida.')
  const payload: Record<string, unknown> = { atualizadoEm: serverTimestamp() }
  if (patch.data) payload.data = patch.data
  if (patch.titulo !== undefined) payload.titulo = patch.titulo.trim()
  await updateDoc(doc(db, 'gestaoCronogramaMarcos', marcoId), payload)
}

export async function excluirMarcoCronograma(marcoId: string): Promise<void> {
  await deleteDoc(doc(db, 'gestaoCronogramaMarcos', marcoId))
}