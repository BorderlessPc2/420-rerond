export type DocumentoEsperado = {
  codigo: string
  nome: string
  obrigatorio: boolean
}

export type VolumeAnalise = {
  id: string
  nome: string
  ordem: number
  documentosEsperados: DocumentoEsperado[]
}

const doc = (codigo: string, nome: string, obrigatorio = true): DocumentoEsperado => ({
  codigo,
  nome,
  obrigatorio,
})

export const VOLUMES_PADRAO: Record<string, VolumeAnalise[]> = {
  'pac-viabilidade': [
    {
      id: 'vol-1',
      nome: 'Volume I',
      ordem: 1,
      documentosEsperados: [
        doc('REQUERIMENTO', 'Requerimento'),
        doc('PROPRIEDADE', 'Propriedade / vínculo'),
        doc('ART', 'ART'),
        doc('MEMORIAL', 'Memorial'),
        doc('DECLARACAO', 'Declaração'),
      ],
    },
    {
      id: 'vol-2',
      nome: 'Volume II',
      ordem: 2,
      documentosEsperados: [
        doc('GEOMETRICO', 'Geométrico'),
        doc('PLANTA_SITUACAO', 'Planta de situação'),
        doc('AUXILIARES', 'Perfil, gabarito ou visibilidade', false),
      ],
    },
  ],
  'pac-executivo': [
    {
      id: 'vol-1',
      nome: 'Volume I — estudos e memoriais',
      ordem: 1,
      documentosEsperados: [
        doc('REQUERIMENTO', 'Requerimento'),
        doc('MEMORIAL', 'Memorial'),
        doc('ART', 'ART'),
        doc('DECLARACAO', 'Declaração'),
      ],
    },
    {
      id: 'vol-2',
      nome: 'Volume II — disciplinas',
      ordem: 2,
      documentosEsperados: [
        doc('TOPOGRAFIA', 'Topografia'),
        doc('GEOMETRICO', 'Geométrico'),
        doc('TERRAPLENAGEM', 'Terraplenagem'),
        doc('PAVIMENTACAO', 'Pavimentação'),
        doc('DRENAGEM', 'Drenagem'),
        doc('SINALIZACAO', 'Sinalização'),
      ],
    },
    {
      id: 'vol-3',
      nome: 'Volume III — administrativos',
      ordem: 3,
      documentosEsperados: [
        doc('CRONOGRAMA', 'Cronograma', false),
        doc('ART', 'ART'),
      ],
    },
  ],
  poc: [
    {
      id: 'vol-1',
      nome: 'Volume I — relatório',
      ordem: 1,
      documentosEsperados: [
        doc('REQUERIMENTO', 'Requerimento'),
        doc('MEMORIAL', 'Memorial'),
        doc('ART', 'ART'),
        doc('DECLARACAO', 'Declaração'),
      ],
    },
    {
      id: 'vol-2',
      nome: 'Volume II — projetos',
      ordem: 2,
      documentosEsperados: [
        doc('PLANTA', 'Planta'),
        doc('AUXILIARES', 'Perfil'),
        doc('SINALIZACAO', 'Sinalização', false),
      ],
    },
    {
      id: 'vol-3',
      nome: 'Volume III — complementares',
      ordem: 3,
      documentosEsperados: [doc('CRONOGRAMA', 'Cronograma', false)],
    },
  ],
}

export function parseVolumes(raw: unknown): VolumeAnalise[] {
  if (!Array.isArray(raw)) return []
  return raw
    .filter((item) => item && typeof item === 'object')
    .map((item, index) => {
      const volume = item as Record<string, unknown>
      const documentos = Array.isArray(volume.documentosEsperados)
        ? volume.documentosEsperados
            .filter((doc) => doc && typeof doc === 'object')
            .map((doc) => {
              const row = doc as Record<string, unknown>
              return {
                codigo: String(row.codigo ?? '').trim(),
                nome: String(row.nome ?? '').trim(),
                obrigatorio: row.obrigatorio !== false,
              }
            })
            .filter((doc) => doc.codigo || doc.nome)
        : []
      return {
        id: String(volume.id ?? '').trim(),
        nome: String(volume.nome ?? '').trim(),
        ordem: Number(volume.ordem) || index + 1,
        documentosEsperados: documentos,
      }
    })
    .filter((volume) => volume.id && volume.nome)
    .sort((a, b) => a.ordem - b.ordem)
}

export function volumesDoTipo(
  tipoAnaliseId: string | null | undefined,
  tipo?: { volumes?: VolumeAnalise[] | null } | null,
): VolumeAnalise[] {
  const doTipo = tipo?.volumes?.length ? tipo.volumes : []
  if (doTipo.length > 0) return [...doTipo].sort((a, b) => a.ordem - b.ordem)
  if (!tipoAnaliseId) return []
  return VOLUMES_PADRAO[tipoAnaliseId] ?? []
}

export function documentoDoCodigo(volumes: VolumeAnalise[], codigo: string): DocumentoEsperado | null {
  for (const volume of volumes) {
    const found = volume.documentosEsperados.find((item) => item.codigo === codigo)
    if (found) return found
  }
  return null
}
