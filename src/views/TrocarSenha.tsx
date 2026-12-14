import { useEffect, useState } from 'react'
import { Outlet, useNavigate } from 'react-router-dom'
import { rotaInicialMembro } from '../config/platformAcesso'
import { useAuth } from '../auth/AuthProvider'
import { usePlatformMember } from '../auth/PlatformMemberProvider'
import { logout } from '../services/auth/authService'
import { confirmarTrocaSenha } from '../services/platformMembroClient'
import {
  MSG_SENHA,
  MSG_SENHAS_DIFERENTES,
  mensagemErroAcesso,
} from './adminAcessosForm'
import SplashLoading from '../components/loading/SplashLoading'
import './Login.css'
import './TrocarSenha.css'

export function ExigirSenhaAtualizada() {
  const { membro, loading } = usePlatformMember()
  if (loading) {
    return <SplashLoading label="Carregando" />
  }
  if (membro?.trocarSenha) return <TrocarSenha />
  return <Outlet />
}

export default function TrocarSenha() {
  const { user } = useAuth()
  const { membro } = usePlatformMember()
  const navigate = useNavigate()
  const [nome, setNome] = useState('')
  const [senha, setSenha] = useState('')
  const [confirmacao, setConfirmacao] = useState('')
  const [erro, setErro] = useState('')
  const [salvando, setSalvando] = useState(false)
  const [concluida, setConcluida] = useState(false)

  useEffect(() => {
    if (membro?.displayName) {
      setNome((atual) => atual || membro.displayName)
    }
  }, [membro?.displayName])

  useEffect(() => {
    if (!concluida || !membro || membro.trocarSenha) return
    navigate(rotaInicialMembro(membro), { replace: true })
  }, [concluida, membro, navigate])

  const salvar = async (event: React.FormEvent) => {
    event.preventDefault()
    const nomeLimpo = nome.trim()
    if (!nomeLimpo) {
      setErro('Informe o nome.')
      return
    }
    if (nomeLimpo.length > 120) {
      setErro('O nome pode ter no máximo 120 caracteres.')
      return
    }
    const nova = senha.trim()
    if (nova.length < 8 || nova.length > 128) {
      setErro(MSG_SENHA)
      return
    }
    if (nova !== confirmacao.trim()) {
      setErro(MSG_SENHAS_DIFERENTES)
      return
    }
    setSalvando(true)
    setErro('')
    try {
      await confirmarTrocaSenha(nova, nomeLimpo)
      setConcluida(true)
    } catch (err) {
      setErro(mensagemErroAcesso(err))
    } finally {
      setSalvando(false)
    }
  }

  return (
    <div className="login-container">
      <div className="login-shell">
        <div className="login-box">
          <div className="login-brand">
            <img src="/logo420.png" alt="Logo Baseinfra" className="login-logo" />
          </div>
          <form onSubmit={(event) => void salvar(event)} className="login-form" noValidate>
            <h1 className="trocar-senha-titulo">Configure seu acesso</h1>
            <p className="trocar-senha-texto">
              Confirme como quer ser chamado e escolha uma senha de 8 a 128 caracteres. Essa senha substitui a provisória enviada no convite.
            </p>
            <div className="form-group">
              <label htmlFor="trocar-senha-nome">Nome</label>
              <div className="input-shell">
                <input
                  id="trocar-senha-nome"
                  type="text"
                  autoComplete="name"
                  value={nome}
                  onChange={(event) => setNome(event.target.value)}
                />
              </div>
            </div>
            <div className="form-group">
              <label htmlFor="trocar-senha-nova">Nova senha</label>
              <div className="input-shell">
                <input
                  id="trocar-senha-nova"
                  type="password"
                  autoComplete="new-password"
                  value={senha}
                  onChange={(event) => setSenha(event.target.value)}
                />
              </div>
            </div>
            <div className="form-group">
              <label htmlFor="trocar-senha-confirma">Confirmar senha</label>
              <div className="input-shell">
                <input
                  id="trocar-senha-confirma"
                  type="password"
                  autoComplete="new-password"
                  value={confirmacao}
                  onChange={(event) => setConfirmacao(event.target.value)}
                />
              </div>
            </div>
            {erro && <p className="login-error" role="alert">{erro}</p>}
            {concluida && <p className="trocar-senha-texto">Senha atualizada. Entrando…</p>}
            <button type="submit" className="login-button" disabled={salvando || concluida}>
              {salvando ? 'Salvando…' : 'Salvar senha'}
            </button>
            <button
              type="button"
              className="trocar-senha-sair"
              onClick={() => void logout().then(() => navigate('/login', { replace: true }))}
            >
              Sair{user?.email ? ` (${user.email})` : ''}
            </button>
          </form>
        </div>
      </div>
    </div>
  )
}
