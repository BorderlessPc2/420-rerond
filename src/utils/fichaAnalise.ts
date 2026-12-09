import type { AnaliseEtapa, ChecklistItem, FichaAnalise, FichaIdentificacao, FichaVolume } from '../models/Solicitacao'
import { parseConformidadeChecklist } from './checklistConformidade'

export function apontamentosDeChecklist(raw?: string | null): string {
  if (!raw) return ''
  const itens = parseConformidadeChecklist(raw)
  if (!itens) return ''
  return formatarItens(itens)
}

export function formatarItens(itens: ChecklistItem[]): string {
  return itens
    .filter((item) => item.status !== 'OK')
    .map((item) => {
      const linhas = [`**${item.item}**`]
      if (item.situacaoEncontrada?.trim()) linhas.push(item.situacaoEncontrada.trim())
      if (item.orientacao?.trim()) linhas.push(item.orientacao.trim())
      return linhas.join('\n')
    })
    .join('\n\n')
}

export function fichaInicial(params: {
  salva?: FichaAnalise | null
  checklist?: string | null
  identificacao: FichaIdentificacao
}): FichaAnalise {
  if (params.salva?.identificacao) return params.salva
  return {
    identificacao: params.identificacao,
    apontamentos: apontamentosDeChecklist(params.checklist),
    volumes: params.salva?.volumes,
    compatibilizacao: params.salva?.compatibilizacao,
    parcial: params.salva?.parcial,
  }
}

export function textoFicha(ficha: FichaAnalise): string {
  const id = ficha.identificacao
  const capa = [
    id.concessionaria && `Concessionária: ${id.concessionaria}`,
    id.tipoProjeto && `Tipo de projeto: ${id.tipoProjeto}`,
    id.fase && `Fase: ${id.fase}`,
    id.interessado && `Interessado: ${id.interessado}`,
    id.rodovia && `Rodovia: ${id.rodovia}`,
    id.kilometragem && `Quilometragem: ${id.kilometragem}`,
    id.municipio && `Município: ${id.municipio}`,
    id.uf && `UF: ${id.uf}`,
    id.numeroArt && `ART: ${id.numeroArt}`,
    id.responsavelTecnico && `Responsável técnico: ${id.responsavelTecnico}`,
  ].filter(Boolean)
  const blocos = [capa.join('\n')]
  if (ficha.parcial) blocos.push('PARCIAL')
  if (ficha.volumes && ficha.volumes.length > 0) {
    for (const volume of ficha.volumes) {
      blocos.push(`## ${volume.nome}\n${volume.apontamentos}`.trim())
    }
  } else if (ficha.apontamentos.trim()) {
    blocos.push(ficha.apontamentos.trim())
  }
  if (ficha.compatibilizacao?.trim()) {
    blocos.push(`## Compatibilização\n${ficha.compatibilizacao.trim()}`)
  }
  return blocos.filter(Boolean).join('\n\n')
}

export function substituirSecao(
  ficha: FichaAnalise,
  secao: string,
  texto: string,
): FichaAnalise {
  if (secao === 'compatibilizacao') return { ...ficha, compatibilizacao: texto }
  if (secao === 'apontamentos') return { ...ficha, apontamentos: texto }
  const volumes = (ficha.volumes ?? []).map((volume) =>
    volume.volumeId === secao ? { ...volume, apontamentos: texto } : volume,
  )
  return { ...ficha, volumes }
}

export function secaoDaFicha(ficha: FichaAnalise, secao: string): string {
  if (secao === 'compatibilizacao') return ficha.compatibilizacao ?? ''
  if (secao === 'apontamentos') return ficha.apontamentos
  return ficha.volumes?.find((volume) => volume.volumeId === secao)?.apontamentos ?? ''
}

export function volumesDaFicha(ficha: FichaAnalise): FichaVolume[] {
  return ficha.volumes ?? []
}

export function parseFichaSalva(value: unknown): FichaAnalise | null {
  if (!value || typeof value !== 'object') return null
  const raw = value as Record<string, unknown>
  const id = raw.identificacao
  if (!id || typeof id !== 'object') return null
  const identificacao = id as Record<string, unknown>
  const texto = (item: unknown) => (typeof item === 'string' ? item : '')
  const volumes = Array.isArray(raw.volumes)
    ? raw.volumes.flatMap((item) => {
        if (!item || typeof item !== 'object') return []
        const volume = item as Record<string, unknown>
        const volumeId = texto(volume.volumeId)
        if (!volumeId) return []
        return [{
          volumeId,
          nome: texto(volume.nome) || volumeId,
          apontamentos: texto(volume.apontamentos),
        }]
      })
    : undefined
  return {
    identificacao: {
      concessionaria: texto(identificacao.concessionaria),
      tipoProjeto: texto(identificacao.tipoProjeto),
      fase: texto(identificacao.fase),
      interessado: texto(identificacao.interessado),
      rodovia: texto(identificacao.rodovia),
      kilometragem: texto(identificacao.kilometragem) || undefined,
      municipio: texto(identificacao.municipio) || undefined,
      uf: texto(identificacao.uf) || undefined,
      numeroArt: texto(identificacao.numeroArt) || undefined,
      responsavelTecnico: texto(identificacao.responsavelTecnico) || undefined,
    },
    apontamentos: texto(raw.apontamentos),
    volumes,
    compatibilizacao: texto(raw.compatibilizacao) || undefined,
    parcial: raw.parcial === true,
    editadoEm: texto(raw.editadoEm) || undefined,
    editadoPor: texto(raw.editadoPor) || undefined,
  }
}

export function parseAnaliseEtapa(value: unknown): AnaliseEtapa | null {
  if (!value || typeof value !== 'object') return null
  const raw = value as Record<string, unknown>
  if (raw.tipo !== 'volume' && raw.tipo !== 'compatibilizacao') return null
  return {
    tipo: raw.tipo,
    volumeId: typeof raw.volumeId === 'string' ? raw.volumeId : undefined,
    volumeNome: typeof raw.volumeNome === 'string' ? raw.volumeNome : undefined,
  }
}
