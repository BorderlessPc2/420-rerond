import './SolicitacaoLoadingSkeleton.css'

export type SolicitacaoSkeletonVariant =
  | 'lista'
  | 'formulario'
  | 'metricas'
  | 'relatorio-bar'
  | 'relatorio-conteudo'
  | 'perfil'

type Props = {
  variant: SolicitacaoSkeletonVariant
  label?: string
  /** Apenas variant=lista */
  cardCount?: number
  className?: string
}

function CardSkeleton() {
  return (
    <article className="sol-skel-card" aria-hidden>
      <div className="sol-skel-card-head">
        <span className="sol-skel sol-skel-card-title" />
        <span className="sol-skel sol-skel-badge" />
      </div>
      <div className="sol-skel-info">
        <span className="sol-skel sol-skel-info-line" />
        <span className="sol-skel sol-skel-info-line" />
        <span className="sol-skel sol-skel-info-line" />
      </div>
      <span className="sol-skel sol-skel-desc" />
      <div className="sol-skel-actions">
        <span className="sol-skel sol-skel-action" />
        <span className="sol-skel sol-skel-action" />
        <span className="sol-skel sol-skel-action" />
      </div>
    </article>
  )
}

export default function SolicitacaoLoadingSkeleton({
  variant,
  label = 'Carregando',
  cardCount = 6,
  className = '',
}: Props) {
  const rootClass = ['sol-skel-loading', className].filter(Boolean).join(' ')

  if (variant === 'lista') {
    return (
      <div className={`solicitacoes-container ${className}`.trim()} aria-busy="true" aria-live="polite">
        <span className="sol-skel-sr">{label}</span>
        <div className="sol-skel-page-header">
          <span className="sol-skel sol-skel-title" />
          <span className="sol-skel sol-skel-btn" />
        </div>
        <div className="sol-skel-grid">
          {Array.from({ length: cardCount }, (_, i) => (
            <CardSkeleton key={i} />
          ))}
        </div>
      </div>
    )
  }

  if (variant === 'formulario') {
    return (
      <div className={`nova-solicitacao-container ${className}`.trim()} aria-busy="true" aria-live="polite">
        <span className="sol-skel-sr">{label}</span>
        <div className="sol-skel-form-header">
          <span className="sol-skel sol-skel-back" />
          <span className="sol-skel sol-skel-page-title" />
        </div>
        <div className="sol-skel-form-wrap">
          <section className="sol-skel-form-section">
            <span className="sol-skel sol-skel-section-title" />
            <span className="sol-skel sol-skel-field" />
            <div className="sol-skel-form-row">
              <span className="sol-skel sol-skel-field" />
              <span className="sol-skel sol-skel-field" />
            </div>
            <span className="sol-skel sol-skel-field" />
            <div className="sol-skel-form-row">
              <span className="sol-skel sol-skel-field" />
              <span className="sol-skel sol-skel-field" />
              <span className="sol-skel sol-skel-field" />
            </div>
            <span className="sol-skel sol-skel-field-tall" />
            <span className="sol-skel sol-skel-field" style={{ inlineSize: '140px' }} />
          </section>
          <section className="sol-skel-form-section">
            <span className="sol-skel sol-skel-section-title" />
            <span className="sol-skel sol-skel-field" />
            <span className="sol-skel sol-skel-field" />
            <span className="sol-skel sol-skel-field" style={{ inlineSize: '160px' }} />
          </section>
        </div>
      </div>
    )
  }

  if (variant === 'metricas') {
    return (
      <div className={`metricas-ia ${className}`.trim()} aria-busy="true" aria-live="polite">
        <span className="sol-skel-sr">{label}</span>
        <div className="sol-skel-metricas-header">
          <div className={rootClass}>
            <span className="sol-skel sol-skel-title" />
            <span className="sol-skel sol-skel-info-line" style={{ marginBlockStart: 12, inlineSize: 'min(420px, 90%)' }} />
          </div>
          <span className="sol-skel sol-skel-btn" />
        </div>
        <div className="sol-skel-metricas-cards">
          {Array.from({ length: 9 }, (_, i) => (
            <span className="sol-skel sol-skel-metrica-card" key={i} />
          ))}
        </div>
        <span className="sol-skel sol-skel-table" />
      </div>
    )
  }

  if (variant === 'relatorio-bar') {
    return (
      <div className={rootClass} aria-busy="true" aria-live="polite" role="status">
        <span className="sol-skel-sr">{label}</span>
        <span className="sol-skel sol-skel-relatorio-bar" />
      </div>
    )
  }

  if (variant === 'relatorio-conteudo') {
    return (
      <div className={rootClass} aria-busy="true" aria-live="polite">
        <span className="sol-skel-sr">{label}</span>
        <div className="sol-skel-relatorio-tabs">
          <span className="sol-skel sol-skel-tab" />
          <span className="sol-skel sol-skel-tab" />
          <span className="sol-skel sol-skel-tab" />
        </div>
        <div style={{ display: 'grid', gap: 10, marginBlockStart: 16 }}>
          <span className="sol-skel sol-skel-paragraph wide" />
          <span className="sol-skel sol-skel-paragraph mid" />
          <span className="sol-skel sol-skel-paragraph wide" />
          <span className="sol-skel sol-skel-paragraph short" />
          <span className="sol-skel sol-skel-paragraph mid" />
          <span className="sol-skel sol-skel-paragraph wide" />
        </div>
      </div>
    )
  }

  return (
    <div className={rootClass} aria-busy="true" aria-live="polite" role="status">
      <span className="sol-skel-sr">{label}</span>
      <span className="sol-skel sol-skel-perfil" />
    </div>
  )
}