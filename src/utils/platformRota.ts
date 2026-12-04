import type { PlatformModuloId } from '../config/platformAcesso'

export function moduloParaPathname(pathname: string): PlatformModuloId | null {
  if (pathname.startsWith('/admin/acessos')) return 'admin_acessos'
  if (pathname.startsWith('/gestao-contratos')) return 'gestao_contratos'
  if (pathname.startsWith('/solicitacoes')) return 'solicitacoes'
  if (pathname.startsWith('/nova-solicitacao')) return 'nova_solicitacao'
  if (pathname.startsWith('/clientes')) return 'clientes'
  if (pathname.startsWith('/processos')) return 'processos'
  if (pathname.startsWith('/ensinar-ia')) return 'ensinar_ia'
  if (pathname.startsWith('/metricas-ia')) return 'metricas_ia'
  if (pathname.startsWith('/configuracoes')) return 'configuracoes'
  if (pathname.startsWith('/concessionarias')) return 'concessionarias'
  if (pathname.startsWith('/dashboard')) return 'dashboard'
  return null
}