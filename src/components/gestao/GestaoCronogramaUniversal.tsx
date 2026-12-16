import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  ROTULO_TIPO_CRONOGRAMA,
  type ItemCronogramaUniversal,
  type SemanaUniversal,
  type TipoItemCronograma,
} from '../../services/gestaoCronogramaUniversal'
import { baixarPdfCronogramaUniversal } from '../../services/relatorio/gerarPdfCronograma'
import { formatarDataGestao } from '../../views/gestaoUi'

const LIMITE = 5
const FILTROS: { id: 'todos' | TipoItemCronograma; rotulo: string }[] = [
  { id: 'todos', rotulo: 'Tudo' },
  { id: 'protocolo', rotulo: 'Protocolos' },
  { id: 'ponto', rotulo: 'Pontos' },
  { id: 'marco', rotulo: 'Marcos' },
]

function dataCurta(iso: string) {
  const cheia = formatarDataGestao(iso)
  const partes = cheia.split('/')
  return partes.length === 3 ? `${partes[0]}/${partes[1]}` : cheia
}

function filtrar(itens: ItemCronogramaUniversal[], filtro: 'todos' | TipoItemCronograma) {
  return filtro === 'todos' ? itens : itens.filter((item) => item.tipo === filtro)
}

function Linha({ item }: { item: ItemCronogramaUniversal }) {
  return (
    <li>
      <Link to={item.href}>
        <time dateTime={item.data}>{dataCurta(item.data)}</time>
        <span>
          <strong>{item.titulo}</strong>
          <small>
            {item.contratoNome} · {ROTULO_TIPO_CRONOGRAMA[item.tipo]}
          </small>
        </span>
      </Link>
    </li>
  )
}

function Lista({
  itens,
  aberto,
  onAlternar,
}: {
  itens: ItemCronogramaUniversal[]
  aberto: boolean
  onAlternar: () => void
}) {
  if (!itens.length) return <p className="gestao-universal-vazio">Nada neste período.</p>
  const visiveis = aberto ? itens : itens.slice(0, LIMITE)
  const resto = itens.length - visiveis.length
  return (
    <>
      <ul>
        {visiveis.map((item) => (
          <Linha key={item.id} item={item} />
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
  const [filtro, setFiltro] = useState<'todos' | TipoItemCronograma>('todos')
  const [abertos, setAbertos] = useState<Record<string, boolean>>({})
  const [exportando, setExportando] = useState(false)
  const [erroPdf, setErroPdf] = useState('')

  const atrasadosVisiveis = useMemo(() => filtrar(atrasados, filtro), [atrasados, filtro])
  const semanasVisiveis = useMemo(
    () => semanas.map((semana) => ({ ...semana, itens: filtrar(semana.itens, filtro) })),
    [semanas, filtro],
  )
  const nestaSemana = semanasVisiveis[0]?.itens.length ?? 0
  const nasProximas = semanasVisiveis.slice(1).reduce((total, semana) => total + semana.itens.length, 0)
  const temItens = atrasadosVisiveis.length + nestaSemana + nasProximas > 0

  const alternar = (chave: string) => setAbertos((atual) => ({ ...atual, [chave]: !atual[chave] }))

  const exportar = async () => {
    setExportando(true)
    setErroPdf('')
    try {
      await baixarPdfCronogramaUniversal({
        geradoEm: new Date().toISOString().slice(0, 10),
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
          <h2>Próximas semanas</h2>
          <p>O que vence agora, em todos os contratos. Abra um item para ir ao cronograma dele.</p>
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
          <div className="gestao-universal-topo">
            <ul className="gestao-universal-totais">
              <li className={atrasadosVisiveis.length ? 'is-alerta' : undefined}>
                <strong>{atrasadosVisiveis.length}</strong>
                <span>em atraso</span>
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
            <div className="gestao-universal-filtros" role="group" aria-label="Filtrar por tipo">
              {FILTROS.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  className={filtro === item.id ? 'is-ativo' : undefined}
                  aria-pressed={filtro === item.id}
                  onClick={() => setFiltro(item.id)}
                >
                  {item.rotulo}
                </button>
              ))}
            </div>
          </div>
          {atrasadosVisiveis.length > 0 && (
            <article className="gestao-universal-atraso">
              <header>
                <h3>Em atraso</h3>
                <span>{atrasadosVisiveis.length}</span>
              </header>
              <Lista itens={atrasadosVisiveis} aberto={Boolean(abertos.atraso)} onAlternar={() => alternar('atraso')} />
            </article>
          )}
          <div className="gestao-universal-semanas">
            {semanasVisiveis.map((semana, indice) => (
              <article key={semana.inicio} className={indice === 0 ? 'is-atual' : undefined}>
                <header>
                  <h3>{indice === 0 ? 'Esta semana' : `Semana de ${formatarDataGestao(semana.inicio)}`}</h3>
                  <p>
                    {formatarDataGestao(semana.inicio)} a {formatarDataGestao(semana.fim)}
                  </p>
                  <span>{semana.itens.length}</span>
                </header>
                <Lista itens={semana.itens} aberto={Boolean(abertos[semana.inicio])} onAlternar={() => alternar(semana.inicio)} />
              </article>
            ))}
          </div>
        </>
      )}
    </section>
  )
}
