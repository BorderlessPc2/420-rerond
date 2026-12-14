import { useEffect, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { Lock, Mail, ShieldCheck } from 'lucide-react'
import { useAuth } from '../auth/AuthProvider'
import { enviarRecuperacaoSenha, login } from '../services/auth/authService'
import { MSG_CONTA_INATIVADA } from '../config/platformAcesso'
import './Login.css'

export default function Login() {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [recuperacao, setRecuperacao] = useState<'fechada' | 'aberta' | 'enviada'>('fechada')
  const { user, loading: authLoading } = useAuth()
  const navigate = useNavigate()
  const location = useLocation()
  const from =
    (location.state as { from?: string } | null)?.from && (location.state as { from: string }).from !== '/login'
      ? (location.state as { from: string }).from
      : '/dashboard'

  useEffect(() => {
    const motivo = (location.state as { motivo?: string; mensagem?: string } | null)?.motivo
    if (motivo === 'inativa') {
      setError(
        (location.state as { mensagem?: string }).mensagem || MSG_CONTA_INATIVADA,
      )
    }
  }, [location.state])

  useEffect(() => {
    if (!authLoading && user) {
      navigate(from, { replace: true })
    }
  }, [authLoading, user, navigate, from])

  const enviarEsqueci = async (e: React.FormEvent) => {
    e.preventDefault()
    const destino = email.trim()
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(destino)) {
      setError('E-mail inválido.')
      return
    }
    setLoading(true)
    setError(null)
    try {
      await enviarRecuperacaoSenha(destino)
      setRecuperacao('enviada')
    } catch (err: unknown) {
      const code = err && typeof err === 'object' && 'code' in err ? String((err as { code: string }).code) : ''
      if (code === 'auth/user-not-found' || code === 'auth/invalid-credential') {
        setRecuperacao('enviada')
      } else if (code === 'auth/invalid-email') {
        setError('E-mail inválido.')
      } else if (code === 'auth/too-many-requests') {
        setError('Muitas tentativas. Aguarde um pouco e tente de novo.')
      } else {
        setError('Não foi possível enviar o link. Tente de novo.')
      }
    } finally {
      setLoading(false)
    }
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setLoading(true)
    setError(null)

    try {
      await login(email, password)
      navigate(from, { replace: true })
    } catch (err: unknown) {
      const code = err && typeof err === 'object' && 'code' in err ? String((err as { code: string }).code) : ''
      if (code === 'auth/user-disabled') {
        setError(MSG_CONTA_INATIVADA)
      } else if (
        code === 'auth/invalid-credential'
        || code === 'auth/wrong-password'
        || code === 'auth/user-not-found'
        || code === 'auth/invalid-email'
      ) {
        setError('E-mail ou senha incorretos.')
      } else {
        const message = err instanceof Error ? err.message : 'Não foi possível entrar. Tente novamente.'
        setError(message)
      }
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="login-container">
      <div className="login-shell">
        <div className="login-box">
          <div className="login-brand">
            <img src="/logo420.png" alt="Logo Baseinfra" className="login-logo" />
          </div>

          <div className="login-trust-pill" aria-hidden="true">
            <ShieldCheck size={14} />
            <span>Acesso seguro Baseinfra</span>
          </div>

          {recuperacao === 'fechada' ? (
          <form onSubmit={handleSubmit} className="login-form">
            <div className="form-group">
              <label htmlFor="email">Email</label>
              <div className="input-shell">
                <Mail size={18} className="input-icon" />
                <input
                  id="email"
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  required
                  placeholder="seu@email.com"
                />
              </div>
            </div>
            <div className="form-group">
              <label htmlFor="password">Senha</label>
              <div className="input-shell">
                <Lock size={18} className="input-icon" />
                <input
                  id="password"
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                  placeholder="••••••••"
                />
              </div>
            </div>
            <button
              type="button"
              className="login-esqueci"
              onClick={() => {
                setError(null)
                setRecuperacao('aberta')
              }}
            >
              Esqueci minha senha
            </button>
            {error && (
              <p className="login-error" role="alert">
                {error}
              </p>
            )}
            <button type="submit" className="login-button" disabled={loading || authLoading}>
              {loading ? 'Entrando...' : 'Entrar'}
            </button>
          </form>
          ) : (
          <form onSubmit={(event) => void enviarEsqueci(event)} className="login-form">
            <p className="login-recuperacao-texto">
              Informe o e-mail da conta. Se ele estiver cadastrado, chega um link para definir uma senha nova.
            </p>
            <div className="form-group">
              <label htmlFor="email-recuperacao">Email</label>
              <div className="input-shell">
                <Mail size={18} className="input-icon" />
                <input
                  id="email-recuperacao"
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  required
                  placeholder="seu@email.com"
                />
              </div>
            </div>
            {recuperacao === 'enviada' && (
              <p className="login-ok" role="status">
                Se houver uma conta com este e-mail, o link foi enviado. Olhe também a caixa de spam.
              </p>
            )}
            {error && (
              <p className="login-error" role="alert">
                {error}
              </p>
            )}
            <button type="submit" className="login-button" disabled={loading || recuperacao === 'enviada'}>
              {loading ? 'Enviando...' : 'Enviar link'}
            </button>
            <button
              type="button"
              className="login-esqueci"
              onClick={() => {
                setError(null)
                setRecuperacao('fechada')
              }}
            >
              Voltar ao login
            </button>
          </form>
          )}

          <p className="login-footnote">
            Plataforma de conformidade para engenharia rodoviária.
          </p>
        </div>
      </div>
    </div>
  )
}
