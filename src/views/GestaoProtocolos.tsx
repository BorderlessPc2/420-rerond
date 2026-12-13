import { useEffect, useMemo, useState } from 'react'
import { Link, useLocation, useNavigate, useOutletContext, useParams, useSearchParams } from 'react-router-dom'
import { atualizarMovimento, atualizarProtocolo, criarProtocoloComPontos, descreverTransicao, excluirMovimento, excluirProtocolo, getProtocolo, listMovimentos, pontoStatus, registrarMovimento, type Etapa, type Movimento, type MovimentoLink, type Ponto, type Protocolo } from '../services/gestaoContratos'
import { deveCobrarConcessionaria } from '../services/gestaoAlertaConcessionaria'
import { PRAZO_ETAPA_REF } from '../services/gestaoFluxoGrafo'
import { somarDiasUteis } from '../services/gestaoDiasUteis'
import MapaPontoFicha from '../components/gestao/MapaPontoFicha'
import GestaoMapLegenda from '../components/gestao/GestaoMapLegenda'
import { mesclarDashboardConfig, rotuloEtapaDashboard } from '../services/gestaoDashboardConfig'
import PontoIconBar from '../components/gestao/PontoIconBar'
import GestaoLoadingSkeleton from '../components/gestao/GestaoLoadingSkeleton'
import PontoPainelModal from '../components/gestao/PontoPainelModal'
import type { PontoPainelTab } from '../components/gestao/pontoPainelTypes'
import GestaoEtapaStepper from '../components/gestao/GestaoEtapaStepper'
import GestaoTransicaoComposer from '../components/gestao/GestaoTransicaoComposer'
import { baixarModeloPlanilha, enriquecerPreviewImportacao, exportarRelatorioErrosImportacao, importarProtocolosEPontos, parsePlanilha, type ImportPreview } from '../services/gestaoImportacao'
import GestaoImportacaoPontosPlanilha from '../components/gestao/GestaoImportacaoPontosPlanilha'
import GestaoPontosRascunhoLista from '../components/gestao/GestaoPontosRascunhoLista'
import type { PontoInput } from '../services/gestaoValidacao'
import type { GestaoContext } from './GestaoContratoDetalhe'
import { classificarPrazo } from '../utils/gestaoPrioridades'
import { ordenarProtocolos, type GestaoOrdemProtocolo } from '../services/gestaoLista'
import MapaLeaflet from '../components/gestao/MapaLeaflet'
import ModalGestao from '../components/gestao/ModalGestao'
import InputDataGestao from '../components/gestao/InputDataGestao'
import { formatarDataGestao, nomeGestao } from './gestaoUi'
import SelectDropdown from '../components/ui/selectDropdown'
import { classeBadgeStatus, rotuloStatusProtocolo } from '../services/gestaoStatusCatalogo'

export function GestaoProtocolos() {
  const { contratoId = '' } = useParams()
  const navigate = useNavigate()
  const location = useLocation()
  const [searchParams, setSearchParams] = useSearchParams()
  const { contrato, protocolos, pontos, loading, refresh } = useOutletContext<GestaoContext>()
  const dashboardConfig = useMemo(
    () => mesclarDashboardConfig(contrato.dashboardConfig, contrato.statusPersonalizados),
    [contrato.dashboardConfig, contrato.statusPersonalizados],
  )
  const rotuloEtapa = (valor: string) => rotuloEtapaDashboard(valor, dashboardConfig)
  const rotuloStatus = (status: string) => rotuloStatusProtocolo(status, contrato.statusPersonalizados)
  const badgeStatus = (status: string) => classeBadgeStatus(status, contrato.statusPersonalizados)
  const [ordem, setOrdem] = useState<GestaoOrdemProtocolo>('prazo')
  const busca = searchParams.get('q') ?? ''
  const protocolosLista = useMemo(() => {
    const termo = busca.trim().toLocaleLowerCase('pt-BR')
    const base = termo
      ? protocolos.filter((item) => [item.titulo, item.concessionaria, item.rodovia, item.numero].some((value) => String(value ?? '').toLocaleLowerCase('pt-BR').includes(termo)))
      : protocolos
    return ordenarProtocolos(base, ordem)
  }, [protocolos, ordem, busca])
  const setBusca = (value: string) => {
    const next = new URLSearchParams(searchParams)
    if (value.trim()) next.set('q', value)
    else next.delete('q')
    setSearchParams(next)
  }
  const [titulo, setTitulo] = useState(''), [concessionaria, setConcessionaria] = useState(''), [rodovia, setRodovia] = useState(''), [numero, setNumero] = useState(''), [processoAnaliseId, setProcessoAnaliseId] = useState(''), [error, setError] = useState(''), [notice, setNotice] = useState('')
  const [deleting, setDeleting] = useState<Protocolo | null>(null)
  const [creating, setCreating] = useState(false), [saving, setSaving] = useState(false), [points, setPoints] = useState<PontoInput[]>([]), [preview, setPreview] = useState<ImportPreview | null>(null), [parsing, setParsing] = useState(false), [importing, setImporting] = useState(false), [importResult, setImportResult] = useState(''), [importValidateOnly, setImportValidateOnly] = useState(false)
  const importEnriquecido = useMemo(() => (preview ? enriquecerPreviewImportacao(preview, protocolos, pontos) : null), [preview, protocolos, pontos])
  useEffect(() => {
    const incoming = (location.state as { notice?: string } | null)?.notice
    if (!incoming) return
    setNotice(incoming)
    navigate(location.pathname + location.search, { replace: true, state: {} })
  }, [location.pathname, location.search, location.state, navigate])
  const save = async (event: React.FormEvent) => {
    event.preventDefault(); setSaving(true)
    try { await criarProtocoloComPontos(contratoId, { titulo, concessionaria, rodovia, numero, processoAnaliseId }, points.map((point) => ({ ...point, concessionaria, rodovia }))); setNotice(`Protocolo ${titulo} criado.`); setTitulo(''); setConcessionaria(''); setRodovia(''); setNumero(''); setProcessoAnaliseId(''); setPoints([]); closeCreating(); await refresh(); setError('') } catch (err) { setError(err instanceof Error ? err.message : 'Erro ao criar protocolo.') } finally { setSaving(false) }
  }
  const removeProtocolo = async () => {
    if (!deleting) return
    const tituloExcluido = deleting.titulo
    setSaving(true)
    try {
      await excluirProtocolo(contratoId, deleting.id)
      setDeleting(null)
      setNotice(`Protocolo ${tituloExcluido} excluído. Os pontos permanecem no contrato, sem vínculo.`)
      setError('')
      await refresh()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao excluir protocolo.')
    } finally {
      setSaving(false)
    }
  }
  const readFile = async (file: File, validateOnly = false) => {
    setParsing(true)
    setImportResult('')
    setImportValidateOnly(validateOnly)
    try {
      setPreview(await parsePlanilha(file))
      setError('')
    } catch (err) {
      setPreview(null)
      setError(err instanceof Error ? err.message : 'Erro ao ler planilha.')
    } finally {
      setParsing(false)
    }
  }
  const confirmImport = async () => {
    if (!preview) return
    setImporting(true)
    try {
      const result = await importarProtocolosEPontos(contratoId, preview)
      setImportResult(`${result.importados} grupos importados · ${result.pontosCriados} pontos novos · ${result.pontosIgnorados} ignorados (já existiam)${result.erros.length ? `. ${result.erros.map((item) => `${item.protocolo}: ${item.erro}`).join(' ')}` : '.'}`)
      setPreview(null)
      setImportValidateOnly(false)
      await refresh()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao importar planilha.')
    } finally {
      setImporting(false)
    }
  }
  const pickImportFile = (validateOnly: boolean) => {
    const input = document.getElementById(validateOnly ? 'gestao-validar-planilha' : 'gestao-importar-planilha') as HTMLInputElement | null
    input?.click()
  }
  const closeCreating = () => {
    setCreating(false)
  }
  if (loading) return <GestaoLoadingSkeleton variant="lista" label="Carregando protocolos" />
  return <section><div className="gestao-section-head"><div><h2>Protocolos</h2><p>{protocolos.length} {protocolos.length === 1 ? 'protocolo no recorte' : 'protocolos no recorte'}</p></div><div className="gestao-actions"><button type="button" className="gestao-button-secondary acao-leitura" onClick={baixarModeloPlanilha}>Baixar modelo</button><button type="button" className="gestao-button-secondary" onClick={() => pickImportFile(true)}>Validar planilha</button><button type="button" className="gestao-button-secondary" onClick={() => pickImportFile(false)}>Importar planilha</button><input id="gestao-validar-planilha" hidden type="file" accept=".xlsx,.csv" onChange={(event) => { const file = event.target.files?.[0]; if (file) void readFile(file, true); event.target.value = '' }} /><input id="gestao-importar-planilha" hidden type="file" accept=".xlsx,.csv" onChange={(event) => { const file = event.target.files?.[0]; if (file) void readFile(file, false); event.target.value = '' }} /><button type="button" aria-haspopup="dialog" onClick={() => setCreating(true)}>Novo protocolo</button></div></div><div className="gestao-list-controls"><label>Busca<input type="search" value={busca} placeholder="Título, rodovia, concessionária…" onChange={(event) => setBusca(event.target.value)} /></label><SelectDropdown label="Ordenar por" value={ordem} onChange={(value) => setOrdem(value as GestaoOrdemProtocolo)} options={[{ value: 'prazo', label: 'Prazo' }, { value: 'titulo', label: 'Título' }]} /></div>{error && <p className="gestao-error" role="alert">{error}</p>}
    <ModalGestao open={creating} title="Novo protocolo" description="Cadastre o protocolo e os pontos que já fazem parte dele. Pontos de outras rodovias podem ser vinculados depois." labelledBy="gestao-novo-protocolo-title" onClose={closeCreating}>
      <form className="gestao-form gestao-form-grid" onSubmit={(event) => void save(event)}>
        <label>Título<input name="titulo" required value={titulo} onChange={(e) => setTitulo(e.target.value)} /></label>
        <label>Concessionária<input name="concessionaria" required value={concessionaria} onChange={(e) => setConcessionaria(e.target.value)} /></label>
        <label>Rodovia<input name="rodovia" required value={rodovia} onChange={(e) => setRodovia(e.target.value)} /></label>
        <label>Número do protocolo<input name="numero" value={numero} onChange={(e) => setNumero(e.target.value)} /></label>
        <label>ID do processo de análise IA (opcional)<input name="processoAnaliseId" value={processoAnaliseId} onChange={(e) => setProcessoAnaliseId(e.target.value)} /></label>
        <GestaoImportacaoPontosPlanilha
          idPrefix="gestao-protocolo"
          contexto={{ titulo, concessionaria, rodovia, numero }}
          points={points}
          onPointsChange={setPoints}
          onSugestaoProtocolo={(patch) => {
            if (patch.titulo && !titulo.trim()) setTitulo(patch.titulo)
            if (patch.concessionaria && !concessionaria.trim()) setConcessionaria(patch.concessionaria)
            if (patch.rodovia && !rodovia.trim()) setRodovia(patch.rodovia)
            if (patch.numero && !numero.trim()) setNumero(patch.numero)
          }}
          onError={setError}
          onClearError={() => setError('')}
        />
        <GestaoPontosRascunhoLista points={points} onChange={setPoints} concessionaria={concessionaria} rodovia={rodovia} />
        <button type="submit" disabled={saving}>{saving ? 'Salvando…' : 'Criar protocolo'}</button>
      </form>
    </ModalGestao>
    {notice && <p className="gestao-success" role="status">{notice}</p>}{parsing && <p aria-live="polite">Processando planilha…</p>}{importResult && <p className="gestao-success" role="status">{importResult}</p>}{importEnriquecido && <section className="gestao-panel"><h3>{importValidateOnly ? 'Resultado da validação' : 'Prévia da importação'}</h3><p>{importEnriquecido.totais.protocolos} protocolos · {importEnriquecido.totais.pontos} pontos na planilha · {importEnriquecido.totais.protocolosNovos} novos · {importEnriquecido.totais.protocolosExistentes} existentes · {importEnriquecido.totais.pontosIgnorados} códigos já cadastrados · {importEnriquecido.totais.linhasInvalidas} linhas com erro</p><p className="gestao-import-limit-hint">Limites por gravação: até 499 pontos em protocolo novo e 500 pontos novos em protocolo existente. Divida a planilha se exceder.</p>{importValidateOnly && <p className="gestao-success" role="status">Nenhum dado foi gravado nesta validação.</p>}{importEnriquecido.grupos.map((group) => <div className="gestao-import-group" key={group.key}><strong>{group.input.titulo}</strong><span>{group.input.concessionaria} · {group.input.rodovia} · {group.pontos.length} pontos na planilha · {group.pontosNovos} novos</span><small>{group.protocoloExistente ? 'Protocolo existente — pontos serão adicionados' : 'Protocolo novo'}{group.codigosIgnorados.length ? ` · Ignorados: ${group.codigosIgnorados.join(', ')}` : ''}{group.excedeLimite ? ` · Excede limite de ${group.limitePontos} pontos por gravação` : ''}</small></div>)}{importEnriquecido.linhasInvalidas.map((item) => <p className="gestao-error" key={item.linha}>Linha {item.linha}: {item.erros.join(' ')}</p>)}<div className="gestao-form-footer">{importEnriquecido.linhasInvalidas.length > 0 && <button type="button" className="gestao-button-secondary" onClick={() => exportarRelatorioErrosImportacao(importEnriquecido.linhasInvalidas)}>Exportar erros (XLSX)</button>}{importValidateOnly ? <><button type="button" className="gestao-button-secondary" onClick={() => { setPreview(null); setImportValidateOnly(false) }}>Fechar</button><button type="button" onClick={() => setImportValidateOnly(false)} disabled={importing || !importEnriquecido.grupos.some((group) => group.pontosNovos > 0 && !group.excedeLimite)}>Importar dados validados</button></> : <><button type="button" className="gestao-button-secondary" onClick={() => { setPreview(null); setImportValidateOnly(false) }}>Cancelar</button><button type="button" onClick={() => void confirmImport()} disabled={importing || !importEnriquecido.grupos.some((group) => (group.pontosNovos > 0 || !group.protocoloExistente) && !group.excedeLimite)}>{importing ? 'Importando…' : importEnriquecido.linhasInvalidas.length ? 'Importar linhas válidas' : 'Confirmar importação'}</button></>}</div></section>}
    {protocolosLista.length ? <ul className="gestao-list">{protocolosLista.map((p) => <li className="gestao-list-row" key={p.id}><Link className="gestao-list-link" to={`/gestao-contratos/${contratoId}/protocolos/${p.id}`}><span className="gestao-list-main"><strong>{p.titulo}</strong><small>{p.concessionaria} · {p.rodovia}{p.numero ? ` · ${p.numero}` : ''}</small></span><span className={badgeStatus(p.status)}>{rotuloStatus(p.status)}</span><span className={`gestao-deadline gestao-deadline-${p.status === 'concluido' ? 'normal' : classificarPrazo(p.previsao).prioridade}`}>{p.status === 'concluido' ? 'Concluído' : classificarPrazo(p.previsao).rotulo}<small>{(() => { const total = pontos.filter((item) => item.protocoloId === p.id).length; return `${total} ${total === 1 ? 'ponto' : 'pontos'} · ${rotuloEtapa(p.etapa)}` })()}</small></span><span aria-hidden="true">↗</span></Link><button type="button" className="gestao-button-secondary gestao-list-delete" onClick={() => setDeleting(p)}>Excluir</button></li>)}</ul> : <div className="gestao-empty"><h3>{busca.trim() ? 'Nenhum resultado' : 'Nenhum protocolo neste recorte'}</h3><p>{busca.trim() ? `Nenhum resultado para “${busca.trim()}”.` : 'Cadastre um protocolo para reunir pontos deste contrato, inclusive de rodovias diferentes.'}</p></div>}
    <ModalGestao open={Boolean(deleting)} title="Excluir protocolo?" description="Os pontos permanecem no contrato, sem vínculo. As movimentações deste protocolo serão excluídas." labelledBy="gestao-excluir-protocolo-title" onClose={() => setDeleting(null)}>{deleting && <div className="gestao-delete-confirm"><strong>{deleting.titulo}</strong><p>{pontos.filter((item) => item.protocoloId === deleting.id).length} ponto(s) vinculado(s) continuam no contrato. Esta exclusão não pode ser desfeita.</p><div className="gestao-form-footer"><button type="button" className="gestao-button-secondary" onClick={() => setDeleting(null)}>Cancelar</button><button type="button" className="gestao-danger-button" onClick={() => void removeProtocolo()} disabled={saving}>{saving ? 'Excluindo…' : 'Excluir protocolo'}</button></div></div>}</ModalGestao>
  </section>
}
export function GestaoProtocoloDetalhe() {
  const { contratoId = '', protocoloId = '' } = useParams()
  const navigate = useNavigate()
  const { contrato, pontos, protocolos, refresh } = useOutletContext<GestaoContext>()
  const [searchParams, setSearchParams] = useSearchParams()
  const [protocolo, setProtocolo] = useState<Protocolo | null>(null), [movimentos, setMovimentos] = useState<Movimento[]>([]), [error, setError] = useState(''), [loadingDetalhe, setLoadingDetalhe] = useState(true)
  const protocolPoints = pontos.filter((ponto) => ponto.protocoloId === protocoloId)
  const requestedPointId = searchParams.get('ponto')
  const selectedPointId = requestedPointId && protocolPoints.some((ponto) => ponto.id === requestedPointId) ? requestedPointId : null
  const pontoMapa = protocolPoints.find((ponto) => ponto.id === selectedPointId)
  const [tipo, setTipo] = useState(''), [observacao, setObservacao] = useState(''), [em, setEm] = useState(() => new Date().toISOString().slice(0, 10)), [etapa, setEtapa] = useState<Etapa>('planejamento'), [status, setStatus] = useState<string>('nao_iniciado'), [files, setFiles] = useState<File[]>([]), [numero, setNumero] = useState(''), [previsao, setPrevisao] = useState('')
  const [showMovement, setShowMovement] = useState(false), [saving, setSaving] = useState(false), [stepperPulse, setStepperPulse] = useState(false)
  const personalizados = contrato.statusPersonalizados ?? []
  const dashboardConfig = useMemo(
    () => mesclarDashboardConfig(contrato.dashboardConfig, contrato.statusPersonalizados),
    [contrato.dashboardConfig, contrato.statusPersonalizados],
  )
  const rotuloEtapa = (valor: string) => rotuloEtapaDashboard(valor, dashboardConfig)
  const rotuloStatus = (value: string) => rotuloStatusProtocolo(value, personalizados)
  const badgeStatus = (value: string) => classeBadgeStatus(value, personalizados)
  const transicao = protocolo ? descreverTransicao(protocolo.etapa, protocolo.status, etapa, status, observacao, protocolPoints, personalizados) : null
  const [showEdit, setShowEdit] = useState(false), [editTitulo, setEditTitulo] = useState(''), [editConcessionaria, setEditConcessionaria] = useState(''), [editRodovia, setEditRodovia] = useState(''), [editNumero, setEditNumero] = useState(''), [editPrevisao, setEditPrevisao] = useState(''), [editRealizado, setEditRealizado] = useState(''), [success, setSuccess] = useState('')
  const [deletingProtocolo, setDeletingProtocolo] = useState(false), [deletingMovimento, setDeletingMovimento] = useState<Movimento | null>(null)
  const [buscaMov, setBuscaMov] = useState('')
  const [painel, setPainel] = useState<{ ponto: Ponto; tab: PontoPainelTab } | null>(null)
  const [editingMovimento, setEditingMovimento] = useState<(Movimento & { id: string }) | null>(null)
  const [editMovTipo, setEditMovTipo] = useState('')
  const [editMovEm, setEditMovEm] = useState('')
  const [editMovObservacao, setEditMovObservacao] = useState('')
  const [editMovFiles, setEditMovFiles] = useState<File[]>([])
  const [editMovEtapa, setEditMovEtapa] = useState<Etapa>('planejamento')
  const [editMovStatus, setEditMovStatus] = useState<string>('nao_iniciado')
  const [editMovLinks, setEditMovLinks] = useState<MovimentoLink[]>([])
  const [links, setLinks] = useState<MovimentoLink[]>([])
  const [linkUrl, setLinkUrl] = useState('')
  const [linkRotulo, setLinkRotulo] = useState('')
  const [previsaoEditadaManual, setPrevisaoEditadaManual] = useState(false)
  const editTransicao = useMemo(
    () =>
      editingMovimento
        ? descreverTransicao(
            editingMovimento.etapa,
            editingMovimento.status,
            editMovEtapa,
            editMovStatus,
            editMovObservacao,
            protocolPoints,
            personalizados,
            { corrigindoHistorico: true },
          )
        : null,
    [editMovEtapa, editMovObservacao, editMovStatus, editingMovimento, personalizados, protocolPoints],
  )
  const painelPonto = painel ? pontos.find((item) => item.id === painel.ponto.id) ?? painel.ponto : null
  const openEditMovimento = (movimento: Movimento & { id: string }) => {
    setEditingMovimento(movimento)
    setEditMovTipo(movimento.tipo)
    setEditMovEm(movimento.em)
    setEditMovObservacao(movimento.observacao)
    setEditMovEtapa(movimento.etapa)
    setEditMovStatus(movimento.status)
    setEditMovLinks(movimento.links ?? [])
    setEditMovFiles([])
  }
  const prazoEtapaAtual = PRAZO_ETAPA_REF[etapa]
  const cobrarConcessionaria = protocolo
    ? deveCobrarConcessionaria(protocolo, movimentos as (Movimento & { id: string })[])
    : false
  const adicionarLink = () => {
    const url = linkUrl.trim()
    if (!url) return
    setLinks((atual) => [...atual, { url, ...(linkRotulo.trim() ? { rotulo: linkRotulo.trim() } : {}) }])
    setLinkUrl('')
    setLinkRotulo('')
  }
  useEffect(() => {
    if (!showMovement || previsaoEditadaManual) return
    const ref = PRAZO_ETAPA_REF[etapa]
    if (!ref) return
    setPrevisao(somarDiasUteis(em, ref.max))
  }, [em, etapa, previsaoEditadaManual, showMovement])
  const saveEditMovimento = async (event: React.FormEvent) => {
    event.preventDefault()
    if (!editingMovimento) return
    setSaving(true)
    setSuccess('')
    try {
      await atualizarMovimento(contratoId, protocoloId, editingMovimento.id, {
        tipo: editMovTipo,
        observacao: editMovObservacao,
        em: editMovEm,
        etapa: editMovEtapa,
        status: editMovStatus,
        links: editMovLinks,
        files: editMovFiles,
      })
      setEditingMovimento(null)
      setSuccess('Movimentação atualizada.')
      setError('')
      await load()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao editar movimentação.')
    } finally {
      setSaving(false)
    }
  }
  const openPainel = (ponto: Ponto, tab: PontoPainelTab = 'dados') => { setPainel({ ponto, tab }); setError('') }
  const openEdit = () => {
    if (!protocolo) return
    setEditTitulo(protocolo.titulo)
    setEditConcessionaria(protocolo.concessionaria)
    setEditRodovia(protocolo.rodovia)
    setEditNumero(protocolo.numero ?? '')
    setEditPrevisao(protocolo.previsao ?? '')
    setEditRealizado(protocolo.realizadoEm ?? '')
    setShowEdit(true)
  }
  const saveEdit = async (event: React.FormEvent) => {
    event.preventDefault()
    setSaving(true)
    setSuccess('')
    try {
      await atualizarProtocolo(contratoId, protocoloId, { titulo: editTitulo, concessionaria: editConcessionaria, rodovia: editRodovia, numero: editNumero, previsao: editPrevisao, realizadoEm: editRealizado })
      setShowEdit(false)
      setSuccess('Protocolo atualizado.')
      await load()
      await refresh()
      setError('')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao editar protocolo.')
    } finally {
      setSaving(false)
    }
  }
  const load = async () => {
    try { const [p, ms] = await Promise.all([getProtocolo(contratoId, protocoloId), listMovimentos(contratoId, protocoloId)]); setProtocolo(p); setMovimentos(ms); if (p) { setEtapa(p.etapa); setStatus(p.status); setNumero(p.numero ?? ''); setPrevisao(p.previsao ?? '') } setError('') } catch (err) { setError(err instanceof Error ? err.message : 'Erro ao carregar protocolo.') } finally { setLoadingDetalhe(false) }
  }
  useEffect(() => { void load() }, [contratoId, protocoloId])
  const confirmarPrevisaoLonga = (): boolean => {
    const ref = PRAZO_ETAPA_REF[etapa]
    if (!ref || !previsao) return true
    const teto = somarDiasUteis(em, ref.max)
    if (previsao <= teto) return true
    return window.confirm('O prazo está maior do que a referência desta etapa. Deseja manter esta data?')
  }
  const save = async (event: React.FormEvent) => {
    event.preventDefault()
    if (!confirmarPrevisaoLonga()) return
    setSaving(true)
  setError('')
    try {
      await registrarMovimento(contratoId, protocoloId, { tipo, observacao, em, etapa, status, files, links, numero, previsao })
      setTipo('')
      setObservacao('')
      setFiles([])
      setLinks([])
      setPrevisaoEditadaManual(false)
      setShowMovement(false)
      setStepperPulse(true)
      window.setTimeout(() => setStepperPulse(false), 1200)
      await load()
      await refresh()
      setSuccess('Movimentação registrada no histórico.')
      setError('')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao registrar movimentação.')
    } finally {
      setSaving(false)
    }
  }
  const removeProtocolo = async () => {
    setSaving(true)
    try {
      await excluirProtocolo(contratoId, protocoloId)
      await refresh()
      navigate(`/gestao-contratos/${contratoId}/protocolos`)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao excluir protocolo.')
      setDeletingProtocolo(false)
    } finally {
      setSaving(false)
    }
  }
  const removeMovimento = async () => {
    if (!deletingMovimento) return
    setSaving(true)
    try {
      await excluirMovimento(contratoId, protocoloId, deletingMovimento.id)
      setDeletingMovimento(null)
      setSuccess('Movimentação excluída.')
      setError('')
      await load()
      await refresh()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao excluir movimentação.')
    } finally {
      setSaving(false)
    }
  }
  const movimentosTimeline = useMemo(() => {
    const termo = buscaMov.trim().toLocaleLowerCase('pt-BR')
    const base = [...movimentos].reverse()
    if (!termo) return base
    return base.filter((item) => [item.tipo, item.observacao, item.autor].some((value) => String(value ?? '').toLocaleLowerCase('pt-BR').includes(termo)))
  }, [movimentos, buscaMov])
  if (!protocolo) return error ? <p role="alert">{error}</p> : loadingDetalhe ? <GestaoLoadingSkeleton variant="detalhe" label="Carregando protocolo" /> : <p role="alert">Protocolo não encontrado.</p>
  return <section><Link className="gestao-back" to={`/gestao-contratos/${contratoId}/protocolos`}>← Todos os protocolos</Link>{cobrarConcessionaria && <p className="gestao-error" role="alert">Cobrar concessionária — há mais de 30 dias úteis aguardando retorno.</p>}<div className="gestao-section-head"><div><span className="gestao-eyebrow">Protocolo operacional · Rodada {protocolo.rodada ?? 1}</span><h2>{protocolo.titulo}</h2><p>{protocolo.concessionaria} · {protocolo.rodovia} · {protocolo.numero || 'Sem número externo'}</p></div><div className="gestao-actions"><button type="button" className="gestao-button-secondary" aria-haspopup="dialog" onClick={openEdit}>Editar protocolo</button><button type="button" className="gestao-danger-button" aria-haspopup="dialog" onClick={() => setDeletingProtocolo(true)}>Excluir protocolo</button><span className={badgeStatus(protocolo.status)}>{rotuloStatus(protocolo.status)}</span></div></div>{success && <p className="gestao-success gestao-flash-in" role="status">{success}</p>}<GestaoEtapaStepper etapa={protocolo.etapa} status={protocolo.status} pulse={stepperPulse} dashboardConfig={dashboardConfig} />
    <div className="gestao-summary"><div><span>Etapa atual</span><strong>{rotuloEtapa(protocolo.etapa)}</strong></div><div><span>Próxima entrega</span><strong>{protocolo.status === 'concluido' ? 'Concluído' : classificarPrazo(protocolo.previsao).rotulo}</strong>{protocolo.previsao && classificarPrazo(protocolo.previsao).prioridade !== 'normal' && <small>{formatarDataGestao(protocolo.previsao)}</small>}</div><div><span>Pontos vinculados</span><strong>{pontos.filter((p) => p.protocoloId === protocoloId).length}</strong></div></div>
    <div className="gestao-next-action"><div><span className="gestao-eyebrow">Próximo passo</span><strong>{protocolo.status === 'em_correcao' ? 'Corrigir projeto e registrar reenvio' : protocolo.status === 'aguardando_terceiros' || protocolo.status === 'em_analise' ? 'Acompanhar retorno da concessionária' : protocolo.status === 'paralisado' ? 'Revisar motivo da paralisação' : protocolo.status === 'concluido' ? 'Processo concluído' : 'Registrar próxima movimentação'}</strong><p>Atualize andamento manualmente e preserve observações e documentos no histórico.</p></div><button type="button" aria-expanded={showMovement} aria-controls="gestao-movimentacao" onClick={() => setShowMovement(true)}>Registrar movimentação</button></div>
    {protocolo.processoAnaliseId && <p><Link to={`/processos/${protocolo.processoAnaliseId}`}>Abrir processo de análise IA vinculado ↗</Link></p>}
    <section className="gestao-dashboard-map gestao-protocol-map"><div className="gestao-section-head"><div><span className="gestao-eyebrow">Visão territorial</span><h3>Mapa do protocolo</h3><p>Somente pontos vinculados a este protocolo.</p></div></div><div className="gestao-map-stage"><MapaLeaflet pontos={protocolPoints} protocolos={[protocolo]} selectedPointId={selectedPointId ?? undefined} onSelectPoint={(ponto) => { const next = new URLSearchParams(searchParams); next.set('ponto', ponto.id); setSearchParams(next) }} height={420} fitBoundsOnChange /><aside className="gestao-map-inspector" aria-live="polite">{pontoMapa ? <MapaPontoFicha contratoId={contratoId} ponto={pontoMapa} protocolo={protocolo} onOpenPainel={(tab) => openPainel(pontoMapa, tab)} onClose={() => { const next = new URLSearchParams(searchParams); next.delete('ponto'); setSearchParams(next) }} /> : <div className="gestao-map-inspector-empty"><h3>Nenhum ponto selecionado</h3><p>Clique em um pino para abrir a ficha do ponto.</p></div>}</aside></div><GestaoMapLegenda config={dashboardConfig} /></section>
    <div id="gestao-protocolo-pontos" className="gestao-section-head"><div><h3>Pontos vinculados</h3><p>Localizações incluídas neste protocolo.</p></div><Link to={`/gestao-contratos/${contratoId}/pontos`}>Ver todos os pontos ↗</Link></div>
    <PontoPainelModal open={Boolean(painelPonto)} contratoId={contratoId} ponto={painelPonto} protocolos={protocolos} initialTab={painel?.tab ?? 'dados'} onClose={() => setPainel(null)} refresh={refresh} onNotice={(message) => { setSuccess(message); setError('') }} onError={(message) => { if (message) setError(message) }} />
    <ul className="gestao-simple-list gestao-protocol-points">{protocolPoints.map((p) => { const situacao = pontoStatus(p, protocolo); return <li key={p.id}><div className="gestao-point-row-meta"><Link to={`?${(() => { const next = new URLSearchParams(searchParams); next.set('ponto', p.id); return next.toString() })()}`}><strong>{p.codigo}</strong></Link><span>{p.estado} · {p.rodovia} · km {p.km}</span><small>{p.tipo === 'regularizacao' ? 'Regularização' : 'Nova implantação'}</small><span className={`gestao-status gestao-point-status-pill${p.resultado ? ' gestao-point-status-pill-ok' : ''}`}>{nomeGestao(situacao.valor)}{situacao.herdado ? ' · protocolo' : ''}</span></div><PontoIconBar contratoId={contratoId} ponto={p} protocolo={protocolo} protocoloAtual onOpenPainel={(tab) => openPainel(p, tab)} /></li> })}</ul>
    <div className="gestao-section-head"><div><h3>Histórico e documentos</h3><p>{movimentos.length} movimentações registradas.</p></div><button type="button" aria-haspopup="dialog" onClick={() => setShowMovement(true)}>Registrar movimentação</button></div>{error && <p className="gestao-error" role="alert">{error}</p>}
    <ModalGestao open={showEdit} title="Editar protocolo" description="Atualize os dados cadastrais sem recriar o protocolo. Pontos vinculados podem estar em outras rodovias." labelledBy="gestao-editar-protocolo-title" onClose={() => setShowEdit(false)}><form className="gestao-form gestao-form-grid" onSubmit={(event) => void saveEdit(event)}><fieldset className="gestao-form-section"><legend>Identificação</legend><label>Título<input name="titulo" required value={editTitulo} onChange={(e) => setEditTitulo(e.target.value)} /></label><label>Número do protocolo<input name="numero" value={editNumero} onChange={(e) => setEditNumero(e.target.value)} /></label><label>Concessionária<input name="concessionaria" required value={editConcessionaria} onChange={(e) => setEditConcessionaria(e.target.value)} /></label><label>Rodovia<input name="rodovia" required value={editRodovia} onChange={(e) => setEditRodovia(e.target.value)} /></label></fieldset><fieldset className="gestao-form-section"><legend>Prazo</legend><label>Previsão<InputDataGestao value={editPrevisao} onChange={setEditPrevisao} /></label><label>Realizado<InputDataGestao value={editRealizado} onChange={setEditRealizado} /></label></fieldset><div className="gestao-form-footer"><button type="button" className="gestao-button-secondary" onClick={() => setShowEdit(false)}>Cancelar</button><button type="submit" disabled={saving}>{saving ? 'Salvando…' : 'Salvar alterações'}</button></div></form></ModalGestao>
    <ModalGestao open={showMovement} title="Nova movimentação" description="Registre o próximo evento e preserve documentos no histórico." labelledBy="gestao-movimentacao-title" onClose={() => setShowMovement(false)}><form id="gestao-movimentacao" className="gestao-form gestao-form-grid" onSubmit={(event) => void save(event)}><label>Movimentação<input name="tipo" required placeholder="Envio, devolução, correção, reenvio, aprovação…" value={tipo} onChange={(e) => setTipo(e.target.value)} /></label><label>Data<InputDataGestao required value={em} onChange={setEm} /></label>{protocolo && <GestaoTransicaoComposer etapaAtual={protocolo.etapa} statusAtual={protocolo.status} etapa={etapa} status={status} observacao={observacao} pontosVinculados={protocolPoints} statusPersonalizados={personalizados} dashboardConfig={dashboardConfig} onEtapaChange={setEtapa} onStatusChange={setStatus} pontosPendentesHref={`#gestao-protocolo-pontos`} observacaoInputId="gestao-movimentacao-observacao" />}<label>Número externo<input name="numero" value={numero} onChange={(e) => setNumero(e.target.value)} /></label><label>Próxima entrega prevista<InputDataGestao value={previsao} onChange={(iso) => { setPrevisao(iso); setPrevisaoEditadaManual(true) }} />{prazoEtapaAtual && <small>Esta etapa dura de {prazoEtapaAtual.min} a {prazoEtapaAtual.max} dias úteis.</small>}</label>
<label>Link de documentos (opcional)<input name="linkUrl" type="url" placeholder="https://…" value={linkUrl} onChange={(e) => setLinkUrl(e.target.value)} /></label><label>Rótulo do link<input name="linkRotulo" placeholder="Pasta no Drive" value={linkRotulo} onChange={(e) => setLinkRotulo(e.target.value)} /></label><button type="button" className="gestao-button-secondary" onClick={adicionarLink} disabled={!linkUrl.trim()}>Incluir link</button>{links.length > 0 && <ul className="gestao-simple-list">{links.map((item, index) => <li key={`${item.url}-${index}`}>{item.rotulo ?? item.url} <button type="button" className="gestao-button-link" onClick={() => setLinks(links.filter((_, i) => i !== index))}>Remover</button></li>)}</ul>}<label htmlFor="gestao-movimentacao-observacao">Observação<textarea id="gestao-movimentacao-observacao" name="observacao" value={observacao} onChange={(e) => setObservacao(e.target.value)} /></label><label className="gestao-file-picker">Documentos e pareceres<span>PDF, Word, TXT, PNG ou JPEG, até 20 MB</span><input name="files" type="file" accept=".pdf,.png,.jpg,.jpeg,.doc,.docx,.txt,application/pdf,image/png,image/jpeg,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document,text/plain" multiple onChange={(e) => setFiles(Array.from(e.target.files ?? []))} /><strong>{files.length ? files.map((file) => file.name).join(', ') : 'Anexar documentos'}</strong></label><div className="gestao-form-footer"><button type="submit" disabled={saving || !transicao?.valido}>{saving ? 'Registrando…' : 'Registrar no histórico'}</button></div></form></ModalGestao>
    <ModalGestao open={deletingProtocolo} title="Excluir protocolo?" description="Os pontos permanecem no contrato, sem vínculo. As movimentações deste protocolo serão excluídas." labelledBy="gestao-excluir-protocolo-detalhe-title" onClose={() => setDeletingProtocolo(false)}><div className="gestao-delete-confirm"><strong>{protocolo.titulo}</strong><p>{protocolPoints.length} ponto(s) vinculado(s) continuam no contrato. Esta exclusão não pode ser desfeita.</p><div className="gestao-form-footer"><button type="button" className="gestao-button-secondary" onClick={() => setDeletingProtocolo(false)}>Cancelar</button><button type="button" className="gestao-danger-button" onClick={() => void removeProtocolo()} disabled={saving}>{saving ? 'Excluindo…' : 'Excluir protocolo'}</button></div></div></ModalGestao>
    <ModalGestao open={Boolean(deletingMovimento)} title="Excluir movimentação?" description="O histórico perde este evento. Se for a mais recente, a etapa e a situação do protocolo voltam para a movimentação anterior." labelledBy="gestao-excluir-movimentacao-title" onClose={() => setDeletingMovimento(null)}>{deletingMovimento && <div className="gestao-delete-confirm"><strong>{deletingMovimento.tipo}</strong><p>{formatarDataGestao(deletingMovimento.em)} · {rotuloStatus(deletingMovimento.status)}. Esta exclusão não pode ser desfeita.</p><div className="gestao-form-footer"><button type="button" className="gestao-button-secondary" onClick={() => setDeletingMovimento(null)}>Cancelar</button><button type="button" className="gestao-danger-button" onClick={() => void removeMovimento()} disabled={saving}>{saving ? 'Excluindo…' : 'Excluir movimentação'}</button></div></div>}</ModalGestao>
    <ModalGestao open={Boolean(editingMovimento)} title="Editar movimentação" description="Corrija tipo, data, etapa, situação, observação, links e anexos." labelledBy="gestao-editar-movimentacao-title" onClose={() => setEditingMovimento(null)}>{editingMovimento && <form className="gestao-form gestao-form-grid" onSubmit={(event) => void saveEditMovimento(event)}><label>Movimentação<input name="tipo" required value={editMovTipo} onChange={(event) => setEditMovTipo(event.target.value)} /></label><label>Data<InputDataGestao required lang="pt-BR" value={editMovEm} onChange={setEditMovEm} /></label><GestaoTransicaoComposer etapaAtual={editingMovimento.etapa} statusAtual={editingMovimento.status} etapa={editMovEtapa} status={editMovStatus} observacao={editMovObservacao} pontosVinculados={protocolPoints} statusPersonalizados={personalizados} dashboardConfig={dashboardConfig} onEtapaChange={setEditMovEtapa} onStatusChange={setEditMovStatus} corrigindoHistorico observacaoInputId="gestao-edit-mov-observacao" /><label htmlFor="gestao-edit-mov-observacao">Observação<textarea id="gestao-edit-mov-observacao" name="observacao" value={editMovObservacao} onChange={(event) => setEditMovObservacao(event.target.value)} /></label><label>Links (um por linha, https)<textarea value={editMovLinks.map((item) => item.url).join('\n')} onChange={(event) => setEditMovLinks(event.target.value.split('\n').map((url) => url.trim()).filter(Boolean).map((url) => ({ url })))} /></label><label className="gestao-file-picker">Novos documentos<span>Os anexos atuais são mantidos.</span><input name="files" type="file" accept=".pdf,.png,.jpg,.jpeg,.doc,.docx,.txt,application/pdf,image/png,image/jpeg,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document,text/plain" multiple onChange={(event) => setEditMovFiles(Array.from(event.target.files ?? []))} /><strong>{editMovFiles.length ? editMovFiles.map((file) => file.name).join(', ') : 'Anexar documentos'}</strong></label>{editingMovimento.anexos.length > 0 && <ul className="gestao-simple-list">{editingMovimento.anexos.map((file) => <li key={file.url}><a href={file.url} target="_blank" rel="noopener noreferrer">{file.nome} ↗</a></li>)}</ul>}{editingMovimento.links?.map((item) => <p key={item.url}><a href={item.url} target="_blank" rel="noopener noreferrer">{item.rotulo ?? item.url} ↗</a></p>)}<div className="gestao-form-footer"><button type="button" className="gestao-button-secondary" onClick={() => setEditingMovimento(null)}>Cancelar</button><button type="submit" disabled={saving || !editTransicao?.valido}>{saving ? 'Salvando…' : 'Salvar alterações'}</button></div></form>}</ModalGestao>
    <div className="gestao-list-controls"><label>Buscar movimentação<input type="search" value={buscaMov} placeholder="Tipo, observação ou autor" onChange={(event) => setBuscaMov(event.target.value)} /></label></div>{movimentosTimeline.length ? <ol className="gestao-timeline">{movimentosTimeline.map((m, index) => { const anterior = movimentosTimeline[index + 1]; const mudouEtapa = anterior && anterior.etapa !== m.etapa; const mudouStatus = anterior && anterior.status !== m.status; return <li key={m.id} className="gestao-timeline-item-in"><div className="gestao-timeline-head"><div><time dateTime={m.em}>{formatarDataGestao(m.em)}</time><strong>{m.tipo}</strong></div><div className="gestao-timeline-actions"><button type="button" className="gestao-button-secondary" onClick={() => openEditMovimento(m)}>Editar</button><button type="button" className="gestao-button-secondary gestao-timeline-delete" onClick={() => setDeletingMovimento(m)}>Excluir</button></div></div><span className={badgeStatus(m.status)}>{rotuloStatus(m.status)}</span>{(mudouEtapa || mudouStatus) && <p className="gestao-timeline-diff"><span className="gestao-eyebrow">Transição</span>{mudouEtapa && <span>{rotuloEtapa(anterior!.etapa)} → {rotuloEtapa(m.etapa)}</span>}{mudouStatus && <span>{rotuloStatus(anterior!.status)} → {rotuloStatus(m.status)}</span>}</p>}<p>{mudouEtapa ? '' : `${rotuloEtapa(m.etapa)} · `}{m.autor || 'Autor não informado'}</p>{m.rodada ? <small>Rodada {m.rodada}</small> : null}{m.observacao && <p>{m.observacao}</p>}{m.links?.map((item) => <a key={item.url} href={item.url} target="_blank" rel="noopener noreferrer">Link: {item.rotulo ?? item.url} ↗</a>)}{m.anexos.length ? m.anexos.map((file) => <a key={file.url} href={file.url} target="_blank" rel="noopener noreferrer">Documento: {file.nome} ↗</a>) : !m.links?.length ? <small>Sem anexos nesta movimentação</small> : null}</li> })}</ol> : <div className="gestao-empty"><h3>Sem movimentações</h3><p>Registre envio, devolução ou atualização para iniciar histórico deste protocolo.</p></div>}
  </section>
}
