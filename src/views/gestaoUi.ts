import { ETAPAS_TODAS } from '../services/gestaoFluxoGrafo'

const ROTULOS_GESTAO: Record<string, string> = {
  planejamento: 'Planejamento',
  elaboracao: 'Elaboração dos projetos',
  analise_tecnica: 'Análise técnica',
  correcao_interna: 'Correção interna',
  protocolo_concessionaria: 'Protocolo na concessionária',
  aguardando_concessionaria: 'Aguardando análise da concessionária',
  analise_devolutiva: 'Análise da devolutiva',
  fase_1_correcao: 'Correções da Fase I',
  fase_1: 'Análise da Fase I',
  aprovacao_fase_1: 'Aprovação da Fase I',
  ordem_prioridade: 'Ordem de prioridade',
  reorganizacao_cronograma: 'Reorganização do cronograma',
  fase_2_envio: 'Envio da Fase II',
  fase_2: 'Análise da Fase II',
  fase_2_correcao: 'Correções da Fase II',
  fase_2_aprovada: 'Aprovação final da concessionária',
  antt_encaminhamento: 'Encaminhamento à ANTT',
  homologacao: 'Homologação e publicação',
  cpeu: 'Elaboração do CPEU',
  execucao: 'Execução da obra',
  fiscalizacao: 'Fiscalização da concessionária',
  as_built: 'Projeto As Built',
  concluido: 'Encerrado',
  nao_iniciado: 'Não iniciado',
  em_andamento: 'Em andamento',
  em_analise: 'Em análise',
  em_correcao: 'Em correção',
  aguardando_terceiros: 'Aguardando terceiros',
  paralisado: 'Paralisado',
  aprovado_concessionaria: 'Aprovado concessionária',
  regularizado: 'Regularizado',
  aprovado_implantacao: 'Aprovado para implantação',
  ativo: 'Ativo',
  suspenso: 'Suspenso',
  encerrado: 'Encerrado',
}

export const nomeGestao = (valor: string) => {
  const chave = valor.trim()
  if (!chave) return '—'
  if (ROTULOS_GESTAO[chave]) return ROTULOS_GESTAO[chave]
  const texto = chave.replaceAll('_', ' ')
  return texto[0].toUpperCase() + texto.slice(1)
}

export const formatarDataGestao = (valor?: string) => {
  if (!valor) return '—'
  const data = new Date(`${valor}T00:00:00`)
  return Number.isNaN(data.getTime()) ? valor : new Intl.DateTimeFormat('pt-BR').format(data)
}

const ETAPAS_PLANEJAMENTO = [...ETAPAS_TODAS]

export const resumoEtapaPlanejamento = (etapa: string) => ({
  etapas: ETAPAS_PLANEJAMENTO.map(nomeGestao),
  indiceAtual: Math.max(0, ETAPAS_PLANEJAMENTO.indexOf(etapa as (typeof ETAPAS_PLANEJAMENTO)[number])),
})