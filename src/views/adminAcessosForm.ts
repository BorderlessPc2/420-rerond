import {
  ROTULO_PAPEL,
  type PlatformModuloId,
  type PlatformRole,
} from '../config/platformAcesso'

export const MSG_EMAIL_INVALIDO = 'E-mail inválido.'
export const MSG_EMAIL_EM_USO = 'Já existe uma conta com este e-mail.'
export const MSG_NOME = 'Informe o nome.'
export const MSG_NOME_LONGO = 'O nome pode ter no máximo 120 caracteres.'
export const MSG_SENHA = 'A senha precisa ter entre 8 e 128 caracteres.'
export const MSG_SENHAS_DIFERENTES = 'As senhas não coincidem.'
export const MSG_MODULO = 'Selecione pelo menos um módulo.'
export const MSG_CONTRATO = 'Selecione pelo menos um contrato para a gestão.'
export const MSG_SEM_CONTRATOS = 'Não há contratos cadastrados. Cadastre um contrato ou desmarque Gestão de contratos.'
export const MSG_SALVAR = 'Não foi possível salvar o acesso.'

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

export type FormAcesso = {
  email: string
  displayName: string
  role: PlatformRole
  modulos: PlatformModuloId[]
  gestaoContratoIds: string[]
  ativo: boolean
  password: string
}

export type ErrosFormAcesso = {
  email?: string
  displayName?: string
  password?: string
  modulos?: string
  contratos?: string
}

export function rotuloPapel(role: PlatformRole): string {
  return ROTULO_PAPEL[role]
}

export function emailFormatoValido(email: string): boolean {
  return EMAIL_RE.test(email.trim().toLowerCase())
}

export function rascunhoAlterado(atual: FormAcesso, inicial: FormAcesso): boolean {
  return JSON.stringify(atual) !== JSON.stringify(inicial)
}

export function ordenarMembros<T extends { displayName: string; ativo: boolean }>(lista: T[]): T[] {
  return [...lista].sort((a, b) => {
    const aAtivo = a.ativo !== false
    const bAtivo = b.ativo !== false
    if (aAtivo !== bAtivo) return aAtivo ? -1 : 1
    return a.displayName.localeCompare(b.displayName, 'pt-BR', { sensitivity: 'base' })
  })
}

export function validarFormAcesso(
  form: FormAcesso,
  opts: { contratosDisponiveis: number; emailEmUso?: boolean },
): ErrosFormAcesso {
  const erros: ErrosFormAcesso = {}
  const email = form.email.trim().toLowerCase()
  if (!EMAIL_RE.test(email)) erros.email = MSG_EMAIL_INVALIDO
  else if (opts.emailEmUso) erros.email = MSG_EMAIL_EM_USO

  const nome = form.displayName.trim()
  if (!nome) erros.displayName = MSG_NOME
  else if (nome.length > 120) erros.displayName = MSG_NOME_LONGO

  const senha = form.password.trim()
  if (senha && (senha.length < 8 || senha.length > 128)) erros.password = MSG_SENHA

  if (form.role === 'membro' || form.role === 'leitura') {
    if (form.modulos.length === 0) erros.modulos = MSG_MODULO
    if (form.modulos.includes('gestao_contratos')) {
      if (opts.contratosDisponiveis === 0) erros.contratos = MSG_SEM_CONTRATOS
      else if (form.gestaoContratoIds.length === 0) erros.contratos = MSG_CONTRATO
    }
  }

  return erros
}

export function formularioValido(erros: ErrosFormAcesso): boolean {
  return Object.keys(erros).length === 0
}

export function mensagemErroAcesso(error: unknown): string {
  if (error && typeof error === 'object' && 'message' in error) {
    const message = String((error as { message?: string }).message ?? '').trim()
    if (!message || message.toLowerCase() === 'internal') return MSG_SALVAR
    if (message.includes('enfileirar ou iniciar a análise')) return MSG_SALVAR
    return message
  }
  return MSG_SALVAR
}
