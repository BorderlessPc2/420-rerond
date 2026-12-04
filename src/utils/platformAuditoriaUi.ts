import type { PlatformModuloId } from '../config/platformAcesso'
import { PLATFORM_MODULOS } from '../config/platformAcesso'

export type HistoricoItem = {
  id: string
  tipo: string
  resumo: string
  criadoEm: string | null
  actorEmail?: string
  actorNome?: string
  detalhes?: Record<string, unknown>
}

export function rotuloModulo(id: string): string {
  return PLATFORM_MODULOS.find((m) => m.id === id)?.label ?? id
}

export function formatarDataHoraAuditoria(iso: string | null | undefined): string {
  if (!iso) return '—'
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return iso
  return new Intl.DateTimeFormat('pt-BR', {
    dateStyle: 'short',
    timeStyle: 'short',
  }).format(d)
}

export function iniciaisAvatar(nome: string): string {
  const partes = nome.trim().split(/\s+/).filter(Boolean)
  if (!partes.length) return '?'
  if (partes.length === 1) return partes[0].slice(0, 2).toUpperCase()
  return `${partes[0][0]}${partes[partes.length - 1][0]}`.toUpperCase()
}

export function detalhesAcessoLegivel(detalhes?: Record<string, unknown>): string | null {
  if (!detalhes || typeof detalhes !== 'object') return null
  const depois = detalhes.depois as Record<string, unknown> | undefined
  if (!depois) return null
  const linhas: string[] = []
  if (typeof depois.role === 'string') linhas.push(`Perfil: ${depois.role}`)
  if (typeof depois.ativo === 'boolean') linhas.push(depois.ativo ? 'Conta ativa' : 'Conta desativada')
  if (Array.isArray(depois.modulos)) {
    linhas.push(
      `Módulos: ${(depois.modulos as PlatformModuloId[]).map(rotuloModulo).join(', ') || 'nenhum'}`,
    )
  }
  if (Array.isArray(depois.gestaoContratoIds)) {
    const qtd = (depois.gestaoContratoIds as string[]).length
    linhas.push(`Contratos na gestão: ${qtd}`)
  }
  return linhas.length ? linhas.join(' · ') : null
}