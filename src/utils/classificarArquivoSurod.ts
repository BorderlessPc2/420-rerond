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

function codigosNoNome(nome: string): string[] {
  const hits = REGRAS.filter((regra) => regra.padroes.some((padrao) => padrao.test(nome))).map(
    (regra) => regra.codigo,
  )
  if (hits.includes('PLANTA_SITUACAO')) return hits.filter((codigo) => codigo !== 'PLANTA')
  return hits
}

function volumeDoCodigo(volumes: VolumeAnalise[], codigo: string): VolumeAnalise | null {
  return volumes.find((volume) => volume.documentosEsperados.some((item) => item.codigo === codigo)) ?? null
}

export function classificarArquivo(
  nomeArquivo: string,
  volumes: VolumeAnalise[],
  volumeId: string,
): ClassificacaoArquivo {
  const hits = codigosNoNome(nomeArquivo).filter((codigo) => volumeDoCodigo(volumes, codigo))
  if (hits.length === 0) return { status: 'desconhecido' }
  if (hits.length > 1) {
    return {
      status: 'ambiguo',
      opcoes: hits.map((codigo) => ({
        codigo,
        nome: documentoDoCodigo(volumes, codigo)?.nome ?? codigo,
      })),
    }
  }
  const codigo = hits[0]
  const volume = volumeDoCodigo(volumes, codigo)
  const documento = documentoDoCodigo(volumes, codigo)
  if (!volume || !documento) return { status: 'desconhecido' }
  if (volume.id !== volumeId) {
    return {
      status: 'outro_volume',
      codigo,
      nome: documento.nome,
      volumeId: volume.id,
      volumeNome: volume.nome,
    }
  }
  return {
    status: 'unico',
    codigo,
    nome: documento.nome,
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
