import type { CSSProperties } from 'react'
import './ModuloLoadingSkeleton.css'

export type ModuloSkeletonVariant =
  | 'dashboard'
  | 'tabela'
  | 'grid'
  | 'detalhe'
  | 'admin'
  | 'hub-tabs'
  | 'ensinar-ia'
  | 'sessao'

type Props = {
  variant: ModuloSkeletonVariant
  label?: string
  className?: string
  rowCount?: number
}

function Skel({ className = '', style }: { className?: string; style?: CSSProperties }) {
  return (
    <span
      className={['mod-skel', className].filter(Boolean).join(' ')}
      style={style}
      aria-hidden
    />
  )
}

export default function ModuloLoadingSkeleton({
  variant,
  label = 'Carregando',
  className = '',
  rowCount = 5,
}: Props) {
  const rootClass = ['mod-skel-root', className].filter(Boolean).join(' ')

  if (variant === 'dashboard') {
    return (
      <div className={`dashboard-container ${rootClass}`} aria-busy="true" aria-live="polite">
        <span className="mod-skel-sr">{label}</span>
        <DashHeaderSkeleton />
        <div className="mod-skel-dash-cards">
          {Array.from({ length: 6 }, (_, i) => (
            <Skel key={i} className="mod-skel-dash-card" />
          ))}
        </div>
        <div className="mod-skel-dash-grid">
          <Skel className="mod-skel-dash-panel" />
          <Skel className="mod-skel-dash-panel" />
        </div>
      </div>
    )
  }

  if (variant === 'tabela') {
    return (
      <div className={rootClass} aria-busy="true" aria-live="polite">
        <span className="mod-skel-sr">{label}</span>
        <div className="mod-skel-table-wrap">
          <div className="mod-skel-table-head">
            {Array.from({ length: 4 }, (_, i) => (
              <Skel key={i} className="mod-skel-cell" />
            ))}
            <span />
          </div>
          {Array.from({ length: rowCount }, (_, row) => (
            <div className="mod-skel-table-row" key={row}>
              <Skel className="mod-skel-cell wide" />
              <Skel className="mod-skel-cell" />
              <Skel className="mod-skel-cell" />
              <Skel className="mod-skel-cell" style={{ inlineSize: '70%' }} />
              <Skel className="mod-skel-cell" style={{ inlineSize: 36, blockSize: 36, borderRadius: 8 }} />
            </div>
          ))}
        </div>
      </div>
    )
  }

  if (variant === 'grid') {
    return (
      <div className={rootClass} aria-busy="true" aria-live="polite">
        <span className="mod-skel-sr">{label}</span>
        <div className="mod-skel-cards-grid">
          {Array.from({ length: rowCount }, (_, i) => (
            <article className="mod-skel-process-card" key={i} aria-hidden>
              <Skel className="mod-skel-cell" style={{ inlineSize: '40%' }} />
              <Skel className="mod-skel-cell wide" />
              <Skel className="mod-skel-cell" />
              <Skel className="mod-skel-cell" style={{ inlineSize: '55%' }} />
            </article>
          ))}
        </div>
      </div>
    )
  }

  if (variant === 'detalhe') {
    return (
      <div className={`processos-page ${rootClass}`} aria-busy="true" aria-live="polite">
        <span className="mod-skel-sr">{label}</span>
        <Skel className="mod-skel-back" />
        <div className="mod-skel-dash-header">
          <div>
            <Skel className="mod-skel-cell" style={{ inlineSize: 80, marginBlockEnd: 10 }} />
            <Skel className="mod-skel-dash-title" />
            <Skel className="mod-skel-dash-sub" style={{ marginBlockStart: 12 }} />
          </div>
          <Skel className="mod-skel-dash-btn" />
        </div>
        <Skel className="mod-skel-det-panel" />
        <div className="mod-skel-cards-grid" style={{ marginBlockStart: 20 }}>
          {Array.from({ length: 3 }, (_, i) => (
            <Skel key={i} className="mod-skel-dash-panel" style={{ blockSize: 120 }} />
          ))}
        </div>
      </div>
    )
  }

  if (variant === 'admin') {
    return (
      <div className={`admin-acessos ${rootClass}`} aria-busy="true" aria-live="polite">
        <span className="mod-skel-sr">{label}</span>
        <header className="mod-skel-admin-header">
          <Skel className="mod-skel-dash-title" />
          <Skel className="mod-skel-dash-sub" />
          <Skel className="mod-skel-dash-btn" style={{ inlineSize: 140 }} />
        </header>
        <Skel className="mod-skel-cell" style={{ inlineSize: 200, blockSize: 22, marginBlockEnd: 16 }} />
        <Skel className="mod-skel-field" style={{ maxInlineSize: 360, marginBlockEnd: 16 }} />
        <div className="mod-skel-admin-list">
          {Array.from({ length: rowCount }, (_, i) => (
            <div className="mod-skel-admin-row" key={i} aria-hidden>
              <div className="mod-skel-admin-main">
                <Skel className="mod-skel-cell wide" />
                <Skel className="mod-skel-cell" style={{ inlineSize: '62%' }} />
                <Skel className="mod-skel-cell" style={{ inlineSize: '45%' }} />
              </div>
              <Skel className="mod-skel-cell" style={{ inlineSize: 72, blockSize: 34 }} />
            </div>
          ))}
        </div>
      </div>
    )
  }

  if (variant === 'hub-tabs') {
    return (
      <div className={rootClass} aria-busy="true" aria-live="polite">
        <span className="mod-skel-sr">{label}</span>
        <header className="mod-skel-hub-header">
          <Skel className="mod-skel-dash-title" />
          <Skel className="mod-skel-dash-sub" />
        </header>
        <div className="mod-skel-tabs">
          {Array.from({ length: 5 }, (_, i) => (
            <Skel key={i} className="mod-skel-tab" />
          ))}
        </div>
        <section className="mod-skel-hub-card">
          <Skel className="mod-skel-cell wide" style={{ blockSize: 22 }} />
          <Skel className="mod-skel-cell" style={{ inlineSize: '92%' }} />
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
            <Skel className="mod-skel-field" />
            <Skel className="mod-skel-field" />
          </div>
          <Skel className="mod-skel-field" style={{ blockSize: 72 }} />
          {Array.from({ length: 4 }, (_, i) => (
            <Skel key={i} className="mod-skel-cell" style={{ blockSize: 52 }} />
          ))}
        </section>
      </div>
    )
  }

  if (variant === 'ensinar-ia') {
    return (
      <div className={`ensinar-ia ${rootClass}`} aria-busy="true" aria-live="polite">
        <span className="mod-skel-sr">{label}</span>
        <Skel className="mod-skel-ensinar-hero" />
        <div className="mod-skel-ensinar-stats">
          {Array.from({ length: 4 }, (_, i) => (
            <Skel key={i} className="mod-skel-ensinar-stat" />
          ))}
        </div>
        <div className="mod-skel-tabs">
          {Array.from({ length: 4 }, (_, i) => (
            <Skel key={i} className="mod-skel-tab" />
          ))}
        </div>
        <Skel className="mod-skel-field" style={{ maxInlineSize: 420, marginBlockEnd: 14 }} />
        {Array.from({ length: rowCount }, (_, i) => (
          <Skel key={i} className="mod-skel-cell" style={{ blockSize: 64, marginBlockEnd: 10 }} />
        ))}
      </div>
    )
  }

  return (
    <div className={`auth-loading-screen ${rootClass}`} aria-busy="true" aria-live="polite" role="status">
      <span className="mod-skel-sr">{label}</span>
      <div className="mod-skel-sessao">
        <Skel className="mod-skel-sessao-card" />
        <Skel className="mod-skel-cell" style={{ inlineSize: 160 }} />
      </div>
    </div>
  )
}

function DashHeaderSkeleton() {
  return (
    <div className="mod-skel-dash-header">
      <div>
        <Skel className="mod-skel-dash-title" />
        <Skel className="mod-skel-dash-sub" />
      </div>
      <div className="mod-skel-dash-actions">
        <Skel className="mod-skel-dash-btn" />
        <Skel className="mod-skel-dash-btn" />
      </div>
    </div>
  )
}