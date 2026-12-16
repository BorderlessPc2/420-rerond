export type FluxoStep = {
  id: string
  label: string
}

type Props = {
  steps: FluxoStep[]
  currentId: string
  onSelect: (id: string) => void
}

export default function SolicitacaoFluxoStepper({ steps, currentId, onSelect }: Props) {
  const currentIndex = steps.findIndex((step) => step.id === currentId)
  return (
    <div className="fluxo-stepper" role="tablist" aria-label="Etapas da solicitação">
      {steps.map((step, index) => {
        const done = index < currentIndex
        const active = step.id === currentId
        return (
          <button
            key={step.id}
            type="button"
            role="tab"
            aria-selected={active}
            className={`fluxo-step${active ? ' is-active' : ''}${done ? ' is-done' : ''}`}
            onClick={() => onSelect(step.id)}
          >
            <b>{done ? '✓' : index + 1}</b>
            {step.label}
          </button>
        )
      })}
    </div>
  )
}
