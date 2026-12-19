import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useOutletContext, useParams, useSearchParams } from 'react-router-dom'
import { collection, doc, onSnapshot, query, where } from 'firebase/firestore'
import { db } from '../lib/firebase'
import {
  atualizarPlanejamento,
  listMovimentosContrato,
  type Movimento,
  type Protocolo,
} from '../services/gestaoContratos'
import {
  agendaSemanaPorDia,
  carregarFilaSemana,
  diasDaSemana,
  fimSemana,
  importanciaDoEvento,
  inicioSemana,
  inicioSemanaAnterior,
  mesclarFilaSemana,
  moverNaFila,
  ordenacaoSugeridaFila,
  protocoloCombinaImportancia,
  resumoSemana,
  salvarFilaSemana,
} from '../services/gestaoCronograma'
import {
  atualizarMarcoCronograma,
  confirmarMarco,
  criarMarcoManual,
  excluirMarcoCronograma,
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
import InputDataGestao from '../components/gestao/InputDataGestao'
import type { GestaoContext } from './GestaoContratoDetalhe'
import { formatarDataGestao } from './gestaoUi'
import { classificarImportanciaPorData, classificarPrazo, dataLocalIso, ROTULO_IMPORTANCIA, type ImportanciaGestao } from '../utils/gestaoPrioridades'
import { gestaoSaveFeedback, type GestaoSaveState } from '../utils/gestaoSaveFeedback'
import { baixarPdfCronogramaSemana } from '../services/relatorio/gerarPdfCronograma'

const SEMANA_PARAM = 'semana'

export default function GestaoCronograma() {
  const { contratoId = '' } = useParams()
  const [searchParams, setSearchParams] = useSearchParams()
  const { contrato, protocolos, pontos, loading, refresh } = useOutletContext<GestaoContext>()
  const hoje = useMemo(() => dataLocalIso(), [])

  const semanaFromUrl = searchParams.get(SEMANA_PARAM)
  const [semanaInicio, setSemanaInicioState] = useState(() => {
    if (semanaFromUrl && /^\d{4}-\d{2}-\d{2}$/.test(semanaFromUrl)) return inicioSemana(semanaFromUrl)
    return inicioSemana(hoje)
  })
  const setSemanaInicio = useCallback(
    (iso: string) => {
      const normal = inicioSemana(iso)
      setSemanaInicioState(normal)
      const next = new URLSearchParams(searchParams)
      next.set(SEMANA_PARAM, normal)
      setSearchParams(next, { replace: true })
    },
    [searchParams, setSearchParams],
  )

  useEffect(() => {
    if (!semanaFromUrl || !/^\d{4}-\d{2}-\d{2}$/.test(semanaFromUrl)) return
    const normal = inicioSemana(semanaFromUrl)
    setSemanaInicioState((atual) => (atual === normal ? atual : normal))
  }, [semanaFromUrl])

  const [filaSalva, setFilaSalva] = useState<string[] | undefined>(undefined)
  const [filaCarregando, setFilaCarregando] = useState(true)
  const [salvandoFila, setSalvandoFila] = useState(false)
  const [mostrarConcluidos, setMostrarConcluidos] = useState(false)
  const [buscaCronograma, setBuscaCronograma] = useState('')
  const [marcos, setMarcos] = useState<CronogramaMarco[]>([])
  const [movimentosPorProtocolo, setMovimentosPorProtocolo] = useState<Record<string, (Movimento & { id: string })[]>>({})
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [previstoDraft, setPrevistoDraft] = useState<Record<string, string>>({})
  const [savingPrevisto, setSavingPrevisto] = useState('')
  const [saveStates, setSaveStates] = useState<Record<string, GestaoSaveState | undefined>>({})
  const [confirmandoMarco, setConfirmandoMarco] = useState('')
  const [datasSugestao, setDatasSugestao] = useState<Record<string, string>>({})
  const [exportandoPdf, setExportandoPdf] = useState(false)
  const [diaEscolhido, setDiaEscolhido] = useState<string | null>(null)
  const [filtroTipo, setFiltroTipo] = useState<'todos' | 'previsao' | 'marco'>('todos')
  const [filtroImp, setFiltroImp] = useState<'todas' | ImportanciaGestao>('todas')
  const [salvandoEvento, setSalvandoEvento] = useState(false)

  const dashboardConfig = useMemo(
    () => mesclarDashboardConfig(contrato?.dashboardConfig, contrato?.statusPersonalizados),
    [contrato?.dashboardConfig, contrato?.statusPersonalizados],
  )
  const rotuloEtapa = (valor: string) => rotuloEtapaDashboard(valor, dashboardConfig)
  const rotuloStatus = (status: string) => rotuloStatusProtocolo(status, contrato?.statusPersonalizados)
  const badgeStatus = (status: string) => classeBadgeStatus(status, contrato?.statusPersonalizados)

  const filaIds = useMemo(
    () =>
      mesclarFilaSemana(protocolos, filaSalva, hoje, {
        incluirConcluidosNaSemana: mostrarConcluidos,
        semanaInicio,
      }),
    [protocolos, filaSalva, hoje, mostrarConcluidos, semanaInicio],
  )

  const protocoloMap = useMemo(() => new Map(protocolos.map((p) => [p.id, p])), [protocolos])
  const filaProtocolos = useMemo(
    () => filaIds.map((id) => protocoloMap.get(id)).filter((p): p is Protocolo => Boolean(p)),
    [filaIds, protocoloMap],
  )
  const termoCronograma = buscaCronograma.trim().toLocaleLowerCase('pt-BR')
  const filaVisivel = useMemo(
    () =>
      filaProtocolos.filter((item) => {
        const marcosDoItem = marcos.filter((marco) => marco.protocoloId === item.id)
        const texto = [item.titulo, ...marcosDoItem.map((marco) => marco.titulo ?? marco.tipo)].join(' ').toLocaleLowerCase('pt-BR')
        if (termoCronograma && !texto.includes(termoCronograma)) return false
        return protocoloCombinaImportancia(item, marcosDoItem, filtroImp, hoje)
      }),
    [filaProtocolos, termoCronograma, filtroImp, hoje, marcos],
  )

  useEffect(() => {
    if (!contratoId || loading) return
    setFilaCarregando(true)
    const ref = doc(db, 'gestaoContratos', contratoId, 'cronogramaSemanas', semanaInicio)
    const unsub = onSnapshot(
      ref,
      (snap) => {
        setFilaSalva(snap.exists() ? ((snap.data().protocoloIds as string[]) ?? []) : undefined)
        setFilaCarregando(false)
        setError('')
      },
      (err) => {
        setError(err.message || 'Erro ao acompanhar fila da semana.')
        setFilaCarregando(false)
      },
    )
    return () => unsub()
  }, [contratoId, semanaInicio, loading])

  useEffect(() => {
    if (!contratoId || loading) return
    const q = query(collection(db, 'gestaoCronogramaMarcos'), where('contratoId', '==', contratoId))
    const unsub = onSnapshot(
      q,
      (snap) => {
        setMarcos(snap.docs.map((item) => ({ id: item.id, ...item.data() }) as CronogramaMarco))
      },
      (err) => setError(err.message || 'Erro ao acompanhar marcos.'),
    )
    return () => unsub()
  }, [contratoId, loading])

  const carregarMovimentos = useCallback(async () => {
    try {
      const movimentos = await listMovimentosContrato(contratoId)
      const porProto: Record<string, (Movimento & { id: string })[]> = {}
      movimentos.forEach((m) => {
        if (!porProto[m.protocoloId]) porProto[m.protocoloId] = []
        porProto[m.protocoloId].push(m)
      })
      setMovimentosPorProtocolo(porProto)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao carregar movimentações.')
    }
  }, [contratoId])

  useEffect(() => {
    if (loading || !contratoId) return
    void carregarMovimentos()
  }, [carregarMovimentos, contratoId, loading, protocolos.length])

  const agenda = useMemo(
    () => agendaSemanaPorDia(protocolos, filaIds, semanaInicio, marcos),
    [protocolos, filaIds, semanaInicio, marcos],
  )
  const eventoCombina = (titulo: string) => !termoCronograma || titulo.toLocaleLowerCase('pt-BR').includes(termoCronograma)
  const eventosDoDia = (iso: string) =>
    (agenda[iso] ?? []).filter((ev) => {
      if (filtroTipo !== 'todos' && ev.tipo !== filtroTipo) return false
      if (filtroImp !== 'todas' && importanciaDoEvento(ev, iso, hoje) !== filtroImp) return false
      return eventoCombina(ev.tipo === 'previsao' ? ev.protocolo.titulo : `${ev.protocoloTitulo} ${ev.titulo}`)
    })
  const resumo = useMemo(() => resumoSemana(protocolos, semanaInicio, filaIds, hoje), [protocolos, semanaInicio, filaIds, hoje])
  const dias = useMemo(() => diasDaSemana(semanaInicio), [semanaInicio])
  const semanaFim = fimSemana(semanaInicio)
  const diasUteis = dias.filter((dia) => dia.diaUtil)
  const diasFds = dias.filter((dia) => !dia.diaUtil)
  const diaAtivo = dias.some((dia) => dia.iso === diaEscolhido)
    ? diaEscolhido!
    : (dias.find((dia) => dia.iso === hoje)?.iso ?? diasUteis[0]?.iso ?? dias[0]?.iso ?? '')
  const eventosDoDiaAtivo = eventosDoDia(diaAtivo)
  const rotuloDiaAtivo = dias.find((dia) => dia.iso === diaAtivo)
  const temFiltroCronograma = filtroTipo !== 'todos' || filtroImp !== 'todas' || Boolean(termoCronograma)

  const persistirFila = async (nova: string[]) => {
    const anterior = filaSalva
    setFilaSalva(nova)
    setSalvandoFila(true)
    try {
      await salvarFilaSemana(contratoId, semanaInicio, nova, protocolos)
      setError('')
      setNotice('Ordem da fila salva.')
    } catch (err) {
      setFilaSalva(anterior)
      setError(err instanceof Error ? err.message : 'Erro ao salvar ordem da fila.')
    } finally {
      setSalvandoFila(false)
    }
  }

  const mover = (id: string, dir: 'up' | 'down') => {
    const next = moverNaFila(filaIds, id, dir)
    if (next.join() === filaIds.join()) return
    void persistirFila(next)
  }

  const shiftSemana = (delta: number) => {
    const d = new Date(`${semanaInicio}T12:00:00`)
    d.setDate(d.getDate() + delta * 7)
    setSemanaInicio(isoDateFrom(d))
  }

  const copiarFilaSemanaAnterior = async () => {
    const anterior = inicioSemanaAnterior(semanaInicio)
    try {
      const docAnterior = await carregarFilaSemana(contratoId, anterior)
      if (!docAnterior?.protocoloIds?.length) {
        setNotice(`Não há fila salva na semana de ${formatarDataGestao(anterior)}.`)
        return
      }
      const merged = mesclarFilaSemana(protocolos, docAnterior.protocoloIds, hoje, {
        incluirConcluidosNaSemana: mostrarConcluidos,
        semanaInicio,
      })
      await persistirFila(merged)
      setNotice(`Fila copiada da semana de ${formatarDataGestao(anterior)}.`)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao copiar fila.')
    }
  }

  const ordenarPorPrazo = () => {
    void persistirFila(ordenacaoSugeridaFila(protocolos, hoje))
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

  const chaveSugestao = (protocoloId: string, tipo: MarcoTipo) => `${protocoloId}:${tipo}`

  const confirmarSugestao = async (protocoloId: string, tipo: MarcoTipo, dataPadrao: string, etapaRef?: Etapa) => {
    const data = datasSugestao[chaveSugestao(protocoloId, tipo)] ?? dataPadrao
    setConfirmandoMarco(chaveSugestao(protocoloId, tipo))
    try {
      await confirmarMarco(contratoId, protocoloId, { tipo, data, etapaRef, semanaInicio })
      setError('')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao confirmar marco.')
    } finally {
      setConfirmandoMarco('')
    }
  }

  const cadastrarEventoSemana = async (protocoloId: string, tipo: MarcoTipo, data: string, titulo: string) => {
    setSalvandoEvento(true)
    try {
      await criarMarcoManual(contratoId, protocoloId, tipo, data, titulo, semanaInicio)
      setDiaEscolhido(data)
      setNotice('Evento adicionado à semana.')
      setError('')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao cadastrar evento.')
    } finally {
      setSalvandoEvento(false)
    }
  }

  const exportarPdf = async () => {
    setExportandoPdf(true)
    setError('')
    try {
      await baixarPdfCronogramaSemana({
        contrato: contrato?.nome ?? 'Contrato',
        inicio: semanaInicio,
        fim: semanaFim,
        naFila: resumo.naFila,
        entregasSemana: resumo.entregasSemana,
        atrasados: resumo.atrasados,
        dias: dias.filter((dia) => dia.diaUtil || eventosDoDia(dia.iso).length).map((dia) => ({
          rotulo: dia.rotulo,
          itens: eventosDoDia(dia.iso).map((ev) =>
            ev.tipo === 'previsao'
              ? { titulo: ev.protocolo.titulo, detalhe: 'Previsto' }
              : { titulo: ev.protocoloTitulo, detalhe: ev.titulo },
          ),
        })),
        fila: filaVisivel.map((item) => ({
          ordem: filaProtocolos.findIndex((protocolo) => protocolo.id === item.id) + 1,
          titulo: item.titulo,
          previsto: item.previsao ? formatarDataGestao(item.previsao) : 'sem data',
          etapa: rotuloEtapa(item.etapa),
          status: rotuloStatus(item.status),
        })),
      })
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível gerar o PDF.')
    } finally {
      setExportandoPdf(false)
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
            Cadastre os eventos da semana, filtre por tipo ou importância e acompanhe o recorte do dia. Prazos detalhados também ficam em{' '}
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
            onClick={() => setSemanaInicio(hoje)}
            disabled={semanaInicio === inicioSemana(hoje)}
          >
            Esta semana
          </button>
          <button type="button" className="gestao-button-secondary" onClick={() => shiftSemana(1)}>
            Próxima semana →
          </button>
          <button type="button" className="gestao-button-secondary" disabled={exportandoPdf} onClick={() => void exportarPdf()}>
            {exportandoPdf ? 'Gerando PDF…' : 'Exportar PDF'}
          </button>
        </div>
      </div>

      <div className="gestao-cronograma-toolbar">
        <label className="gestao-contracts-search">
          Buscar
          <input type="search" value={buscaCronograma} placeholder="Protocolo ou marco" onChange={(event) => setBuscaCronograma(event.target.value)} />
        </label>
        <div className="gestao-universal-filtros" role="group" aria-label="Filtrar por tipo de evento">
          {([
            ['todos', 'Tudo'],
            ['previsao', 'Previstos'],
            ['marco', 'Marcos'],
          ] as const).map(([id, rotulo]) => (
            <button
              key={id}
              type="button"
              className={filtroTipo === id ? 'is-ativo' : undefined}
              aria-pressed={filtroTipo === id}
              onClick={() => setFiltroTipo(id)}
            >
              {rotulo}
            </button>
          ))}
        </div>
        <div className="gestao-universal-filtros" role="group" aria-label="Filtrar por importância">
          {([
            ['todas', 'Todas'],
            ['critica', ROTULO_IMPORTANCIA.critica],
            ['alta', ROTULO_IMPORTANCIA.alta],
            ['media', ROTULO_IMPORTANCIA.media],
            ['baixa', ROTULO_IMPORTANCIA.baixa],
          ] as const).map(([id, rotulo]) => (
            <button
              key={id}
              type="button"
              className={`${id !== 'todas' ? `is-imp-${id}` : ''}${filtroImp === id ? ' is-ativo' : ''}`}
              aria-pressed={filtroImp === id}
              onClick={() => setFiltroImp(id)}
            >
              {rotulo}
            </button>
          ))}
        </div>
        <label className="gestao-cronograma-toggle">
          <input
            type="checkbox"
            checked={mostrarConcluidos}
            onChange={(e) => setMostrarConcluidos(e.target.checked)}
          />
          Mostrar concluídos com realização nesta semana
        </label>
        <button type="button" className="gestao-button-secondary" disabled={salvandoFila} onClick={() => void copiarFilaSemanaAnterior()}>
          Copiar fila da semana anterior
        </button>
        <button type="button" className="gestao-button-secondary" disabled={salvandoFila} onClick={ordenarPorPrazo}>
          Ordenar por prazo sugerido
        </button>
        {temFiltroCronograma && (
          <button
            type="button"
            className="gestao-button-link"
            onClick={() => {
              setFiltroTipo('todos')
              setFiltroImp('todas')
              setBuscaCronograma('')
            }}
          >
            Limpar filtros
          </button>
        )}
      </div>

      <ul className="gestao-cronograma-stats">
        <li>
          <strong>{resumo.naFila}</strong>
          <span>na fila</span>
        </li>
        <li>
          <strong>{resumo.entregasSemana}</strong>
          <span>com previsto nesta semana</span>
        </li>
        <li className={resumo.atrasados ? 'is-alerta' : undefined}>
          <strong>{resumo.atrasados}</strong>
          <span>em atraso</span>
        </li>
      </ul>
      <p className="gestao-cronograma-resumo">
        Semana de {formatarDataGestao(semanaInicio)} a {formatarDataGestao(semanaFim)}
        {salvandoFila ? ' · Salvando ordem…' : ''}
      </p>

      {error && (
        <p className="gestao-error" role="alert">
          {error}
        </p>
      )}
      {notice && (
        <p className="gestao-success" role="status">
          {notice}
        </p>
      )}

      <EventoSemanaForm
        protocolos={filaProtocolos}
        dataPadrao={diaAtivo || hoje}
        salvando={salvandoEvento}
        onAdd={(protocoloId, tipo, data, titulo) => void cadastrarEventoSemana(protocoloId, tipo, data, titulo)}
      />

      <section className="gestao-cronograma-strip" aria-label="Entregas e marcos por dia">
        <div className="gestao-cronograma-dias">
          {diasUteis.map((dia) => {
            const eventos = eventosDoDia(dia.iso)
            const selecionado = dia.iso === diaAtivo
            return (
              <div key={dia.iso} className={`gestao-cronograma-dia${dia.iso === hoje ? ' is-hoje' : ''}${selecionado ? ' is-selecionado' : ''}`}>
                <button
                  type="button"
                  className="gestao-cronograma-dia-titulo"
                  aria-pressed={selecionado}
                  onClick={() => setDiaEscolhido(dia.iso)}
                >
                  {dia.iso === hoje ? `Hoje · ${dia.rotulo}` : dia.rotulo}
                  <span>{eventos.length}</span>
                </button>
                <ul>
                  {eventos.length ? (
                    eventos.slice(0, 3).map((ev) => {
                      const imp = importanciaDoEvento(ev, dia.iso, hoje)
                      return ev.tipo === 'previsao' ? (
                        <li key={`p-${ev.protocolo.id}`} className={`gestao-cronograma-chip-previsto is-${imp}`}>
                          <Link to={`/gestao-contratos/${contratoId}/protocolos/${ev.protocolo.id}`}>{ev.protocolo.titulo}</Link>
                          <small>Previsto · {ROTULO_IMPORTANCIA[imp]}</small>
                        </li>
                      ) : (
                        <li key={`m-${ev.marcoId}`} className={`gestao-cronograma-chip-marco is-${imp}`}>
                          <Link to={`/gestao-contratos/${contratoId}/protocolos/${ev.protocoloId}`}>{ev.protocoloTitulo}</Link>
                          <small>{ev.titulo} · {ROTULO_IMPORTANCIA[imp]}</small>
                        </li>
                      )
                    })
                  ) : (
                    <li className="gestao-cronograma-vazio">Livre</li>
                  )}
                  {eventos.length > 3 && <li className="gestao-cronograma-vazio">+{eventos.length - 3} no recorte</li>}
                </ul>
              </div>
            )
          })}
        </div>
        <div className="gestao-cronograma-fds" role="group" aria-label="Fim de semana">
          {diasFds.map((dia) => {
            const eventos = eventosDoDia(dia.iso)
            const selecionado = dia.iso === diaAtivo
            return (
              <button
                key={dia.iso}
                type="button"
                className={`gestao-cronograma-fds-dia${dia.iso === hoje ? ' is-hoje' : ''}${selecionado ? ' is-selecionado' : ''}`}
                aria-pressed={selecionado}
                onClick={() => setDiaEscolhido(dia.iso)}
              >
                {dia.rotulo}
                <span>{eventos.length ? `${eventos.length} ${eventos.length === 1 ? 'item' : 'itens'}` : 'Livre'}</span>
              </button>
            )
          })}
        </div>
        <div className="gestao-cronograma-recorte" aria-live="polite">
          <header>
            <h3>{rotuloDiaAtivo ? (rotuloDiaAtivo.iso === hoje ? `Hoje, ${rotuloDiaAtivo.rotulo}` : rotuloDiaAtivo.rotulo) : 'Dia'}</h3>
            <p>{formatarDataGestao(diaAtivo)} · {eventosDoDiaAtivo.length === 1 ? '1 item' : `${eventosDoDiaAtivo.length} itens`}</p>
          </header>
          {eventosDoDiaAtivo.length ? (
            <ul>
              {eventosDoDiaAtivo.map((ev) => {
                const imp = importanciaDoEvento(ev, diaAtivo, hoje)
                return ev.tipo === 'previsao' ? (
                  <li key={`recorte-p-${ev.protocolo.id}`} className={`is-${imp}`}>
                    <span>Previsto</span>
                    <Link to={`/gestao-contratos/${contratoId}/protocolos/${ev.protocolo.id}`}>{ev.protocolo.titulo}</Link>
                    <em className={`gestao-imp-badge is-${imp}`}>{ROTULO_IMPORTANCIA[imp]}</em>
                  </li>
                ) : (
                  <li key={`recorte-m-${ev.marcoId}`} className={`is-${imp}`}>
                    <span>Marco</span>
                    <Link to={`/gestao-contratos/${contratoId}/protocolos/${ev.protocoloId}`}>{ev.protocoloTitulo}</Link>
                    <small>{ev.titulo}</small>
                    <em className={`gestao-imp-badge is-${imp}`}>{ROTULO_IMPORTANCIA[imp]}</em>
                  </li>
                )
              })}
            </ul>
          ) : (
            <p>Nada marcado neste dia com os filtros atuais. Cadastre um evento acima ou ajuste a busca.</p>
          )}
        </div>
      </section>

      <h3>
        Fila da semana <span className="gestao-count">{filaVisivel.length}</span>
      </h3>

      {!filaVisivel.length ? (
        <p>Não há protocolos nesta visão. Ative concluídos na semana ou cadastre protocolos ativos.</p>
      ) : (
        <ul className="gestao-cronograma-fila">
          {filaVisivel.map((p) => (
            <CronogramaFilaRow
              key={p.id}
              contratoId={contratoId}
              protocolo={p}
              index={filaProtocolos.findIndex((item) => item.id === p.id)}
              total={filaProtocolos.length}
              salvandoFila={salvandoFila}
              movimentos={movimentosPorProtocolo[p.id] ?? []}
              marcos={marcosDoProtocolo(p.id)}
              hoje={hoje}
              previstoVal={previstoDraft[p.id] ?? p.previsao ?? ''}
              savingPrevisto={savingPrevisto === p.id}
              saveState={saveStates[p.id]}
              datasSugestao={datasSugestao}
              confirmandoMarco={confirmandoMarco}
              pontosCount={pontos.filter((pt) => pt.protocoloId === p.id).length}
              pontosTooltip={pontos.filter((pt) => pt.protocoloId === p.id).map((pt) => pt.codigo).join(', ')}
              rotuloEtapa={rotuloEtapa}
              rotuloStatus={rotuloStatus}
              badgeStatus={badgeStatus}
              onMover={mover}
              onPrevistoChange={(v) => setPrevistoDraft((d) => ({ ...d, [p.id]: v }))}
              onSavePrevisto={() => void savePrevisto(p)}
              onDataSugestaoChange={(key, v) => setDatasSugestao((d) => ({ ...d, [key]: v }))}
              onConfirmarSugestao={confirmarSugestao}
              onMarcoManual={(tipo, data, titulo) =>
                void criarMarcoManual(contratoId, p.id, tipo, data, titulo, semanaInicio).catch((err) =>
                  setError(err instanceof Error ? err.message : 'Erro ao adicionar marco.'),
                )
              }
              onAtualizarMarco={(id, data) =>
                void atualizarMarcoCronograma(id, { data }).catch((err) =>
                  setError(err instanceof Error ? err.message : 'Erro ao atualizar marco.'),
                )
              }
              onExcluirMarco={(id) =>
                void excluirMarcoCronograma(id).catch((err) =>
                  setError(err instanceof Error ? err.message : 'Erro ao excluir marco.'),
                )
              }
              chaveSugestao={chaveSugestao}
            />
          ))}
        </ul>
      )}
    </section>
  )
}

function isoDateFrom(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

function EventoSemanaForm({
  protocolos,
  dataPadrao,
  salvando,
  onAdd,
}: {
  protocolos: Protocolo[]
  dataPadrao: string
  salvando: boolean
  onAdd: (protocoloId: string, tipo: MarcoTipo, data: string, titulo: string) => void
}) {
  const [protocoloId, setProtocoloId] = useState(protocolos[0]?.id ?? '')
  const [tipo, setTipo] = useState<MarcoTipo>('outro')
  const [data, setData] = useState(dataPadrao)
  const [titulo, setTitulo] = useState('')
  const dataPadraoAnterior = useRef(dataPadrao)

  useEffect(() => {
    if (!protocolos.some((item) => item.id === protocoloId)) {
      setProtocoloId(protocolos[0]?.id ?? '')
    }
  }, [protocolos, protocoloId])

  useEffect(() => {
    const anterior = dataPadraoAnterior.current
    dataPadraoAnterior.current = dataPadrao
    setData((atual) => (atual === anterior ? dataPadrao : atual))
  }, [dataPadrao])

  return (
    <section className="gestao-cronograma-cadastro" aria-label="Cadastrar evento da semana">
      <header>
        <h3>Cadastrar evento da semana</h3>
        <p>O evento entra no dia escolhido e na fila do protocolo. Use um tipo conhecido ou um marco livre.</p>
      </header>
      {!protocolos.length ? (
        <p>Cadastre um protocolo ativo neste contrato para marcar eventos na semana.</p>
      ) : (
        <form
          onSubmit={(event) => {
            event.preventDefault()
            if (!protocoloId) return
            onAdd(protocoloId, tipo, data, tipo === 'outro' ? titulo : ROTULO_MARCO[tipo])
            setTitulo('')
          }}
        >
          <label>
            Protocolo
            <select value={protocoloId} onChange={(event) => setProtocoloId(event.target.value)} required>
              {protocolos.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.titulo}
                </option>
              ))}
            </select>
          </label>
          <label>
            Tipo
            <select value={tipo} onChange={(event) => setTipo(event.target.value as MarcoTipo)}>
              {(Object.keys(ROTULO_MARCO) as MarcoTipo[]).map((item) => (
                <option key={item} value={item}>
                  {ROTULO_MARCO[item]}
                </option>
              ))}
            </select>
          </label>
          <label>
            Data
            <InputDataGestao required value={data} onChange={setData} />
          </label>
          {tipo === 'outro' && (
            <label>
              Título
              <input required value={titulo} onChange={(event) => setTitulo(event.target.value)} placeholder="Ex.: Reunião de alinhamento" />
            </label>
          )}
          <button type="submit" className="gestao-button-secondary" disabled={salvando}>
            {salvando ? 'Adicionando…' : 'Adicionar evento'}
          </button>
        </form>
      )}
    </section>
  )
}

type FilaRowProps = {
  contratoId: string
  protocolo: Protocolo
  index: number
  total: number
  salvandoFila: boolean
  movimentos: (Movimento & { id: string })[]
  marcos: CronogramaMarco[]
  hoje: string
  previstoVal: string
  savingPrevisto: boolean
  saveState?: GestaoSaveState
  datasSugestao: Record<string, string>
  confirmandoMarco: string
  pontosCount: number
  pontosTooltip: string
  rotuloEtapa: (v: string) => string
  rotuloStatus: (v: string) => string
  badgeStatus: (v: string) => string
  onMover: (id: string, dir: 'up' | 'down') => void
  onPrevistoChange: (v: string) => void
  onSavePrevisto: () => void
  onDataSugestaoChange: (key: string, v: string) => void
  onConfirmarSugestao: (protocoloId: string, tipo: MarcoTipo, dataPadrao: string, etapaRef?: Etapa) => Promise<void>
  onMarcoManual: (tipo: MarcoTipo, data: string, titulo: string) => void
  onAtualizarMarco: (id: string, data: string) => void
  onExcluirMarco: (id: string) => void
  chaveSugestao: (protocoloId: string, tipo: MarcoTipo) => string
}

function CronogramaFilaRow(props: FilaRowProps) {
  const {
    contratoId,
    protocolo: p,
    index,
    total,
    salvandoFila,
    movimentos,
    marcos,
    hoje,
    previstoVal,
    savingPrevisto,
    saveState,
    datasSugestao,
    confirmandoMarco,
    pontosCount,
    pontosTooltip,
    rotuloEtapa,
    rotuloStatus,
    badgeStatus,
    onMover,
    onPrevistoChange,
    onSavePrevisto,
    onDataSugestaoChange,
    onConfirmarSugestao,
    onMarcoManual,
    onAtualizarMarco,
    onExcluirMarco,
    chaveSugestao,
  } = props

  const cobrar = deveCobrarConcessionaria(p, movimentos)
  const prazo = classificarPrazo(p.previsao, hoje)
  const importancia = classificarImportanciaPorData(p.previsao, hoje)
  const sugestoes = sugerirMarcosPendentes(p, marcos, movimentos, hoje)
  const confirmados = marcos.filter((m) => m.origem === 'confirmado' || m.origem === 'manual')

  return (
    <li className={prazo.prioridade === 'atrasado' ? 'is-atrasado' : undefined}>
      <div className="gestao-cronograma-ordem">
        <span aria-hidden="true">{index + 1}</span>
        <div className="gestao-cronograma-ordem-btns">
          <button
            type="button"
            className="gestao-button-secondary"
            aria-label={`Subir ${p.titulo} na fila`}
            disabled={index === 0 || salvandoFila}
            onClick={() => onMover(p.id, 'up')}
          >
            ↑
          </button>
          <button
            type="button"
            className="gestao-button-secondary"
            aria-label={`Descer ${p.titulo} na fila`}
            disabled={index === total - 1 || salvandoFila}
            onClick={() => onMover(p.id, 'down')}
          >
            ↓
          </button>
        </div>
      </div>
      <div className="gestao-cronograma-main">
        <Link to={`/gestao-contratos/${contratoId}/protocolos/${p.id}`}>
          <strong>{p.titulo}</strong>
        </Link>
        <em className={`gestao-imp-badge is-${importancia}`}>{ROTULO_IMPORTANCIA[importancia]}</em>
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
          onSavePrevisto()
        }}
      >
        <label>
          Previsto
          <InputDataGestao value={previstoVal} onChange={onPrevistoChange} />
        </label>
        <button type="submit" className="gestao-button-secondary" disabled={savingPrevisto}>
          {savingPrevisto ? 'Salvando…' : 'Salvar'}
        </button>
        {saveState && (
          <p className={`gestao-save-feedback gestao-save-feedback-${saveState}`}>
            {gestaoSaveFeedback(saveState, 'protocolo').label}
          </p>
        )}
      </form>
      <div className="gestao-cronograma-marcos">
        <span className="gestao-eyebrow">Marcos</span>
        {confirmados.map((m) => (
          <MarcoConfirmadoRow
            key={m.id}
            marco={m}
            onAtualizarMarco={onAtualizarMarco}
            onExcluirMarco={onExcluirMarco}
          />
        ))}
        {sugestoes.map((s) => {
          const key = chaveSugestao(p.id, s.tipo)
          return (
            <div key={s.tipo} className="gestao-cronograma-marco-sugerido">
              <span>{s.titulo} (sugerido)</span>
              <InputDataGestao
                value={datasSugestao[key] ?? s.data}
                onChange={(iso) => onDataSugestaoChange(key, iso)}
              />
              <button
                type="button"
                className="gestao-button-secondary"
                disabled={confirmandoMarco === key}
                onClick={() => void onConfirmarSugestao(p.id, s.tipo, s.data, s.etapaRef)}
              >
                Confirmar
              </button>
            </div>
          )
        })}
        <MarcoRapido onAdd={onMarcoManual} />
      </div>
      <div className="gestao-cronograma-pontos" title={pontosTooltip}>
        {pontosCount} {pontosCount === 1 ? 'ponto' : 'pontos'}
      </div>
    </li>
  )
}

function MarcoConfirmadoRow({
  marco,
  onAtualizarMarco,
  onExcluirMarco,
}: {
  marco: CronogramaMarco
  onAtualizarMarco: (id: string, data: string) => void
  onExcluirMarco: (id: string) => void
}) {
  const [data, setData] = useState(marco.data)
  useEffect(() => {
    setData(marco.data)
  }, [marco.data])
  const sujo = data !== marco.data
  return (
    <div className="gestao-cronograma-marco-ok-row">
      <span>{marco.titulo ?? ROTULO_MARCO[marco.tipo]}</span>
      <InputDataGestao
        aria-label={`Data do marco ${marco.titulo ?? marco.tipo}`}
        value={data}
        onChange={setData}
      />
      {sujo && (
        <button type="button" className="gestao-button-secondary" onClick={() => onAtualizarMarco(marco.id, data)}>
          Salvar
        </button>
      )}
      <button type="button" className="gestao-button-link" onClick={() => onExcluirMarco(marco.id)}>
        Remover
      </button>
    </div>
  )
}

function MarcoRapido({ onAdd }: { onAdd: (tipo: MarcoTipo, data: string, titulo: string) => void }) {
  const [aberto, setAberto] = useState(false)
  const [tipo, setTipo] = useState<MarcoTipo>('outro')
  const [data, setData] = useState(() => dataLocalIso())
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
        <InputDataGestao required value={data} onChange={setData} />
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