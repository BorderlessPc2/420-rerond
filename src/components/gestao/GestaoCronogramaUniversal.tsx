import { Link } from 'react-router-dom'
import type { ItemCronogramaUniversal, SemanaUniversal } from '../../services/gestaoCronogramaUniversal'
import { formatarDataGestao } from '../../views/gestaoUi'

const LIMITE = 5

function Linha({ item }: { item: ItemCronogramaUniversal }) {
  return (
    <li>
      <Link to={item.href}>
        <strong>{item.titulo}</strong>
        <small>
          {item.contratoNome} · {item.detalhe} · {formatarDataGestao(item.data)}
        </small>
      </Link>
    </li>
  )
}

function Lista({ itens }: { itens: ItemCronogramaUniversal[] }) {
  if (!itens.length) return <p className="gestao-universal-vazio">Nada previsto.</p>
  const visiveis = itens.slice(0, LIMITE)
  const resto = itens.length - visiveis.length
  return (
    <ul>
      {visiveis.map((item) => (
        <Linha key={item.id} item={item} />
      ))}
      {resto > 0 && <li className="gestao-universal-mais">e mais {resto}</li>}
    </ul>
  )
}

type Props = {
  atrasados: ItemCronogramaUniversal[]
  semanas: SemanaUniversal[]
  carregando: boolean
}

export default function GestaoCronogramaUniversal({ atrasados, semanas, carregando }: Props) {
  return (
    <section className="gestao-universal" aria-label="Próximas semanas de todos os contratos">
      <div className="gestao-section-head">
        <div>
          <h2>Próximas semanas</h2>
          <p>Previsões de protocolos, pontos e marcos dos contratos que você acessa. O detalhe continua dentro de cada contrato.</p>
        </div>
      </div>
      {carregando ? (
        <p className="gestao-universal-vazio">Montando o cronograma…</p>
      ) : (
        <>
          {atrasados.length > 0 && (
            <article className="gestao-universal-atraso">
              <h3>Em atraso <span className="gestao-count">{atrasados.length}</span></h3>
              <Lista itens={atrasados} />
            </article>
          )}
          <div className="gestao-universal-semanas">
            {semanas.map((semana, indice) => (
              <article key={semana.inicio}>
                <h3>{indice === 0 ? 'Esta semana' : `Semana de ${formatarDataGestao(semana.inicio)}`}</h3>
                <p>
                  {formatarDataGestao(semana.inicio)} a {formatarDataGestao(semana.fim)} · {semana.itens.length}{' '}
                  {semana.itens.length === 1 ? 'item' : 'itens'}
                </p>
                <Lista itens={semana.itens} />
              </article>
            ))}
          </div>
        </>
      )}
    </section>
  )
}
