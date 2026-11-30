import { ChevronDown, ChevronUp, Trash2 } from 'lucide-react'
import type { AnaliseFilaItem, AnaliseFilaState } from '../services/solicitacao/analiseQueueClient'
import './AnaliseFilaPanel.css'

type Props = {
  fila: AnaliseFilaState
  busy?: boolean
  onRemove: (queueItemId: string) => void
  onMove: (queueItemId: string, direction: 'up' | 'down') => void
}

export default function AnaliseFilaPanel({ fila, busy = false, onRemove, onMove }: Props) {
  const { running, items } = fila
  const hasContent = Boolean(running) || items.length > 0
  if (!hasContent) return null

  return (
    <aside className="analise-fila-panel" aria-label="Fila de análises por IA">
      <header className="analise-fila-panel-header">
        <div>
          <h3>Fila de análises</h3>
          <span>{items.length} aguardando</span>
        </div>
      </header>
      <div className="analise-fila-panel-body">
        {running && (
          <p className="analise-fila-running">
            Em execução: <strong>{running.titulo || running.solicitacaoId}</strong>
          </p>
        )}
        {items.length === 0 ? (
          <p className="analise-fila-empty">Nenhuma análise na fila. A próxima inicia quando a atual terminar.</p>
        ) : (
          <ol className="analise-fila-list">
            {items.map((item: AnaliseFilaItem, index) => (
              <li key={item.id} className="analise-fila-item">
                <span className="analise-fila-pos">{index + 1}</span>
                <div className="analise-fila-copy">
                  <strong title={item.titulo || item.solicitacaoId}>
                    {item.titulo || `Solicitação ${item.solicitacaoId.slice(0, 8)}…`}
                  </strong>
                  <small>Aguardando vez</small>
                </div>
                <div className="analise-fila-actions">
                  <button
                    type="button"
                    disabled={busy || index === 0}
                    onClick={() => onMove(item.id, 'up')}
                    aria-label="Subir na fila"
                  >
                    <ChevronUp size={12} />
                  </button>
                  <button
                    type="button"
                    disabled={busy || index === items.length - 1}
                    onClick={() => onMove(item.id, 'down')}
                    aria-label="Descer na fila"
                  >
                    <ChevronDown size={12} />
                  </button>
                  <button
                    type="button"
                    className="danger"
                    disabled={busy}
                    onClick={() => onRemove(item.id)}
                    aria-label="Remover da fila"
                  >
                    <Trash2 size={12} />
                  </button>
                </div>
              </li>
            ))}
          </ol>
        )}
      </div>
    </aside>
  )
}