/** Catálogo de módulos da aplicação (sidebar / rotas). */
export const PLATFORM_MODULOS = [
  { id: 'dashboard', label: 'Dashboard', path: '/dashboard' },
  { id: 'gestao_contratos', label: 'Gestão de contratos', path: '/gestao-contratos' },
  { id: 'solicitacoes', label: 'Solicitações', path: '/solicitacoes' },
  { id: 'nova_solicitacao', label: 'Nova solicitação', path: '/nova-solicitacao' },
  { id: 'clientes', label: 'Clientes', path: '/clientes' },
  { id: 'processos', label: 'Processos', path: '/processos' },
  { id: 'ensinar_ia', label: 'Ensinar a IA', path: '/ensinar-ia' },
  { id: 'metricas_ia', label: 'Métricas IA', path: '/metricas-ia' },
  { id: 'configuracoes', label: 'Configurações', path: '/configuracoes' },
  { id: 'concessionarias', label: 'Nova concessionária', path: '/concessionarias/nova' },
  { id: 'admin_acessos', label: 'Administração de acessos', path: '/admin/acessos' },
] as const

export type PlatformModuloId = (typeof PLATFORM_MODULOS)[number]['id']

export type PlatformRole = 'super_admin' | 'admin' | 'membro' | 'leitura'

export const ROTULO_PAPEL: Record<PlatformRole, string> = {
  membro: 'Membro',
  leitura: 'Somente leitura',
  admin: 'Administrador',
  super_admin: 'Super administrador',
}

export type PlatformMembro = {
  email: string
  displayName: string
  role: PlatformRole
  modulos: PlatformModuloId[]
  /** Contratos visíveis na gestão; vazio com role admin/super = todos (regras). */
  gestaoContratoIds: string[]
  ativo: boolean
  /** Primeiro acesso, ou acesso após senha definida pelo administrador. */
  trocarSenha?: boolean
  criadoEm?: unknown
  atualizadoEm?: unknown
  criadoPor?: string
}

export const BOOTSTRAP_SUPER_ADMIN_EMAILS = [
  'borderlessrerond@gmail.com',
].map((e) => e.toLowerCase())

export function normalizarEmail(email: string): string {
  return email.trim().toLowerCase()
}

export function podeEscrever(membro: PlatformMembro | null | undefined): boolean {
  if (!membro) return true
  if (!membro.ativo) return false
  return membro.role !== 'leitura'
}

export function podeGerirMembros(
  membro: PlatformMembro | null | undefined,
  email: string | null | undefined,
): boolean {
  if (!membro?.ativo) {
    return email ? BOOTSTRAP_SUPER_ADMIN_EMAILS.includes(normalizarEmail(email)) : false
  }
  return membro.role === 'super_admin' || membro.role === 'admin'
}

export function acessoTotalGestaoContratos(membro: PlatformMembro | null | undefined): boolean {
  if (!membro?.ativo) return true
  if (membro.role === 'super_admin' || membro.role === 'admin') return true
  return false
}

export function temModulo(
  membro: PlatformMembro | null | undefined,
  modulo: PlatformModuloId,
  email?: string | null,
): boolean {
  if (!membro) return true
  if (!membro.ativo) return false
  if (membro.role === 'super_admin' || membro.role === 'admin') return true
  if (modulo === 'admin_acessos') return podeGerirMembros(membro, email)
  return membro.modulos.includes(modulo)
}

export function gestaoContratoVisivel(
  membro: PlatformMembro | null | undefined,
  contratoId: string,
): boolean {
  if (!membro) return true
  if (!membro.ativo) return false
  if (acessoTotalGestaoContratos(membro)) return true
  if (!membro.modulos.includes('gestao_contratos')) return false
  return membro.gestaoContratoIds.includes(contratoId)
}

export function rotaInicialMembro(membro: PlatformMembro | null | undefined): string {
  if (!membro || acessoTotalGestaoContratos(membro)) return '/dashboard'
  if (
    membro.modulos.includes('gestao_contratos')
    && membro.gestaoContratoIds.length === 1
  ) {
    return `/gestao-contratos/${membro.gestaoContratoIds[0]}`
  }
  for (const mod of PLATFORM_MODULOS) {
    if (mod.id === 'admin_acessos') continue
    if (membro.modulos.includes(mod.id)) return mod.path
  }
  return '/gestao-contratos'
}