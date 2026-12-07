import { useEffect, useState } from 'react'
import ModalGestao from '../gestao/ModalGestao'
import { ROTULO_PAPEL, type PlatformRole } from '../../config/platformAcesso'
import { detalhePlatformMembro, type PlatformMembroDetalhe } from '../../services/platformMembroClient'
import {
  detalhesAcessoLegivel,
  formatarDataHoraAuditoria,
  iniciaisAvatar,
  type HistoricoItem,
} from '../../utils/platformAuditoriaUi'
import './AdminMembroPerfilModal.css'

type Props = {
  uid: string | null
  onClose: () => void
}

function rotuloTipo(tipo: string): string {
  const map: Record<string, string> = {
    acesso_criado: 'Acesso',
    acesso_atualizado: 'Acesso',
    acesso_bootstrap: 'Sistema',
    senha_trocada: 'Senha',
    gestao_movimentacao: 'Gestão',
  }
  return map[tipo] ?? 'Atividade'
}

export default function AdminMembroPerfilModal({ uid, onClose }: Props) {
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [detalhe, setDetalhe] = useState<PlatformMembroDetalhe | null>(null)

  useEffect(() => {
    if (!uid) {
      setDetalhe(null)
      setError('')
      return
    }
    let cancelled = false
    void (async () => {
      setLoading(true)
      setError('')
      try {
        const data = await detalhePlatformMembro(uid)
        if (!cancelled) setDetalhe(data)
      } catch (err) {
        if (!cancelled) {
          setDetalhe(null)
          setError(err instanceof Error ? err.message : 'Não foi possível carregar o perfil.')
        }
      } finally {
        if (!cancelled) setLoading(false)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [uid])

  const nome =
    detalhe?.auth.displayName ??
    detalhe?.membro?.displayName ??
    'Usuário'
  const email = detalhe?.auth.email ?? detalhe?.membro?.email ?? ''
  const photoURL = detalhe?.auth.photoURL
  const historico = (detalhe?.historico ?? []) as HistoricoItem[]

  return (
    <ModalGestao
      open={Boolean(uid)}
      title={loading ? 'Carregando perfil…' : nome}
      description="Foto, dados da conta e histórico de atividades para auditoria."
      labelledBy="admin-membro-perfil-title"
      describedBy="admin-membro-perfil-desc"
      eyebrow="Acessos da plataforma"
      modalClassName="admin-membro-perfil-modal"
      initialFocus="close"
      onClose={onClose}
    >
      {error && (
        <p className="admin-membro-perfil-error" role="alert">
          {error}
        </p>
      )}

      {loading && !detalhe && !error && (
        <p className="admin-membro-perfil-loading">Buscando dados e histórico…</p>
      )}

      {detalhe && (
        <div className="admin-membro-perfil">
          <div className="admin-membro-perfil-header">
            {photoURL ? (
              <img
                className="admin-membro-perfil-avatar"
                src={photoURL}
                alt=""
                width={72}
                height={72}
              />
            ) : (
              <div className="admin-membro-perfil-avatar admin-membro-perfil-avatar--iniciais" aria-hidden>
                {iniciaisAvatar(nome)}
              </div>
            )}
            <div>
              <p className="admin-membro-perfil-nome">{nome}</p>
              <p className="admin-membro-perfil-email">{email}</p>
              <p className="admin-membro-perfil-meta">
                Perfil: <strong>{detalhe.membro?.role ? ROTULO_PAPEL[detalhe.membro.role as PlatformRole] ?? detalhe.membro.role : '—'}</strong>
                {detalhe.membro?.ativo === false ? ' · Conta desativada' : ''}
              </p>
              {detalhe.auth.lastSignInTime && (
                <p className="admin-membro-perfil-meta">
                  Último acesso: {formatarDataHoraAuditoria(detalhe.auth.lastSignInTime)}
                </p>
              )}
            </div>
          </div>

          <section className="admin-membro-perfil-historico" aria-labelledby="admin-membro-historico-heading">
            <h3 id="admin-membro-historico-heading">Histórico de alterações</h3>
            {historico.length === 0 ? (
              <p className="admin-membro-perfil-vazio">
                Nenhum registro ainda. Alterações de acesso e movimentações na gestão aparecem aqui.
              </p>
            ) : (
              <ol className="admin-membro-perfil-timeline">
                {historico.map((item) => {
                  const legivel = detalhesAcessoLegivel(item.detalhes)
                  const por =
                    item.actorNome || item.actorEmail
                      ? ` por ${item.actorNome || item.actorEmail}`
                      : ''
                  return (
                    <li key={item.id}>
                      <div className="admin-membro-perfil-timeline-head">
                        <span className="admin-membro-perfil-badge">{rotuloTipo(item.tipo)}</span>
                        <time dateTime={item.criadoEm ?? undefined}>
                          {formatarDataHoraAuditoria(item.criadoEm)}
                        </time>
                      </div>
                      <p className="admin-membro-perfil-timeline-resumo">
                        {item.resumo}
                        {por}
                      </p>
                      {legivel && <p className="admin-membro-perfil-timeline-detalhe">{legivel}</p>}
                    </li>
                  )
                })}
              </ol>
            )}
          </section>
        </div>
      )}
    </ModalGestao>
  )
}