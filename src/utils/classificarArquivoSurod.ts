import { SUROD_CODIGOS, surodNoNome } from '../config/surodCodigos'
import {
  documentoDoCodigo,
  type VolumeAnalise,
} from '../config/volumesAnalise'
import type { TipoDocumentoAnexo } from '../models/Solicitacao'

type Regra = {
  codigo: string
  padroes: RegExp[]
}

const REGRAS: Regra[] = [
  { codigo: 'ART', padroes: [/(^|[^a-z0-9])art([^a-z0-9]|$)/i] },
  { codigo: 'MEMORIAL', padroes: [/memorial/i] },
  { codigo: 'REQUERIMENTO', padroes: [/requerimento/i] },
  { codigo: 'DECLARACAO', padroes: [/declara/i] },
  { codigo: 'PROPRIEDADE', padroes: [/propriedade|v[ií]nculo|vinculo|matr[ií]cula/i] },
  { codigo: 'GEOMETRICO', padroes: [/geom[eé]tric/i] },
  { codigo: 'PLANTA_SITUACAO', padroes: [/planta[_\s-]*de[_\s-]*situa|situa[cç][aã]o/i] },
  { codigo: 'AUXILIARES', padroes: [/gabarito|visibilidade/i] },
  { codigo: 'TOPOGRAFIA', padroes: [/topograf/i] },
  { codigo: 'TERRAPLENAGEM', padroes: [/terraplen/i] },
  { codigo: 'PAVIMENTACAO', padroes: [/paviment/i] },
  { codigo: 'DRENAGEM', padroes: [/drenagem/i] },
  { codigo: 'SINALIZACAO', padroes: [/sinaliza/i] },
  { codigo: 'CRONOGRAMA', padroes: [/cronograma/i] },
  { codigo: 'PLANTA', padroes: [/planta/i] },
]

const TIPO_POR_CODIGO: Record<string, TipoDocumentoAnexo> = {
  ART: 'art',
  MEMORIAL: 'memorial_descritivo',
  REQUERIMENTO: 'requerimento',
  DECLARACAO: 'declaracao_veracidade',
  GEOMETRICO: 'projeto_geometrico',
  PLANTA_SITUACAO: 'planta_baixa',
  PLANTA: 'planta_baixa',
  AUXILIARES: 'perfil_ocupacao',
  TOPOGRAFIA: 'projeto_topografico',
  TERRAPLENAGEM: 'projeto_terraplenagem',
  PAVIMENTACAO: 'projeto_pavimentacao',
  DRENAGEM: 'projeto_drenagem',
  SINALIZACAO: 'projeto_sinalizacao',
  CRONOGRAMA: 'cronograma',
  PROPRIEDADE: 'documento_complementar',
}

export type ClassificacaoLivre =
  | {
      status: 'unico'
      codigo: string
      nome: string
      tipoDocumento: TipoDocumentoAnexo
      volumeId: string
      volumeNome: string
    }
  | { status: 'ambiguo'; opcoes: Array<{ codigo: string; nome: string }> }
  | { status: 'desconhecido' }

export type ClassificacaoArquivo =
  | { status: 'unico'; codigo: string; nome: string; tipoDocumento: TipoDocumentoAnexo }
  | { status: 'outro_volume'; codigo: string; nome: string; volumeId: string; volumeNome: string }
  | { status: 'ambiguo'; opcoes: Array<{ codigo: string; nome: string }> }
  | { status: 'desconhecido' }

export type RoteamentoArquivo = {
  volumeId?: string
  volumeRecebidoId?: string
  tipoDocumento: TipoDocumentoAnexo
  codigo?: string
  inconsistente: boolean
  volumeSugeridoId?: string
  volumeSugeridoNome?: string
  ambiguo?: Array<{ codigo: string; nome: string }>
}

function volumeDoCodigo(volumes: VolumeAnalise[], codigo: string): VolumeAnalise | null {
  return volumes.find((volume) => volume.documentosEsperados.some((item) => item.codigo === codigo)) ?? null
}

function volumePadraoDoCodigo(volumes: VolumeAnalise[], codigo: string): VolumeAnalise | null {
  const noVolume = volumeDoCodigo(volumes, codigo)
  if (noVolume) return noVolume
  const tabela = SUROD_CODIGOS.find((item) => item.codigo === codigo)
  if (!tabela?.volumePadrao) return null
  return volumes.find((volume) => volume.id === tabela.volumePadrao) ?? null
}

function nomeDoCodigo(volumes: VolumeAnalise[], codigo: string): string {
  return (
    documentoDoCodigo(volumes, codigo)?.nome ??
    SUROD_CODIGOS.find((item) => item.codigo === codigo)?.nome ??
    codigo
  )
}

function atalhoPorPalavra(nomeArquivo: string): string[] {
  const hits = REGRAS.filter((regra) => regra.padroes.some((padrao) => padrao.test(nomeArquivo))).map(
    (regra) => regra.codigo,
  )
  if (hits.includes('PLANTA_SITUACAO')) return hits.filter((codigo) => codigo !== 'PLANTA')
  return hits
}

function codigosNoNome(nomeArquivo: string): string[] {
  const daTabela = surodNoNome(nomeArquivo).map((item) => item.codigo)
  if (daTabela.length > 0) return daTabela
  return atalhoPorPalavra(nomeArquivo)
}

export function classificarArquivoLivre(
  nomeArquivo: string,
  volumes: VolumeAnalise[],
): ClassificacaoLivre {
  const hits = [...new Set(codigosNoNome(nomeArquivo))]
  const resolvidos = hits
    .map((codigo) => {
      const volume = volumePadraoDoCodigo(volumes, codigo)
      return volume ? { codigo, volume } : null
    })
    .filter((item): item is { codigo: string; volume: VolumeAnalise } => Boolean(item))

  if (resolvidos.length === 0) return { status: 'desconhecido' }
  if (resolvidos.length > 1) {
    return {
      status: 'ambiguo',
      opcoes: resolvidos.map((item) => ({
        codigo: item.codigo,
        nome: nomeDoCodigo(volumes, item.codigo),
      })),
    }
  }
  const { codigo, volume } = resolvidos[0]
  return {
    status: 'unico',
    codigo,
    nome: nomeDoCodigo(volumes, codigo),
    tipoDocumento: TIPO_POR_CODIGO[codigo] ?? 'desconhecido',
    volumeId: volume.id,
    volumeNome: volume.nome,
  }
}

export function classificarArquivo(
  nomeArquivo: string,
  volumes: VolumeAnalise[],
  volumeId: string,
): ClassificacaoArquivo {
  const livre = classificarArquivoLivre(nomeArquivo, volumes)
  if (livre.status === 'desconhecido' || livre.status === 'ambiguo') return livre
  if (livre.volumeId !== volumeId) {
    return {
      status: 'outro_volume',
      codigo: livre.codigo,
      nome: livre.nome,
      volumeId: livre.volumeId,
      volumeNome: livre.volumeNome,
    }
  }
  return {
    status: 'unico',
    codigo: livre.codigo,
    nome: livre.nome,
    tipoDocumento: livre.tipoDocumento,
  }
}

export function rotearArquivo(
  nomeArquivo: string,
  volumes: VolumeAnalise[],
  volumeSolicitado: string | undefined,
  autoRoute: boolean,
): RoteamentoArquivo {
  const livre = classificarArquivoLivre(nomeArquivo, volumes)
  if (livre.status === 'ambiguo') {
    return {
      volumeId: volumeSolicitado,
      volumeRecebidoId: volumeSolicitado,
      tipoDocumento: 'desconhecido',
      inconsistente: false,
      ambiguo: livre.opcoes,
    }
  }
  if (livre.status === 'desconhecido') {
    return {
      volumeId: volumeSolicitado,
      volumeRecebidoId: volumeSolicitado,
      tipoDocumento: 'desconhecido',
      inconsistente: false,
    }
  }
  const sugerido = livre.volumeId
  const drop = volumeSolicitado
  const inconsistente = Boolean(drop && drop !== sugerido)
  const volumeId = autoRoute ? sugerido : (drop || sugerido)
  return {
    volumeId,
    volumeRecebidoId: drop,
    tipoDocumento: livre.tipoDocumento,
    codigo: livre.codigo,
    inconsistente,
    volumeSugeridoId: sugerido,
    volumeSugeridoNome: livre.volumeNome,
  }
}

export function tipoDocumentoDoCodigo(codigo: string): TipoDocumentoAnexo {
  return TIPO_POR_CODIGO[codigo] ?? 'outro'
}

export type PresencaDocumento = {
  codigo: string
  nome: string
  obrigatorio: boolean
  apresentado: boolean
}

export function presencaDoVolume(
  volume: VolumeAnalise,
  arquivos: Array<{ nome: string }>,
  volumes: VolumeAnalise[],
): PresencaDocumento[] {
  const apresentados = new Set<string>()
  for (const arquivo of arquivos) {
    const livre = classificarArquivoLivre(arquivo.nome, volumes)
    if (livre.status === 'unico') apresentados.add(livre.codigo)
  }
  return volume.documentosEsperados.map((documento) => ({
    codigo: documento.codigo,
    nome: documento.nome,
    obrigatorio: documento.obrigatorio,
    apresentado: apresentados.has(documento.codigo),
  }))
}
