import { httpsCallable } from 'firebase/functions'
import { functions } from '../lib/firebase'
import type { PlatformMembro, PlatformModuloId, PlatformRole } from '../config/platformAcesso'

export type PlatformMembroListItem = PlatformMembro & { uid: string }

export type UpsertMembroPayload = {
  email: string
  displayName: string
  role: PlatformRole
  modulos: PlatformModuloId[]
  gestaoContratoIds: string[]
  ativo: boolean
  password?: string
}

const callable = () => httpsCallable(functions, 'adminPlatformMembro')

export async function bootstrapPlatformSuperAdminSelf(): Promise<void> {
  await callable()({ action: 'bootstrapSelf' })
}

export async function listarPlatformMembros(): Promise<PlatformMembroListItem[]> {
  const res = await callable()({ action: 'list' })
  const data = res.data as { membros: PlatformMembroListItem[] }
  return data.membros ?? []
}

export async function checarEmailPlataforma(email: string, ignorarUid?: string): Promise<boolean> {
  const res = await callable()({ action: 'checarEmail', payload: { email, ignorarUid } })
  const data = res.data as { existe?: boolean }
  return Boolean(data.existe)
}

export async function criarPlatformMembro(payload: UpsertMembroPayload): Promise<{
  uid: string
  conviteEnviado: boolean
  senhaProvisoria: string
}> {
  const res = await callable()({ action: 'create', payload })
  const data = res.data as { uid: string; conviteEnviado?: boolean; senhaProvisoria?: string }
  return {
    uid: data.uid,
    conviteEnviado: Boolean(data.conviteEnviado),
    senhaProvisoria: data.senhaProvisoria ?? '',
  }
}

export async function atualizarPlatformMembro(
  payload: UpsertMembroPayload & { uid: string },
): Promise<{ uid: string; senhaDefinida: boolean; conviteEnviado: boolean }> {
  const res = await callable()({ action: 'update', payload })
  const data = res.data as { uid: string; senhaDefinida?: boolean; conviteEnviado?: boolean }
  return {
    uid: data.uid,
    senhaDefinida: Boolean(data.senhaDefinida),
    conviteEnviado: Boolean(data.conviteEnviado),
  }
}

export async function reenviarConvitePlatformMembro(uid: string): Promise<boolean> {
  const res = await callable()({ action: 'reenviarConvite', payload: { uid } })
  const data = res.data as { conviteEnviado?: boolean }
  return Boolean(data.conviteEnviado)
}

export async function excluirPlatformMembro(uid: string): Promise<void> {
  await callable()({ action: 'excluir', payload: { uid } })
}

export async function confirmarTrocaSenha(password: string, displayName: string): Promise<void> {
  await callable()({ action: 'confirmarTrocaSenha', payload: { password, displayName } })
}

export async function atualizarMeuNome(displayName: string): Promise<void> {
  await callable()({ action: 'atualizarMeuPerfil', payload: { displayName } })
}

export type PlatformMembroDetalhe = {
  membro: PlatformMembroListItem | null
  auth: {
    photoURL: string | null
    email: string
    displayName: string
    disabled: boolean
    lastSignInTime: string | null
    creationTime: string | null
  }
  historico: Array<{
    id: string
    tipo: string
    resumo: string
    criadoEm: string | null
    actorEmail?: string
    actorNome?: string
    detalhes?: Record<string, unknown>
  }>
}

export async function detalhePlatformMembro(uid: string): Promise<PlatformMembroDetalhe> {
  const res = await callable()({ action: 'detalhe', payload: { uid } })
  return res.data as PlatformMembroDetalhe
}