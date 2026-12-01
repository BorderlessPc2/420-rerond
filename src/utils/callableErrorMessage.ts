import { FirebaseError } from 'firebase/app'

/** Extrai mensagem legível de erros de callables Firebase (evita só "INTERNAL"). */
export function extractCallableErrorMessage(error: unknown, fallback = 'Erro ao processar a solicitação.'): string {
  if (error instanceof FirebaseError) {
    const code = (error.code || '').replace(/^functions\//, '')
    const detail =
      typeof error.message === 'string' && error.message.trim() && error.message !== 'INTERNAL'
        ? error.message.trim()
        : ''
    const custom =
      typeof (error as FirebaseError & { customData?: { message?: string } }).customData?.message === 'string'
        ? String((error as FirebaseError & { customData?: { message?: string } }).customData?.message).trim()
        : ''

    const body = custom || detail
    if (body) return body

    if (code === 'internal' || body === 'INTERNAL') {
      return 'Falha temporária no servidor ao enfileirar ou iniciar a análise. Aguarde alguns segundos e tente novamente.'
    }
    if (code === 'unauthenticated') return 'Sessão expirada. Faça login novamente.'
    if (code === 'failed-precondition' && detail) return detail
    return detail || fallback
  }

  if (error instanceof Error && error.message.trim()) {
    const msg = error.message.trim()
    if (msg === 'INTERNAL') {
      return 'Falha temporária no servidor ao enfileirar ou iniciar a análise. Aguarde alguns segundos e tente novamente.'
    }
    return msg
  }

  return fallback
}