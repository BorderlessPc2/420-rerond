import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link, useOutletContext, useParams } from 'react-router-dom'
import {
  atualizarPlanejamento,
  listMovimentosContrato,
  type Movimento,
  type Protocolo,
} from '../services/gestaoContratos'
import {
  carregarFilaSemana,
  diasDaSemana,
  fimSemana,
  inicioSemana,
  mesclarFilaSemana,
  moverNaFila,
  protocolosPorDia,
  resumoSemana,
  salvarFilaSemana,
} from '../services/gestaoCronograma'
import {
  confirmarMarco,
  criarMarcoManual,
  listarMarcosContrato,
  ROTULO_MARCO,
  sugerirMarcosPendentes,
  type CronogramaMarco,
  type MarcoTipo,
} from '../services/gestaoCronogramaMarcos'
import { mesclarDashboardConfig, rotuloEtapaDashboard } from '../services/gestaoDashboardConfig'
import { classeBadgeStatus, rotuloStatusProtocolo } from '../services/gestaoStatusCatalogo'
import { deveCobrarConcessionaria } from '../services/gestaoAlertaConcessionaria'
import type { Etapa } from '../services/gestaoFluxoGrafo'
import GestaoLoadingSkeleton from '../components/gestao/GestaoLoadingSkeleton'
import type { GestaoContext } from './GestaoContratoDetalhe'
import { formatarDataGestao } from './gestaoUi'
import { classificarPrazo } from '../utils/gestaoPrioridades'
import { gestaoSaveFeedback, type GestaoSaveState } from '../utils/gestaoSaveFeedback'

export default function GestaoCronograma() {
  const { contratoId = '' } = useParams()
  const { contrato, protocolos, pontos, loading, refresh } = useOutletContext<GestaoContext>()
  const hoje = useMemo(() => new Date().toISOString().slice(0, 10), [])
  const [semanaInicio, setSemanaInicio] = useState(() => inicioSemana(hoje))
  const [filaIds, setFilaIds] = useState<string[]>([])
  const [filaCarregando, setFilaCarregando] = useState(true)
  const [salvandoFila, setSalvandoFila] = useState(false)
  const [marcos, setMarcos] = useState<CronogramaMarco[]>([])
  const [movimentosPorProtocolo, setMovimentosPorProtocolo] = useState<Record<string, (Movimento & { id: string })[]>>({})
  const [error, setError] = useState('')
  const [previstoDraft, setPrevistoDraft] = useState<Record<string, string>>({})
  const [savingPrevisto, setSavingPrevisto] = useState('')
  const [saveStates, setSaveStates] = useState<Record<string, GestaoSaveState | undefined>>({})
  const [confirmandoMarco, setConfirmandoMarco] = useState('')

  const dashboardConfig = useMemo(
    () => mesclarDashboardConfig(contrato?.dashboardConfig, contrato?.statusPersonalizados),
    [contrato?.dashboardConfig, contrato?.statusPersonalizados],
  )
  const rotuloEtapa = (valor: string) => rotuloEtapaDashboard(valor, dashboardConfig)
  const rotuloStatus = (status: string) => rotuloStatusProtocolo(status, contrato?.statusPersonalizados)
  const badgeStatus = (status: string) => classeBadgeStatus(status, contrato?.statusPersonalizados)

  const protocoloMap = useMemo(() => new Map(protocolos.map((p) => [p.id, p])), [protocolos])
  const filaProtocolos = useMemo(
    () => filaIds.map((id) => protocoloMap.get(id)).filter((p): p is Protocolo => Boolean(p)),
    [filaIds, protocoloMap],
  )

  const carregarDadosAux = useCallback(async () => {
    try {
      const [marcosLista, movimentos] = await Promise.all([
        listarMarcosContrato(contratoId),
        listMovimentosContrato(contratoId),
      ])
      setMarcos(marcosLista)
      const porProto: Record<string, typeof movimentos> = {}
      movimentos.forEach((m) => {
        if (!porProto[m.protocoloId]) porProto[m.protocoloId] = []
        porProto[m.protocoloId].push(m)
      })
      setMovimentosPorProtocolo(porProto)
      setError('')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao carregar marcos.')
    }
  }, [contratoId])

  useEffect(() => {
    if (!contratoId || loading) return
    let ativo = true
    setFilaCarregando(true)
    void (async () => {
      try {
        const docSemana = await carregarFilaSemana(contratoId, semanaInicio)
        const merged = mesclarFilaSemana(protocolos, docSemana?.protocoloIds, hoje)
        if (ativo) setFilaIds(merged)
      } catch (err) {
        if (ativo) setError(err instanceof Error ? err.message : 'Erro ao carregar fila da semana.')
      } finally {
        if (ativo) setFilaCarregando(false)
      }
    })()
    return () => {
      ativo = false
    }
  }, [contratoId, semanaInicio, protocolos, loading, hoje])

  useEffect(() => {
    if (loading || !contratoId) return
    void carregarDadosAux()
  }, [carregarDadosAux, contratoId, loading])

  const porDia = useMemo(
    () => protocolosPorDia(protocolos, filaIds, semanaInicio),
    [protocolos, filaIds, semanaInicio],
  )
  const resumo = useMemo(
    () => resumoSemana(protocolos, semanaInicio, filaIds),
    [protocolos, semanaInicio, filaIds],
  )
  const dias = useMemo(() => diasDaSemana(semanaInicio), [semanaInicio])
  const semanaFim = fimSemana(semanaInicio)

  const persistirFila = async (nova: string[]) => {
    setSalvandoFila(true)
    try {
      await salvarFilaSemana(contratoId, semanaInicio, nova)
      setFilaIds(nova)
      setError('')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao salvar ordem da fila.')
    } finally {
      setSalvandoFila(false)
    }
  }

  const mover = (id: string, dir: 'up' | 'down') => {
    const next = moverNaFila(filaIds, id, dir)
    if (next === filaIds) return
    void persistirFila(next)
  }

  const shiftSemana = (delta: number) => {
    const d = new Date(`${semanaInicio}T12:00:00`)
    d.setDate(d.getDate() + delta * 7)
    setSemanaInicio(inicioSemana(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`))
  }

  const savePrevisto = async (protocolo: Protocolo) => {
    const previsto = previstoDraft[protocolo.id] ?? protocolo.previsao ?? ''
    setSavingPrevisto(protocolo.id)
    setSaveStates((s) => ({ ...s, [protocolo.id]: undefined }))
    try {
      await atualizarPlanejamento(contratoId, protocolo.id, previsto, protocolo.realizadoEm ?? '')
      await refresh()
      setSaveStates((s) => ({ ...s, [protocolo.id]: 'success' }))
      setError('')
    } catch {
      setSaveStates((s) => ({ ...s, [protocolo.id]: 'error' }))
    } finally {
      setSavingPrevisto('')
    }
  }

  const marcosDoProtocolo = (protocoloId: string) => marcos.filter((m) => m.protocoloId === protocoloId)

  const confirmarSugestao = async (protocoloId: string, tipo: MarcoTipo, data: string, etapaRef?: Etapa) => {
    setConfirmandoMarco(`${protocoloId}-${tipo}`)
    try {
      await confirmarMarco(contratoId, protocoloId, {
        tipo,
        data,
        etapaRef,
        semanaInicio,
      })
      await carregarDadosAux()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao confirmar marco.')
    } finally {
      setConfirmandoMarco('')
    }
  }

  if (loading || filaCarregando) {
    return <GestaoLoadingSkeleton variant="cronograma" label="Carregando cronograma" />
  }

  return (
    <section className="gestao-cronograma">
      <div className="gestao-section-head">
        <div>
          <h2>Cronograma</h2>
          <p>
            Prioridade da semana e entregas por protocolo. Previsto e realizado detalhado também ficam em{' '}
            <Link to={`/gestao-contratos/${contratoId}/planejamento`}>Planejamento</Link>.
          </p>
        </div>
        <div className="gestao-cronograma-nav" role="group" aria-label="Navegar semanas">
          <button type="button" className="gestao-button-secondary" onClick={() => shiftSemana(-1)}>
            ← Semana anterior
          </button>
          <button
            type="button"
            className="gestao-button-secondary"
            onClick={() => setSemanaInicio(inicioSemana(hoje))}
            disabled={semanaInicio === inicioSemana(hoje)}
          >
            Esta semana
          </button>
          <button type="button" className="gestao-button-secondary" onClick={() => shiftSemana(1)}>
            Próxima semana →
          </button>
        </div>
      </div>

      <p className="gestao-cronograma-resumo">
        <strong>
          Semana de {formatarDataGestao(semanaInicio)} a {formatarDataGestao(semanaFim)}
        </strong>
        {' · '}
        {resumo.naFila} na fila · {resumo.entregasSemana} com previsto nesta semana · {resumo.atrasados} em atraso
        {salvandoFila && ' · Salvando ordem…'}
      </p>

      {error && (
        <p className="gestao-error" role="alert">
          {error}
        </p>
      )}

      <section className="gestao-cronograma-strip" aria-label="Entregas previstas por dia">
        <div className="gestao-cronograma-dias">
          {dias
            .filter((d) => d.diaUtil)
            .map((dia) => (
              <div key={dia.iso} className="gestao-cronograma-dia">
                <span className="gestao-eyebrow">{dia.rotulo}</span>
                <ul>
                  {(porDia[dia.iso] ?? []).length ? (
                    (porDia[dia.iso] ?? []).map((p) => (
                      <li key={p.id}>
                        <Link to={`/gestao-contratos/${contratoId}/protocolos/${p.id}`}>{p.titulo}</Link>
                      </li>
                    ))
                  ) : (
                    <li className="gestao-cronograma-vazio">—</li>
                  )}
                </ul>
              </div>
            ))}
        </div>
        {dias.some((d) => !d.diaUtil && (porDia[d.iso]?.length ?? 0) > 0) && (
          <div className="gestao-cronograma-fds">
            <span className="gestao-eyebrow">Fim de semana</span>
            {dias
              .filter((d) => !d.diaUtil)
              .flatMap((d) => porDia[d.iso] ?? [])
              .map((p) => (
                <Link key={p.id} to={`/gestao-contratos/${contratoId}/protocolos/${p.id}`}>
                  {p.titulo} ({formatarDataGestao(p.previsao)})
                </Link>
              ))}
          </div>
        )}
      </section>

      <h3>
        Fila da semana <span className="gestao-count">{filaProtocolos.length}</span>
      </h3>

      {!filaProtocolos.length ? (
        <p>Não há protocolos ativos neste contrato.</p>
      ) : (
        <ul className="gestao-cronograma-fila">
          {filaProtocolos.map((p, index) => {
            const movs = movimentosPorProtocolo[p.id] ?? []
            const cobrar = deveCobrarConcessionaria(p, movs)
            const prazo = classificarPrazo(p.previsao, hoje)
            const sugestoes = sugerirMarcosPendentes(p, marcosDoProtocolo(p.id), movs, hoje)
            const confirmados = marcosDoProtocolo(p.id).filter((m) => m.origem !== 'sugerido')
            const pontosProtocolo = pontos.filter((pt) => pt.protocoloId === p.id)
            const pontosCount = pontosProtocolo.length
            const previstoVal = previstoDraft[p.id] ?? p.previsao ?? ''
            return (
              <li key={p.id}>
                <div className="gestao-cronograma-ordem">
                  <span aria-hidden="true">{index + 1}</span>
                  <div className="gestao-cronograma-ordem-btns">
                    <button
                      type="button"
                      className="gestao-button-secondary"
                      aria-label={`Subir ${p.titulo} na fila`}
                      disabled={index === 0 || salvandoFila}
                      onClick={() => mover(p.id, 'up')}
                    >
                      ↑
                    </button>
                    <button
                      type="button"
                      className="gestao-button-secondary"
                      aria-label={`Descer ${p.titulo} na fila`}
                      disabled={index === filaProtocolos.length - 1 || salvandoFila}
                      onClick={() => mover(p.id, 'down')}
                    >
                      ↓
                    </button>
                  </div>
                </div>
                <div className="gestao-cronograma-main">
                  <Link to={`/gestao-contratos/${contratoId}/protocolos/${p.id}`}>
                    <strong>{p.titulo}</strong>
                  </Link>
                  <small>
                    {p.rodovia} · {p.concessionaria}
                  </small>
                  <small>
                    {rotuloEtapa(p.etapa)} · <span className={badgeStatus(p.status)}>{rotuloStatus(p.status)}</span>
                  </small>
                  {cobrar && (
                    <p className="gestao-cronograma-alerta" role="status">
                      Cobrar concessionária
                    </p>
                  )}
                  {prazo.prioridade === 'atrasado' && (
                    <p className="gestao-cronograma-alerta" role="status">
                      {prazo.rotulo}
                    </p>
                  )}
                </div>
                <form
                  className="gestao-cronograma-previsto"
                  onSubmit={(e) => {
                    e.preventDefault()
                    void savePrevisto(p)
                  }}
                >
                  <label>
                    Previsto
                    <input
                      type="date"
                      value={previstoVal}
                      onChange={(e) => setPrevistoDraft((d) => ({ ...d, [p.id]: e.target.value }))}
                    />
                  </label>
                  <button type="submit" className="gestao-button-secondary" disabled={savingPrevisto === p.id}>
                    {savingPrevisto === p.id ? 'Salvando…' : 'Salvar'}
                  </button>
                  {saveStates[p.id] && (
                    <p className={`gestao-save-feedback gestao-save-feedback-${saveStates[p.id]}`}>
                      {gestaoSaveFeedback(saveStates[p.id]!, 'protocolo').label}
                    </p>
                  )}
                </form>
                <div className="gestao-cronograma-marcos">
                  <span className="gestao-eyebrow">Marcos</span>
                  {confirmados.map((m) => (
                    <p key={m.id} className="gestao-cronograma-marco-ok">
                      {m.titulo ?? ROTULO_MARCO[m.tipo]} · {formatarDataGestao(m.data)}
                    </p>
                  ))}
                  {sugestoes.map((s) => (
                    <div key={s.tipo} className="gestao-cronograma-marco-sugerido">
                      <span>
                        {s.titulo} · {formatarDataGestao(s.data)} (sugerido)
                      </span>
                      <button
                        type="button"
                        className="gestao-button-secondary"
                        disabled={confirmandoMarco === `${p.id}-${s.tipo}`}
                        onClick={() => void confirmarSugestao(p.id, s.tipo, s.data, s.etapaRef)}
                      >
                        Confirmar
                      </button>
                    </div>
                  ))}
                  <MarcoRapido
                    onAdd={(tipo, data, titulo) =>
                      void criarMarcoManual(contratoId, p.id, tipo, data, titulo, semanaInicio).then(() => carregarDadosAux())
                    }
                  />
                </div>
                <div className="gestao-cronograma-pontos" title={pontosProtocolo.map((pt) => pt.codigo).join(', ')}>
                  {pontosCount} {pontosCount === 1 ? 'ponto' : 'pontos'}
                </div>
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}

function MarcoRapido({ onAdd }: { onAdd: (tipo: MarcoTipo, data: string, titulo: string) => void }) {
  const [aberto, setAberto] = useState(false)
  const [tipo, setTipo] = useState<MarcoTipo>('outro')
  const [data, setData] = useState(() => new Date().toISOString().slice(0, 10))
  const [titulo, setTitulo] = useState('')
  if (!aberto) {
    return (
      <button type="button" className="gestao-button-link" onClick={() => setAberto(true)}>
        + Marco
      </button>
    )
  }
  return (
    <form
      className="gestao-cronograma-marco-form"
      onSubmit={(e) => {
        e.preventDefault()
        onAdd(tipo, data, tipo === 'outro' ? titulo : ROTULO_MARCO[tipo])
        setAberto(false)
        setTitulo('')
      }}
    >
      <label>
        Tipo
        <select value={tipo} onChange={(e) => setTipo(e.target.value as MarcoTipo)}>
          {(Object.keys(ROTULO_MARCO) as MarcoTipo[]).map((t) => (
            <option key={t} value={t}>
              {ROTULO_MARCO[t]}
            </option>
          ))}
        </select>
      </label>
      <label>
        Data
        <input type="date" required value={data} onChange={(e) => setData(e.target.value)} />
      </label>
      {tipo === 'outro' && (
        <label>
          Título
          <input required value={titulo} onChange={(e) => setTitulo(e.target.value)} />
        </label>
      )}
      <div className="gestao-cronograma-marco-form-actions">
        <button type="submit" className="gestao-button-secondary">
          Adicionar
        </button>
        <button type="button" className="gestao-button-link" onClick={() => setAberto(false)}>
          Cancelar
        </button>
      </div>
    </form>
  )
}