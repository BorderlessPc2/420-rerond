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

const VOLUMES: Record<string, VolumeAnalise[]> = {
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

export function volumesDoTipo(tipoAnaliseId: string | null | undefined): VolumeAnalise[] {
  if (!tipoAnaliseId) return []
  return VOLUMES[tipoAnaliseId] ?? []
}

export function documentoDoCodigo(volumes: VolumeAnalise[], codigo: string): DocumentoEsperado | null {
  for (const volume of volumes) {
    const found = volume.documentosEsperados.find((item) => item.codigo === codigo)
    if (found) return found
  }
  return null
}
