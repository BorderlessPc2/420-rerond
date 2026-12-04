import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { Search, Shield, UserPlus } from 'lucide-react'
import AdminMembroPerfilModal from '../components/admin/AdminMembroPerfilModal'
import ModalGestao from '../components/gestao/ModalGestao'
import {
  PLATFORM_MODULOS,
  podeGerirMembros,
  type PlatformModuloId,
  type PlatformRole,
} from '../config/platformAcesso'
import { useAuth } from '../auth/AuthProvider'
import { usePlatformMember } from '../auth/PlatformMemberProvider'
import { listContratos, type Contrato } from '../services/gestaoContratos'
import {
  bootstrapPlatformSuperAdminSelf,
  listarPlatformMembros,
  upsertPlatformMembro,
  type PlatformMembroListItem,
} from '../services/platformMembroClient'
import './AdminAcessos.css'

const MODULOS_FORM = PLATFORM_MODULOS.filter((m) => m.id !== 'admin_acessos')

const formVazio = () => ({
  email: '',
  displayName: '',
  role: 'membro' as PlatformRole,
  modulos: ['gestao_contratos'] as PlatformModuloId[],
  gestaoContratoIds: [] as string[],
  ativo: true,
  password: '',
})

export default function AdminAcessos() {
  const { user } = useAuth()
  const { membro, legadoSemPerfil, loading: loadingMembro } = usePlatformMember()
  const [contratos, setContratos] = useState<Contrato[]>([])
  const [membros, setMembros] = useState<PlatformMembroListItem[]>([])
  const [form, setForm] = useState(formVazio)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [saving, setSaving] = useState(false)
  const [loading, setLoading] = useState(true)
  const [busca, setBusca] = useState('')
  const [perfilUid, setPerfilUid] = useState<string | null>(null)
  const [editandoUid, setEditandoUid] = useState<string | null>(null)
  const [formAberto, setFormAberto] = useState(false)
  const [formOriginal, setFormOriginal] = useState<string>('')

  const podeGerir = useMemo(
    () => podeGerirMembros(membro, user?.email ?? null),
    [membro, user?.email],
  )

  const membrosFiltrados = useMemo(() => {
    const q = busca.trim().toLowerCase()
    if (!q) return membros
    return membros.filter((m) => {
      const hay = `${m.displayName} ${m.email} ${m.role}`.toLowerCase()
      return hay.includes(q)
    })
  }, [membros, busca])

  const reload = async () => {
    const [lista, contratosLista] = await Promise.all([listarPlatformMembros(), listContratos()])
    setMembros(lista)
    setContratos(contratosLista)
  }

  useEffect(() => {
    if (loadingMembro) return
    if (!podeGerir) {
      setLoading(false)
      return
    }
    void (async () => {
      try {
        if (legadoSemPerfil && user?.email) {
          await bootstrapPlatformSuperAdminSelf()
        }
        await reload()
        setError('')
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Erro ao carregar administração.')
      } finally {
        setLoading(false)
      }
    })()
  }, [loadingMembro, podeGerir, legadoSemPerfil, user?.email])

  const toggleModulo = (id: PlatformModuloId) => {
    setForm((prev) => ({
      ...prev,
      modulos: prev.modulos.includes(id)
        ? prev.modulos.filter((m) => m !== id)
        : [...prev.modulos, id],
    }))
  }

  const toggleContrato = (id: string) => {
    setForm((prev) => ({
      ...prev,
      gestaoContratoIds: prev.gestaoContratoIds.includes(id)
        ? prev.gestaoContratoIds.filter((c) => c !== id)
        : [...prev.gestaoContratoIds, id],
    }))
  }

  const salvar = async (event: React.FormEvent) => {
    event.preventDefault()
    setSaving(true)
    setError('')
    setNotice('')
    try {
      const result = await upsertPlatformMembro({
        email: form.email,
        displayName: form.displayName,
        role: form.role,
        modulos: form.role === 'membro' ? form.modulos : [],
        gestaoContratoIds: form.role === 'membro' ? form.gestaoContratoIds : [],
        ativo: form.ativo,
        password: form.password || undefined,
      })
      await reload()
      setForm(formVazio())
      setEditandoUid(null)
      setFormAberto(false)
      setFormOriginal('')
      if (result.senhaProvisoria) {
        setNotice(
          `Conta criada. Senha provisória (copie agora): ${result.senhaProvisoria}`,
        )
      } else {
        setNotice('Acesso atualizado.')
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível salvar.')
    } finally {
      setSaving(false)
    }
  }

  const cancelarEdicao = () => {
    setForm(formVazio())
    setEditandoUid(null)
    setFormAberto(false)
    setFormOriginal('')
    setError('')
  }

  const abrirNovaConta = () => {
    setForm(formVazio())
    setEditandoUid(null)
    setFormOriginal('')
    setError('')
    setFormAberto(true)
  }

  const formAlterado = editandoUid !== null && JSON.stringify(form) !== formOriginal

  if (loadingMembro || loading) {
    return <p className="admin-acessos-loading">Carregando administração…</p>
  }

  if (!podeGerir) {
    return (
      <section className="admin-acessos-deny">
        <h1>Sem permissão</h1>
        <p>Esta área é restrita a administradores da plataforma.</p>
        <Link to="/">Voltar</Link>
      </section>
    )
  }

  return (
    <div className="admin-acessos">
      <header className="admin-acessos-header">
        <h1>
          <Shield size={22} style={{ marginRight: 8, verticalAlign: 'middle' }} />
          Acessos da plataforma
        </h1>
        <p>
          Crie contas e defina quais módulos e contratos cada pessoa enxerga. Perfis restritos
          (ex.: estagiária PAX) podem ter só Gestão de contratos e um contrato específico com
          todas as abas desse contrato.
        </p>
        <button type="button" className="admin-acessos-nova-conta" onClick={abrirNovaConta}>
          <UserPlus size={18} /> Nova conta
        </button>
      </header>

      {error && <p className="admin-acessos-error" role="alert">{error}</p>}
      {notice && <p className="admin-acessos-success" role="status">{notice}</p>}

      <ModalGestao
        open={formAberto}
        title={editandoUid ? 'Editar acesso' : 'Nova conta'}
        description={editandoUid ? 'Configure os dados, módulos e contratos visíveis para este perfil.' : 'Preencha os dados e defina os acessos da nova conta.'}
        labelledBy="admin-editar-acesso-title"
        describedBy="admin-editar-acesso-desc"
        eyebrow="Acessos da plataforma"
        modalClassName="admin-acessos-editar-modal"
        initialFocus="close"
        onClose={cancelarEdicao}
      >
      <form className="admin-acessos-form" onSubmit={(e) => void salvar(e)}>
        <h2>
          <UserPlus size={18} /> {editandoUid ? 'Configurar perfil' : 'Nova conta'}
        </h2>
        <div className="admin-acessos-grid">
          <label>
            E-mail
            <input
              type="email"
              required
              value={form.email}
              onChange={(e) => setForm({ ...form, email: e.target.value })}
            />
          </label>
          <label>
            Nome
            <input
              required
              value={form.displayName}
              onChange={(e) => setForm({ ...form, displayName: e.target.value })}
            />
          </label>
          <label>
            Perfil
            <select
              value={form.role}
              onChange={(e) => setForm({ ...form, role: e.target.value as PlatformRole })}
            >
              <option value="membro">Membro (acesso configurável)</option>
              <option value="admin">Administrador (todos os módulos, exceto promoção super)</option>
            </select>
          </label>
          <label className="admin-acessos-field-full">
            Senha provisória
            <span className="admin-acessos-hint-inline">
              Opcional. Se vazio, o sistema gera uma senha na criação da conta.
            </span>
            <input
              type="password"
              autoComplete="new-password"
              value={form.password}
              onChange={(e) => setForm({ ...form, password: e.target.value })}
            />
          </label>
        </div>

        {form.role === 'membro' && (
          <>
            <fieldset className="admin-acessos-fieldset">
              <legend>Módulos visíveis</legend>
              <div className="admin-acessos-checks">
                {MODULOS_FORM.map((mod) => (
                  <label key={mod.id}>
                    <input
                      type="checkbox"
                      checked={form.modulos.includes(mod.id)}
                      onChange={() => toggleModulo(mod.id)}
                    />
                    {mod.label}
                  </label>
                ))}
              </div>
            </fieldset>

            {form.modulos.includes('gestao_contratos') && (
              <fieldset className="admin-acessos-fieldset">
                <legend>Contratos na gestão</legend>
                <p className="admin-acessos-hint">
                  Marque apenas os contratos que a pessoa pode abrir (ex.: Consultoria PAX).
                </p>
                <div className="admin-acessos-checks">
                  {contratos.map((c) => (
                    <label key={c.id}>
                      <input
                        type="checkbox"
                        checked={form.gestaoContratoIds.includes(c.id)}
                        onChange={() => toggleContrato(c.id)}
                      />
                      {c.nome}
                    </label>
                  ))}
                </div>
              </fieldset>
            )}
          </>
        )}

        <label className="admin-acessos-inline">
          <input
            type="checkbox"
            checked={form.ativo}
            onChange={(e) => setForm({ ...form, ativo: e.target.checked })}
          />
          Conta ativa
        </label>

        {editandoUid && (
          <p className={formAlterado ? 'admin-acessos-form-status admin-acessos-form-status--dirty' : 'admin-acessos-form-status'}>
            {formAlterado ? 'Há alterações não salvas.' : 'Nenhuma alteração pendente.'}
          </p>
        )}
        <div className="admin-acessos-form-actions">
          {editandoUid && (
            <button type="button" className="admin-acessos-cancelar" onClick={cancelarEdicao}>
              Cancelar
            </button>
          )}
          <button type="submit" disabled={saving}>
            {saving ? 'Salvando…' : editandoUid ? 'Salvar alterações' : 'Salvar acesso'}
          </button>
        </div>
      </form>
      </ModalGestao>

      <section className="admin-acessos-lista-section">
        <div className="admin-acessos-lista-toolbar">
          <h2>Usuários cadastrados</h2>
          <label className="admin-acessos-busca">
            <Search size={18} aria-hidden className="admin-acessos-busca-icon" />
            <span className="visually-hidden">Buscar usuário</span>
            <input
              type="search"
              placeholder="Nome, e-mail ou perfil…"
              value={busca}
              onChange={(e) => setBusca(e.target.value)}
              autoComplete="off"
            />
          </label>
        </div>
        {membrosFiltrados.length === 0 ? (
          <p className="admin-acessos-lista-vazio">
            {busca.trim() ? 'Nenhum usuário corresponde à busca.' : 'Nenhum usuário cadastrado.'}
          </p>
        ) : (
          <ul className="admin-acessos-lista">
            {membrosFiltrados.map((m) => (
              <li key={m.uid}>
                <button
                  type="button"
                  className="admin-acessos-lista-main"
                  onClick={() => setPerfilUid(m.uid)}
                >
                  <strong>{m.displayName}</strong>
                  <span>{m.email}</span>
                  <span>{m.role}</span>
                  <span>
                    {m.role === 'membro'
                      ? `${m.modulos.length} módulo(s) · ${m.gestaoContratoIds.length} contrato(s)`
                      : 'Acesso ampliado'}
                  </span>
                </button>
                <button
                  type="button"
                  className="admin-acessos-edit"
                  onClick={(e) => {
                    e.stopPropagation()
                    const novoForm = {
                      email: m.email,
                      displayName: m.displayName,
                      role: m.role,
                      modulos: m.modulos,
                      gestaoContratoIds: m.gestaoContratoIds,
                      ativo: m.ativo,
                      password: '',
                    }
                    setForm(novoForm)
                    setFormOriginal(JSON.stringify(novoForm))
                    setEditandoUid(m.uid)
                    setFormAberto(true)
                  }}
                >
                  Editar
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      <AdminMembroPerfilModal uid={perfilUid} onClose={() => setPerfilUid(null)} />
    </div>
  )
}