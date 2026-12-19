import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { Search } from 'lucide-react'
import { dataLocalIso, ROTULO_IMPORTANCIA, type ImportanciaGestao } from '../../utils/gestaoPrioridades'
import {
  filtrarItensCronograma,
  montarAvisosDashboard,
  ROTULO_TIPO_CRONOGRAMA,
  type ItemCronogramaUniversal,
  type SemanaUniversal,
  type TipoItemCronograma,
} from '../../services/gestaoCronogramaUniversal'
import { baixarPdfCronogramaUniversal } from '../../services/relatorio/gerarPdfCronograma'
import { formatarDataGestao } from '../../views/gestaoUi'

const LIMITE = 5
const FILTROS_TIPO: { id: 'todos' | TipoItemCronograma; rotulo: string }[] = [
  { id: 'todos', rotulo: 'Tudo' },
  { id: 'protocolo', rotulo: 'Protocolos' },
  { id: 'ponto', rotulo: 'Pontos' },
  { id: 'marco', rotulo: 'Marcos' },
]
const FILTROS_IMPORTANCIA: { id: 'todas' | ImportanciaGestao; rotulo: string }[] = [
  { id: 'todas', rotulo: 'Todas' },
  { id: 'critica', rotulo: ROTULO_IMPORTANCIA.critica },
  { id: 'alta', rotulo: ROTULO_IMPORTANCIA.alta },
  { id: 'media', rotulo: ROTULO_IMPORTANCIA.media },
  { id: 'baixa', rotulo: ROTULO_IMPORTANCIA.baixa },
]

function dataCurta(iso: string) {
  const cheia = formatarDataGestao(iso)
  const partes = cheia.split('/')
  return partes.length === 3 ? `${partes[0]}/${partes[1]}` : cheia
}

function Linha({ item, destacarImportancia }: { item: ItemCronogramaUniversal; destacarImportancia?: boolean }) {
  return (
    <li>
      <Link to={item.href} className={`gestao-universal-item is-${item.importancia}`}>
        <time dateTime={item.data}>{dataCurta(item.data)}</time>
        <span>
          <strong>{item.titulo}</strong>
          <small>
            {item.contratoNome} · {ROTULO_TIPO_CRONOGRAMA[item.tipo]}
            {item.detalhe ? ` · ${item.detalhe}` : ''}
          </small>
        </span>
        {destacarImportancia && (
          <em className={`gestao-imp-badge is-${item.importancia}`}>{ROTULO_IMPORTANCIA[item.importancia]}</em>
        )}
      </Link>
    </li>
  )
}

function Lista({
  itens,
  aberto,
  onAlternar,
  destacarImportancia,
}: {
  itens: ItemCronogramaUniversal[]
  aberto: boolean
  onAlternar: () => void
  destacarImportancia?: boolean
}) {
  if (!itens.length) return <p className="gestao-universal-vazio">Nada neste período.</p>
  const visiveis = aberto ? itens : itens.slice(0, LIMITE)
  const resto = itens.length - visiveis.length
  return (
    <>
      <ul>
        {visiveis.map((item) => (
          <Linha key={item.id} item={item} destacarImportancia={destacarImportancia} />
        ))}
      </ul>
      {resto > 0 && (
        <button type="button" className="gestao-button-link" onClick={onAlternar}>
          Ver mais {resto}
        </button>
      )}
      {aberto && itens.length > LIMITE && (
        <button type="button" className="gestao-button-link" onClick={onAlternar}>
          Mostrar menos
        </button>
      )}
    </>
  )
}

type Props = {
  atrasados: ItemCronogramaUniversal[]
  semanas: SemanaUniversal[]
  carregando: boolean
}

export default function GestaoCronogramaUniversal({ atrasados, semanas, carregando }: Props) {
  const [tipo, setTipo] = useState<'todos' | TipoItemCronograma>('todos')
  const [importancia, setImportancia] = useState<'todas' | ImportanciaGestao>('todas')
  const [contratoId, setContratoId] = useState('')
  const [busca, setBusca] = useState('')
  const [abertos, setAbertos] = useState<Record<string, boolean>>({})
  const [exportando, setExportando] = useState(false)
  const [erroPdf, setErroPdf] = useState('')

  const contratosOpcoes = useMemo(() => {
    const mapa = new Map<string, string>()
    for (const item of [...atrasados, ...semanas.flatMap((semana) => semana.itens)]) {
      mapa.set(item.contratoId, item.contratoNome)
    }
    return [...mapa.entries()].sort((a, b) => a[1].localeCompare(b[1], 'pt-BR'))
  }, [atrasados, semanas])

  const filtro = { tipo, importancia, contratoId, busca }
  const atrasadosVisiveis = useMemo(() => filtrarItensCronograma(atrasados, filtro), [atrasados, tipo, importancia, contratoId, busca])
  const semanasVisiveis = useMemo(
    () => semanas.map((semana) => ({ ...semana, itens: filtrarItensCronograma(semana.itens, filtro) })),
    [semanas, tipo, importancia, contratoId, busca],
  )
  const avisos = useMemo(
    () => montarAvisosDashboard([...atrasadosVisiveis, ...semanasVisiveis.flatMap((semana) => semana.itens)]),
    [atrasadosVisiveis, semanasVisiveis],
  )
  const nestaSemana = semanasVisiveis[0]?.itens.length ?? 0
  const nasProximas = semanasVisiveis.slice(1).reduce((total, semana) => total + semana.itens.length, 0)
  const temItens = atrasadosVisiveis.length + nestaSemana + nasProximas > 0
  const temFiltro = tipo !== 'todos' || importancia !== 'todas' || Boolean(contratoId) || Boolean(busca.trim())
  const criticos = avisos.filter((item) => item.importancia === 'critica').length
  const altos = avisos.filter((item) => item.importancia === 'alta').length

  const alternar = (chave: string) => setAbertos((atual) => ({ ...atual, [chave]: !atual[chave] }))
  const limparFiltros = () => {
    setTipo('todos')
    setImportancia('todas')
    setContratoId('')
    setBusca('')
  }

  const exportar = async () => {
    setExportando(true)
    setErroPdf('')
    try {
      await baixarPdfCronogramaUniversal({
        geradoEm: dataLocalIso(),
        atrasados: atrasadosVisiveis,
        semanas: semanasVisiveis,
      })
    } catch (err) {
      setErroPdf(err instanceof Error ? err.message : 'Não foi possível gerar o PDF.')
    } finally {
      setExportando(false)
    }
  }

  return (
    <section className="gestao-universal" aria-label="Próximas semanas de todos os contratos">
      <div className="gestao-section-head">
        <div>
          <h2>Cronograma dos contratos</h2>
          <p>Avisos por importância e o que vence nas próximas semanas. Abra um item para ir ao cronograma dele.</p>
        </div>
        <button type="button" className="gestao-button-secondary" disabled={carregando || exportando || !temItens} onClick={() => void exportar()}>
          {exportando ? 'Gerando PDF…' : 'Exportar PDF'}
        </button>
      </div>
      {erroPdf && (
        <p className="gestao-error" role="alert">
          {erroPdf}
        </p>
      )}
      {carregando ? (
        <p className="gestao-universal-vazio">Montando o cronograma…</p>
      ) : (
        <>
          <div className="gestao-universal-filtros-bar">
            <label className="gestao-contracts-search">
              <Search size={17} aria-hidden="true" />
              <span className="gestao-sr">Buscar no cronograma</span>
              <input
                type="search"
                value={busca}
                placeholder="Protocolo, ponto, marco ou contrato"
                onChange={(event) => setBusca(event.target.value)}
              />
            </label>
            {contratosOpcoes.length > 1 && (
              <label className="gestao-universal-contrato">
                Contrato
                <select value={contratoId} onChange={(event) => setContratoId(event.target.value)}>
                  <option value="">Todos</option>
                  {contratosOpcoes.map(([id, nome]) => (
                    <option key={id} value={id}>
                      {nome}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {temFiltro && (
              <button type="button" className="gestao-button-link" onClick={limparFiltros}>
                Limpar filtros
              </button>
            )}
          </div>
          <div className="gestao-universal-topo">
            <ul className="gestao-universal-totais">
              <li className={criticos ? 'is-critica' : undefined}>
                <strong>{criticos}</strong>
                <span>críticos</span>
              </li>
              <li className={altos ? 'is-alta' : undefined}>
                <strong>{altos}</strong>
                <span>alta prioridade</span>
              </li>
              <li>
                <strong>{nestaSemana}</strong>
                <span>nesta semana</span>
              </li>
              <li>
                <strong>{nasProximas}</strong>
                <span>nas próximas</span>
              </li>
            </ul>
            <div className="gestao-universal-chips">
              <div className="gestao-universal-filtros" role="group" aria-label="Filtrar por tipo">
                {FILTROS_TIPO.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    className={tipo === item.id ? 'is-ativo' : undefined}
                    aria-pressed={tipo === item.id}
                    onClick={() => setTipo(item.id)}
                  >
                    {item.rotulo}
                  </button>
                ))}
              </div>
              <div className="gestao-universal-filtros" role="group" aria-label="Filtrar por importância">
                {FILTROS_IMPORTANCIA.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    className={`${item.id !== 'todas' ? `is-imp-${item.id}` : ''}${importancia === item.id ? ' is-ativo' : ''}`}
                    aria-pressed={importancia === item.id}
                    onClick={() => setImportancia(item.id)}
                  >
                    {item.rotulo}
                  </button>
                ))}
              </div>
            </div>
          </div>
          {avisos.length > 0 && (
            <article className="gestao-universal-avisos">
              <header>
                <h3>Avisos</h3>
                <p>O que pede ação agora, definido pela importância do prazo.</p>
                <span>{avisos.length}</span>
              </header>
              <Lista itens={avisos} aberto={Boolean(abertos.avisos)} onAlternar={() => alternar('avisos')} destacarImportancia />
            </article>
          )}
          {!temItens ? (
            <p className="gestao-universal-vazio">Nada neste recorte. Limpe os filtros ou abra um contrato para cadastrar prazos.</p>
          ) : (
            <div className="gestao-universal-semanas">
              {semanasVisiveis.map((semana, indice) => {
                if (indice > 0 && !semana.itens.length) return null
                return (
                  <article key={semana.inicio} className={indice === 0 ? 'is-atual' : undefined}>
                    <header>
                      <h3>{indice === 0 ? 'Esta semana' : `Semana de ${formatarDataGestao(semana.inicio)}`}</h3>
                      <p>
                        {formatarDataGestao(semana.inicio)} a {formatarDataGestao(semana.fim)}
                      </p>
                      <span>{semana.itens.length}</span>
                    </header>
                    <Lista itens={semana.itens} aberto={Boolean(abertos[semana.inicio])} onAlternar={() => alternar(semana.inicio)} destacarImportancia />
                  </article>
                )
              })}
            </div>
          )}
        </>
      )}
    </section>
  )
}
