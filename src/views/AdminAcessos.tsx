import { useEffect, useMemo, useRef, useState } from 'react'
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
  atualizarPlatformMembro,
  bootstrapPlatformSuperAdminSelf,
  checarEmailPlataforma,
  criarPlatformMembro,
  excluirPlatformMembro,
  listarPlatformMembros,
  reenviarConvitePlatformMembro,
  type PlatformMembroListItem,
} from '../services/platformMembroClient'
import {
  emailFormatoValido,
  formularioValido,
  MSG_EMAIL_EM_USO,
  mensagemErroAcesso,
  ordenarMembros,
  rascunhoAlterado,
  rotuloPapel,
  validarFormAcesso,
  type ErrosFormAcesso,
  type FormAcesso,
} from './adminAcessosForm'
import ModuloLoadingSkeleton from '../components/loading/ModuloLoadingSkeleton'
import './AdminAcessos.css'

const MODULOS_FORM = PLATFORM_MODULOS.filter((m) => m.id !== 'admin_acessos')

const formVazio = (): FormAcesso => ({
  email: '',
  displayName: '',
  role: 'membro',
  modulos: ['gestao_contratos'],
  gestaoContratoIds: [],
  ativo: true,
  password: '',
})

type PassoPos =
  | { tipo: 'convite' }
  | { tipo: 'senha'; senha: string; origem: 'criar' | 'editar' }

type ConfirmacaoLista =
  | { tipo: 'excluir'; membro: PlatformMembroListItem }
  | { tipo: 'reenviar'; membro: PlatformMembroListItem }

export default function AdminAcessos() {
  const { user } = useAuth()
  const { membro, legadoSemPerfil, loading: loadingMembro } = usePlatformMember()
  const [contratos, setContratos] = useState<Contrato[]>([])
  const [membros, setMembros] = useState<PlatformMembroListItem[]>([])
  const [form, setForm] = useState(formVazio)
  const [formOriginal, setFormOriginal] = useState(formVazio)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [erros, setErros] = useState<ErrosFormAcesso>({})
  const [emailEmUso, setEmailEmUso] = useState(false)
  const [saving, setSaving] = useState(false)
  const [loading, setLoading] = useState(true)
  const [busca, setBusca] = useState('')
  const [perfilUid, setPerfilUid] = useState<string | null>(null)
  const [editandoUid, setEditandoUid] = useState<string | null>(null)
  const [formAberto, setFormAberto] = useState(false)
  const [confirmandoDescarte, setConfirmandoDescarte] = useState(false)
  const [passoPos, setPassoPos] = useState<PassoPos | null>(null)
  const [copiado, setCopiado] = useState(false)
  const [mostrarSenha, setMostrarSenha] = useState(false)
  const [confirmacaoLista, setConfirmacaoLista] = useState<ConfirmacaoLista | null>(null)
  const senhaCopiavel = useRef<HTMLInputElement>(null)

  const podeGerir = useMemo(
    () => podeGerirMembros(membro, user?.email ?? null),
    [membro, user?.email],
  )

  const membrosFiltrados = useMemo(() => {
    const q = busca.trim().toLowerCase()
    const filtrados = q
      ? membros.filter((m) => {
          const hay = `${m.displayName} ${m.email} ${m.role} ${rotuloPapel(m.role)}`.toLowerCase()
          return hay.includes(q)
        })
      : membros
    return ordenarMembros(filtrados)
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
        setError(mensagemErroAcesso(err))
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

  const fecharFormulario = () => {
    setForm(formVazio())
    setFormOriginal(formVazio())
    setEditandoUid(null)
    setFormAberto(false)
    setConfirmandoDescarte(false)
    setPassoPos(null)
    setErros({})
    setEmailEmUso(false)
    setMostrarSenha(false)
    setCopiado(false)
    setError('')
  }

  const concluirPasso = async () => {
    const aviso = editandoUid ? 'Acesso atualizado.' : 'Conta criada.'
    setPassoPos(null)
    setCopiado(false)
    setForm(formVazio())
    setFormOriginal(formVazio())
    setEditandoUid(null)
    setFormAberto(false)
    setNotice(aviso)
    try {
      await reload()
    } catch (err) {
      setError(mensagemErroAcesso(err))
    }
  }

  const pedirFechar = () => {
    if (passoPos) {
      void concluirPasso()
      return
    }
    if (rascunhoAlterado(form, formOriginal)) {
      setConfirmandoDescarte(true)
      return
    }
    fecharFormulario()
  }

  const abrirNovaConta = () => {
    const vazio = formVazio()
    setForm(vazio)
    setFormOriginal(vazio)
    setEditandoUid(null)
    setErros({})
    setEmailEmUso(false)
    setError('')
    setConfirmandoDescarte(false)
    setPassoPos(null)
    setMostrarSenha(false)
    setFormAberto(true)
  }

  const abrirEdicao = (m: PlatformMembroListItem) => {
    const novoForm: FormAcesso = {
      email: m.email,
      displayName: m.displayName,
      role: m.role,
      modulos: m.modulos,
      gestaoContratoIds: m.gestaoContratoIds,
      ativo: m.ativo,
      password: '',
    }
    setForm(novoForm)
    setFormOriginal(novoForm)
    setEditandoUid(m.uid)
    setErros({})
    setEmailEmUso(false)
    setError('')
    setConfirmandoDescarte(false)
    setPassoPos(null)
    setMostrarSenha(false)
    setFormAberto(true)
  }

  const aoMudarEmail = (email: string) => {
    setEmailEmUso(false)
    setErros((prev) => ({ ...prev, email: undefined }))
    setForm({ ...form, email })
  }

  const aoSairEmail = async () => {
    if (!emailFormatoValido(form.email)) {
      setEmailEmUso(false)
      return
    }
    try {
      setEmailEmUso(await checarEmailPlataforma(form.email, editandoUid ?? undefined))
    } catch {
      setEmailEmUso(false)
    }
  }

  const salvar = async (event: React.FormEvent) => {
    event.preventDefault()
    setError('')
    setNotice('')
    let emUso = emailEmUso
    if (emailFormatoValido(form.email)) {
      try {
        emUso = await checarEmailPlataforma(form.email, editandoUid ?? undefined)
        setEmailEmUso(emUso)
      } catch (err) {
        setError(mensagemErroAcesso(err))
        return
      }
    }
    const encontrados = validarFormAcesso(form, {
      contratosDisponiveis: contratos.length,
      emailEmUso: emUso,
    })
    setErros(encontrados)
    if (!formularioValido(encontrados)) return

    setSaving(true)
    const payload = {
      email: form.email.trim().toLowerCase(),
      displayName: form.displayName.trim(),
      role: form.role,
      modulos: form.modulos,
      gestaoContratoIds: form.gestaoContratoIds,
      ativo: form.ativo,
      password: form.password.trim() || undefined,
    }
    try {
      if (editandoUid) {
        const result = await atualizarPlatformMembro({ ...payload, uid: editandoUid })
        if (result.senhaDefinida && result.conviteEnviado) {
          setPassoPos({ tipo: 'convite' })
          setCopiado(false)
        } else if (result.senhaDefinida) {
          fecharFormulario()
          setNotice('O e-mail não saiu. Tente Reenviar convite.')
          await reload()
        } else {
          fecharFormulario()
          setNotice('Acesso atualizado.')
          await reload()
        }
      } else {
        const result = await criarPlatformMembro(payload)
        if (result.conviteEnviado) {
          setPassoPos({ tipo: 'convite' })
        } else {
          setPassoPos({ tipo: 'senha', senha: result.senhaProvisoria, origem: 'criar' })
        }
        setCopiado(false)
      }
    } catch (err) {
      setError(mensagemErroAcesso(err))
    } finally {
      setSaving(false)
    }
  }

  const copiarSenha = async () => {
    if (passoPos?.tipo !== 'senha') return
    try {
      await navigator.clipboard.writeText(passoPos.senha)
      setCopiado(true)
      window.setTimeout(() => setCopiado(false), 2000)
    } catch {
      senhaCopiavel.current?.focus()
      senhaCopiavel.current?.select()
    }
  }

  const confirmarLista = async () => {
    if (!confirmacaoLista) return
    setSaving(true)
    setError('')
    try {
      if (confirmacaoLista.tipo === 'excluir') {
        await excluirPlatformMembro(confirmacaoLista.membro.uid)
        setNotice('Conta excluída.')
        fecharFormulario()
      } else {
        const enviado = await reenviarConvitePlatformMembro(confirmacaoLista.membro.uid)
        setNotice(enviado ? 'Convite reenviado.' : 'O e-mail não saiu. Tente de novo em instantes.')
      }
      setConfirmacaoLista(null)
      await reload()
    } catch (err) {
      setError(mensagemErroAcesso(err))
    } finally {
      setSaving(false)
    }
  }

  if (loadingMembro || loading) {
    return <ModuloLoadingSkeleton variant="admin" label="Carregando administração de acessos" rowCount={6} />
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

  const tituloModal = confirmandoDescarte
    ? 'Descartar alterações?'
    : passoPos?.tipo === 'convite'
      ? 'Convite enviado'
      : passoPos?.tipo === 'senha'
        ? (passoPos.origem === 'criar' ? 'Conta criada' : 'Senha redefinida')
        : (editandoUid ? 'Editar acesso' : 'Nova conta')

  const descricaoModal = confirmandoDescarte
    ? 'As informações preenchidas serão perdidas.'
    : passoPos?.tipo === 'convite'
      ? 'A pessoa recebe um e-mail para definir a senha e entrar em base-infra.web.app.'
      : passoPos?.tipo === 'senha'
        ? 'O e-mail não saiu. Copie a senha provisória.'
        : (editandoUid
          ? 'Configure os dados, módulos e contratos visíveis para este perfil.'
          : 'Preencha os dados e defina os acessos da nova conta.')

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
        title={tituloModal}
        description={descricaoModal}
        labelledBy="admin-editar-acesso-title"
        describedBy="admin-editar-acesso-desc"
        eyebrow="Acessos da plataforma"
        modalClassName="admin-acessos-editar-modal"
        initialFocus="content"
        onClose={pedirFechar}
      >
        {confirmandoDescarte ? (
          <div className="admin-acessos-descarte">
            <button type="button" className="admin-acessos-cancelar" onClick={() => setConfirmandoDescarte(false)}>
              Continuar editando
            </button>
            <button type="button" className="admin-acessos-descartar" onClick={fecharFormulario}>
              Descartar
            </button>
          </div>
        ) : passoPos?.tipo === 'convite' ? (
          <div className="admin-acessos-senha-final">
            <div className="admin-acessos-form-actions">
              <button type="button" className="admin-acessos-concluir" onClick={() => void concluirPasso()}>
                Concluir
              </button>
            </div>
          </div>
        ) : passoPos?.tipo === 'senha' ? (
          <div className="admin-acessos-senha-final">
            <label htmlFor="admin-senha-provisoria">
              Senha provisória
              <input
                id="admin-senha-provisoria"
                ref={senhaCopiavel}
                readOnly
                value={passoPos.senha}
              />
            </label>
            <div className="admin-acessos-form-actions">
              <button type="button" className="admin-acessos-cancelar" onClick={() => void copiarSenha()}>
                {copiado ? 'Copiado' : 'Copiar'}
              </button>
              <button type="button" className="admin-acessos-concluir" onClick={() => void concluirPasso()}>
                Concluir
              </button>
            </div>
          </div>
        ) : (
          <form className="admin-acessos-form" noValidate onSubmit={(e) => void salvar(e)}>
            <div className="admin-acessos-grid">
              <label>
                E-mail
                {editandoUid && (
                  <span className="admin-acessos-hint-inline">Trocar o e-mail atualiza esta mesma conta.</span>
                )}
                <input
                  id="admin-acesso-email"
                  type="email"
                  autoComplete="email"
                  value={form.email}
                  aria-invalid={Boolean(erros.email) || undefined}
                  onChange={(e) => aoMudarEmail(e.target.value)}
                  onBlur={() => void aoSairEmail()}
                />
                {(erros.email || emailEmUso) && (
                  <span className="admin-acessos-campo-erro" role="alert">
                    {erros.email || MSG_EMAIL_EM_USO}
                  </span>
                )}
              </label>
              <label>
                Nome
                <input
                  value={form.displayName}
                  aria-invalid={Boolean(erros.displayName) || undefined}
                  onChange={(e) => setForm({ ...form, displayName: e.target.value })}
                />
                {erros.displayName && <span className="admin-acessos-campo-erro" role="alert">{erros.displayName}</span>}
              </label>
              {form.role === 'super_admin' ? (
                <p className="admin-acessos-papel-fixo">
                  Perfil
                  <strong>Super administrador</strong>
                </p>
              ) : (
                <label>
                  Perfil
                  <select
                    value={form.role}
                    onChange={(e) => setForm({ ...form, role: e.target.value as PlatformRole })}
                  >
                    <option value="membro">Membro (acesso configurável)</option>
                    <option value="leitura">Somente leitura</option>
                    <option value="admin">Administrador (todos os módulos, exceto promoção super)</option>
                  </select>
                </label>
              )}
              <label className="admin-acessos-field-full">
                Senha provisória
                <span className="admin-acessos-hint-inline">
                  {editandoUid
                    ? 'Em branco, a senha atual permanece. Se preencher, a pessoa recebe e-mail para definir uma nova.'
                    : 'A pessoa recebe e-mail para definir a senha. Este campo é opcional e só vale se o e-mail falhar.'}
                </span>
                <span className="admin-acessos-senha-linha">
                  <input
                    type={mostrarSenha ? 'text' : 'password'}
                    autoComplete="new-password"
                    placeholder="Mínimo de 8 caracteres"
                    value={form.password}
                    aria-invalid={Boolean(erros.password) || undefined}
                    onChange={(e) => setForm({ ...form, password: e.target.value })}
                  />
                  <button type="button" className="admin-acessos-mostrar-senha" onClick={() => setMostrarSenha((v) => !v)}>
                    {mostrarSenha ? 'Ocultar' : 'Mostrar'}
                  </button>
                </span>
                {erros.password && <span className="admin-acessos-campo-erro" role="alert">{erros.password}</span>}
              </label>
            </div>

            {form.role === 'admin' && (
              <p className="admin-acessos-hint">Administrador enxerga todos os módulos e contratos.</p>
            )}

            {(form.role === 'membro' || form.role === 'leitura') && (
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
                  {erros.modulos && <p className="admin-acessos-campo-erro" role="alert">{erros.modulos}</p>}
                </fieldset>

                {form.modulos.includes('gestao_contratos') && (
                  <fieldset className="admin-acessos-fieldset">
                    <legend>Contratos na gestão</legend>
                    <p className="admin-acessos-hint">
                      Marque apenas os contratos que a pessoa pode abrir (ex.: Consultoria PAX).
                    </p>
                    {contratos.length === 0 ? (
                      <p className="admin-acessos-campo-erro" role="alert">
                        Não há contratos cadastrados. Cadastre um contrato ou desmarque Gestão de contratos.
                      </p>
                    ) : (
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
                    )}
                    {erros.contratos && contratos.length > 0 && (
                      <p className="admin-acessos-campo-erro" role="alert">{erros.contratos}</p>
                    )}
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

            <div className="admin-acessos-form-actions">
              <button type="button" className="admin-acessos-cancelar" onClick={pedirFechar}>
                Cancelar
              </button>
              {editandoUid && user?.uid !== editandoUid && form.role !== 'super_admin' ? (
                <button
                  type="button"
                  className="admin-acessos-descartar"
                  disabled={saving}
                  onClick={() => {
                    setError('')
                    setFormAberto(false)
                    setConfirmacaoLista({
                      tipo: 'excluir',
                      membro: {
                        uid: editandoUid,
                        email: form.email,
                        displayName: form.displayName,
                        role: form.role,
                        modulos: form.modulos,
                        gestaoContratoIds: form.gestaoContratoIds,
                        ativo: form.ativo,
                      },
                    })
                  }}
                >
                  Excluir conta
                </button>
              ) : null}
              <button type="submit" disabled={saving || emailEmUso}>
                {saving ? 'Salvando…' : editandoUid ? 'Salvar alterações' : 'Salvar acesso'}
              </button>
            </div>
          </form>
        )}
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
                  <strong>
                    {m.displayName}
                    {m.ativo === false && <span className="admin-acessos-inativa">Inativa</span>}
                  </strong>
                  <span>{m.email}</span>
                  <span>{rotuloPapel(m.role)}</span>
                  <span>
                    {m.role === 'membro' || m.role === 'leitura'
                      ? `${m.modulos.length} módulo(s) · ${m.gestaoContratoIds.length} contrato(s)`
                      : 'Acesso ampliado'}
                  </span>
                </button>
                <div className="admin-acessos-lista-acoes">
                  <button type="button" className="admin-acessos-edit" onClick={() => abrirEdicao(m)}>
                    Editar
                  </button>
                  <button
                    type="button"
                    className="admin-acessos-edit"
                    onClick={() => setConfirmacaoLista({ tipo: 'reenviar', membro: m })}
                    disabled={saving}
                  >
                    Reenviar convite
                  </button>
                  {user?.uid !== m.uid && m.role !== 'super_admin' ? (
                    <button
                      type="button"
                      className="admin-acessos-edit admin-acessos-excluir"
                      onClick={() => {
                        setError('')
                        setConfirmacaoLista({ tipo: 'excluir', membro: m })
                      }}
                      disabled={saving}
                    >
                      Excluir
                    </button>
                  ) : null}
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      <AdminMembroPerfilModal uid={perfilUid} onClose={() => setPerfilUid(null)} />

      <ModalGestao
        open={Boolean(confirmacaoLista)}
        title={confirmacaoLista?.tipo === 'excluir' ? 'Excluir conta?' : 'Reenviar convite?'}
        description={
          confirmacaoLista?.tipo === 'excluir'
            ? 'A conta some do Auth e desta lista. O mesmo e-mail pode ser convidado de novo.'
            : 'A pessoa recebe outro e-mail para definir a senha e entrar em base-infra.web.app.'
        }
        labelledBy="admin-confirmacao-lista-title"
        describedBy="admin-confirmacao-lista-desc"
        eyebrow="Acessos da plataforma"
        onClose={() => !saving && setConfirmacaoLista(null)}
      >
        {confirmacaoLista ? (
          <div className="admin-acessos-descarte">
            <p className="admin-acessos-confirmacao-alvo">
              <strong>{confirmacaoLista.membro.displayName}</strong>
              <span>{confirmacaoLista.membro.email}</span>
            </p>
            {error ? <p className="admin-acessos-campo-erro" role="alert">{error}</p> : null}
            <button
              type="button"
              className="admin-acessos-cancelar"
              onClick={() => setConfirmacaoLista(null)}
              disabled={saving}
            >
              Cancelar
            </button>
            <button
              type="button"
              className={confirmacaoLista.tipo === 'excluir' ? 'admin-acessos-descartar' : 'admin-acessos-concluir'}
              onClick={() => void confirmarLista()}
              disabled={saving}
            >
              {saving
                ? (confirmacaoLista.tipo === 'excluir' ? 'Excluindo…' : 'Enviando…')
                : (confirmacaoLista.tipo === 'excluir' ? 'Excluir conta' : 'Reenviar convite')}
            </button>
          </div>
        ) : null}
      </ModalGestao>
    </div>
  )
}
