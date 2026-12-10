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
  { codigo: 'AUXILIARES', padroes: [/perfil|gabarito|visibilidade/i] },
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

export type ClassificacaoArquivo =
  | { status: 'unico'; codigo: string; nome: string; tipoDocumento: TipoDocumentoAnexo }
  | { status: 'outro_volume'; codigo: string; nome: string; volumeId: string; volumeNome: string }
  | { status: 'ambiguo'; opcoes: Array<{ codigo: string; nome: string }> }
  | { status: 'desconhecido' }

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

export function classificarArquivo(
  nomeArquivo: string,
  volumes: VolumeAnalise[],
  volumeId: string,
): ClassificacaoArquivo {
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
  if (volume.id !== volumeId) {
    return {
      status: 'outro_volume',
      codigo,
      nome: nomeDoCodigo(volumes, codigo),
      volumeId: volume.id,
      volumeNome: volume.nome,
    }
  }
  return {
    status: 'unico',
    codigo,
    nome: nomeDoCodigo(volumes, codigo),
    tipoDocumento: TIPO_POR_CODIGO[codigo] ?? 'desconhecido',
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
    const classe = classificarArquivo(arquivo.nome, volumes, volume.id)
    if (classe.status === 'unico') apresentados.add(classe.codigo)
  }
  return volume.documentosEsperados.map((documento) => ({
    codigo: documento.codigo,
    nome: documento.nome,
    obrigatorio: documento.obrigatorio,
    apresentado: apresentados.has(documento.codigo),
  }))
}
