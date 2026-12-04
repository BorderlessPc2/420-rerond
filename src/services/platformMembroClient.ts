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

export async function upsertPlatformMembro(payload: UpsertMembroPayload): Promise<{
  uid: string
  senhaProvisoria?: string
  created: boolean
}> {
  const res = await callable()({ action: 'upsert', payload })
  const data = res.data as { uid: string; senhaProvisoria?: string; created?: boolean }
  return { uid: data.uid, senhaProvisoria: data.senhaProvisoria, created: Boolean(data.created) }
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