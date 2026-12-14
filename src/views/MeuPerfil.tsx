import { useEffect, useState } from 'react'
import { ROTULO_PAPEL } from '../config/platformAcesso'
import { useAuth } from '../auth/AuthProvider'
import { usePlatformMember } from '../auth/PlatformMemberProvider'
import { trocarSenhaComAtual } from '../services/auth/authService'
import { atualizarMeuNome } from '../services/platformMembroClient'
import { MSG_SENHA, MSG_SENHAS_DIFERENTES, mensagemErroAcesso } from './adminAcessosForm'
import './MeuPerfil.css'

function mensagemSenha(err: unknown): string {
  const code = err && typeof err === 'object' && 'code' in err ? String((err as { code: string }).code) : ''
  if (code === 'auth/wrong-password' || code === 'auth/invalid-credential') return 'A senha atual não confere.'
  if (code === 'auth/too-many-requests') return 'Muitas tentativas. Aguarde um pouco e tente de novo.'
  if (code === 'auth/weak-password') return MSG_SENHA
  if (err instanceof Error && err.message && !err.message.startsWith('Firebase')) return err.message
  return 'Não foi possível alterar a senha.'
}

export default function MeuPerfil() {
  const { user } = useAuth()
  const { membro } = usePlatformMember()
  const [nome, setNome] = useState('')
  const [erroNome, setErroNome] = useState('')
  const [okNome, setOkNome] = useState('')
  const [salvandoNome, setSalvandoNome] = useState(false)
  const [atual, setAtual] = useState('')
  const [senha, setSenha] = useState('')
  const [confirmacao, setConfirmacao] = useState('')
  const [erroSenha, setErroSenha] = useState('')
  const [okSenha, setOkSenha] = useState('')
  const [salvandoSenha, setSalvandoSenha] = useState(false)

  useEffect(() => {
    const vindo = membro?.displayName || user?.displayName || ''
    setNome((campo) => campo || vindo)
  }, [membro?.displayName, user?.displayName])

  const email = membro?.email || user?.email || ''
  const papel = membro?.role ? ROTULO_PAPEL[membro.role] : null

  const salvarNome = async (event: React.FormEvent) => {
    event.preventDefault()
    const nomeLimpo = nome.trim()
    if (!nomeLimpo) {
      setErroNome('Informe o nome.')
      setOkNome('')
      return
    }
    if (nomeLimpo.length > 120) {
      setErroNome('O nome pode ter no máximo 120 caracteres.')
      setOkNome('')
      return
    }
    setSalvandoNome(true)
    setErroNome('')
    setOkNome('')
    try {
      await atualizarMeuNome(nomeLimpo)
      setOkNome('Nome atualizado.')
    } catch (err) {
      setErroNome(mensagemErroAcesso(err))
    } finally {
      setSalvandoNome(false)
    }
  }

  const salvarSenha = async (event: React.FormEvent) => {
    event.preventDefault()
    const nova = senha.trim()
    if (!atual) {
      setErroSenha('Informe a senha atual.')
      setOkSenha('')
      return
    }
    if (nova.length < 8 || nova.length > 128) {
      setErroSenha(MSG_SENHA)
      setOkSenha('')
      return
    }
    if (nova !== confirmacao.trim()) {
      setErroSenha(MSG_SENHAS_DIFERENTES)
      setOkSenha('')
      return
    }
    setSalvandoSenha(true)
    setErroSenha('')
    setOkSenha('')
    try {
      await trocarSenhaComAtual(atual, nova)
      setAtual('')
      setSenha('')
      setConfirmacao('')
      setOkSenha('Senha atualizada.')
    } catch (err) {
      setErroSenha(mensagemSenha(err))
    } finally {
      setSalvandoSenha(false)
    }
  }

  return (
    <section className="perfil-page">
      <header className="perfil-cabecalho">
        <h1>Meu perfil</h1>
        <p>
          Nome e senha deste acesso. Se esquecer a senha, use Esqueci minha senha na tela de entrada.
        </p>
      </header>

      <form className="perfil-card" onSubmit={(event) => void salvarNome(event)}>
        <h2>Identificação</h2>
        <label htmlFor="perfil-nome">Nome</label>
        <input id="perfil-nome" type="text" autoComplete="name" value={nome} onChange={(event) => setNome(event.target.value)} />
        <label htmlFor="perfil-email">E-mail</label>
        <input id="perfil-email" type="email" value={email} readOnly />
        {papel && <p className="perfil-papel">Papel: {papel}</p>}
        {erroNome && <p className="perfil-erro" role="alert">{erroNome}</p>}
        {okNome && <p className="perfil-ok" role="status">{okNome}</p>}
        <button type="submit" disabled={salvandoNome}>{salvandoNome ? 'Salvando…' : 'Salvar nome'}</button>
      </form>

      <form className="perfil-card" onSubmit={(event) => void salvarSenha(event)}>
        <h2>Senha</h2>
        <p>A senha atual confirma que é você. A nova precisa ter de 8 a 128 caracteres.</p>
        <label htmlFor="perfil-senha-atual">Senha atual</label>
        <input id="perfil-senha-atual" type="password" autoComplete="current-password" value={atual} onChange={(event) => setAtual(event.target.value)} />
        <label htmlFor="perfil-senha-nova">Nova senha</label>
        <input id="perfil-senha-nova" type="password" autoComplete="new-password" value={senha} onChange={(event) => setSenha(event.target.value)} />
        <label htmlFor="perfil-senha-confirma">Confirmar nova senha</label>
        <input id="perfil-senha-confirma" type="password" autoComplete="new-password" value={confirmacao} onChange={(event) => setConfirmacao(event.target.value)} />
        {erroSenha && <p className="perfil-erro" role="alert">{erroSenha}</p>}
        {okSenha && <p className="perfil-ok" role="status">{okSenha}</p>}
        <button type="submit" disabled={salvandoSenha}>{salvandoSenha ? 'Salvando…' : 'Alterar senha'}</button>
      </form>
    </section>
  )
}
