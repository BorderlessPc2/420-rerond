import {
  EmailAuthProvider,
  reauthenticateWithCredential,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signOut,
  updatePassword,
  type User,
} from 'firebase/auth'
import { auth } from '../../lib/firebase'

export interface LoginCredentials {
  email: string
  password: string
}

export const login = async (
  email: string,
  password: string,
): Promise<User> => {
  const credential = await signInWithEmailAndPassword(auth, email.trim(), password)
  return credential.user
}

export const logout = async (): Promise<void> => {
  await signOut(auth)
}

export async function enviarRecuperacaoSenha(email: string): Promise<void> {
  const destino = email.trim()
  const continuar = {
    url: `${window.location.origin}/login`,
    handleCodeInApp: false,
  }
  try {
    await sendPasswordResetEmail(auth, destino, continuar)
  } catch (err) {
    const code = err && typeof err === 'object' && 'code' in err ? String((err as { code: string }).code) : ''
    if (code !== 'auth/unauthorized-continue-uri') throw err
    await sendPasswordResetEmail(auth, destino)
  }
}

export async function trocarSenhaComAtual(senhaAtual: string, senhaNova: string): Promise<void> {
  const user = auth.currentUser
  if (!user?.email) {
    throw new Error('Entre de novo para alterar a senha.')
  }
  const credencial = EmailAuthProvider.credential(user.email, senhaAtual)
  await reauthenticateWithCredential(user, credencial)
  await updatePassword(user, senhaNova)
}
