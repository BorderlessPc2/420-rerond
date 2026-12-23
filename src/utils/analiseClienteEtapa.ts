import type { AnaliseJobState } from '../models/AnaliseJob'

export type AnaliseClienteEtapaId =
  | 'preparando'
  | 'arquivos'
  | 'normas'
  | 'analisando'
  | 'parecer'
  | 'finalizando'
  | 'compatibilizacao'

export type AnaliseClienteEtapa = {
  id: AnaliseClienteEtapaId
  titulo: string
  apoio: string
  tituloModal: string
  icon: 'docs' | 'pdf' | 'normas' | 'checklist' | 'parecer' | 'done'
}

export const ANALISE_CLIENTE_ETAPAS: Array<Omit<AnaliseClienteEtapa, 'tituloModal'>> = [
  {
    id: 'preparando',
    titulo: 'Preparando a análise',
    apoio: 'Conferindo a solicitação e os documentos enviados',
    icon: 'docs',
  },
  {
    id: 'arquivos',
    titulo: 'Revisando os arquivos do projeto',
    apoio: 'Lendo os PDFs que entram nesta análise',
    icon: 'pdf',
  },
  {
    id: 'normas',
    titulo: 'Consultando as normas',
    apoio: 'Separando as normas e o histórico desta análise',
    icon: 'normas',
  },
  {
    id: 'analisando',
    titulo: 'Analisando a conformidade',
    apoio: 'Comparando o projeto com as normas',
    icon: 'checklist',
  },
  {
    id: 'parecer',
    titulo: 'Montando o parecer',
    apoio: 'Organizando o relatório técnico',
    icon: 'parecer',
  },
  {
    id: 'finalizando',
    titulo: 'Finalizando',
    apoio: 'Gravando o resultado da análise',
    icon: 'done',
  },
]

const ETAPA_BY_ID = Object.fromEntries(
  ANALISE_CLIENTE_ETAPAS.map((etapa) => [etapa.id, etapa]),
) as Record<Exclude<AnaliseClienteEtapaId, 'compatibilizacao'>, (typeof ANALISE_CLIENTE_ETAPAS)[number]>

function etapaFromId(
  id: AnaliseClienteEtapaId,
  extras?: Partial<Pick<AnaliseClienteEtapa, 'tituloModal' | 'apoio' | 'titulo'>>,
): AnaliseClienteEtapa {
  if (id === 'compatibilizacao') {
    return {
      id,
      titulo: extras?.titulo ?? 'Compatibilizando os volumes',
      apoio: extras?.apoio ?? 'Cruzando os apontamentos de cada volume',
      tituloModal: extras?.tituloModal ?? 'Compatibilizando os volumes',
      icon: 'checklist',
    }
  }
  const base = ETAPA_BY_ID[id]
  return {
    ...base,
    titulo: extras?.titulo ?? base.titulo,
    apoio: extras?.apoio ?? base.apoio,
    tituloModal: extras?.tituloModal ?? extras?.titulo ?? base.titulo,
  }
}

function idFromStage(stage: string): AnaliseClienteEtapaId | null {
  const raw = stage.trim().toLowerCase()
  if (!raw) return null
  if (raw === 'compatibilizacao') return 'compatibilizacao'
  if (
    raw === 'prep'
    || raw === 'queued'
    || raw === 'uploaded'
    || raw === 'tamanhos'
  ) {
    return 'preparando'
  }
  if (
    raw === 'pdfs'
    || raw === 'fatiando'
    || raw === 'tipo'
    || /^pdf\s+\d+\s*\/\s*\d+\s*:/.test(raw)
  ) {
    return 'arquivos'
  }
  if (raw === 'normas' || raw === 'rag' || raw === 'contexto') return 'normas'
  if (
    raw === 'checklist'
    || raw === 'continuation'
    || raw === 'retry_waiting'
    || raw === 'continuation_waiting'
  ) {
    return 'analisando'
  }
  if (raw === 'parecer' || raw === 'generating_report') return 'parecer'
  if (raw === 'completed') return 'finalizando'
  return null
}

function idFromJobState(state?: AnaliseJobState | null): AnaliseClienteEtapaId {
  switch (state) {
    case 'extracting':
      return 'arquivos'
    case 'analyzing':
    case 'retry_waiting':
    case 'continuation_waiting':
      return 'analisando'
    case 'generating_report':
      return 'parecer'
    case 'completed':
      return 'finalizando'
    default:
      return 'preparando'
  }
}

export function resolveAnaliseClienteEtapa(input: {
  stage?: string | null
  jobState?: AnaliseJobState | null
  loteAtual?: number | null
  loteTotal?: number | null
}): AnaliseClienteEtapa {
  const stage = input.stage?.trim() ?? ''
  const fromStage = stage ? idFromStage(stage) : null
  const id = fromStage ?? idFromJobState(input.jobState)

  if (id === 'compatibilizacao') return etapaFromId(id)

  if (stage.toLowerCase() === 'continuation' || input.jobState === 'continuation_waiting') {
    return etapaFromId('analisando', {
      tituloModal: 'Retomando a análise',
      apoio: 'Seguindo a comparação do projeto com as normas',
    })
  }

  if (
    id === 'analisando'
    && typeof input.loteAtual === 'number'
    && typeof input.loteTotal === 'number'
    && input.loteTotal > 1
    && input.loteAtual >= 1
  ) {
    return etapaFromId('analisando', {
      apoio: `Comparando o projeto com as normas · parte ${input.loteAtual} de ${input.loteTotal}`,
    })
  }

  return etapaFromId(id)
}
