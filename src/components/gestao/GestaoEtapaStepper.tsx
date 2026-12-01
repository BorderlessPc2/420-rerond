import { progressoEtapa, type Etapa, type Situacao } from '../../services/gestaoContratos'
import { rotuloEtapaDashboard } from '../../services/gestaoDashboardConfig'
import type { GestaoDashboardConfig } from '../../services/gestaoDashboardConfig'
import { ETAPAS_RAMO, ETAPAS_STEPPER_LINHA } from '../../services/gestaoFluxoGrafo'

type GestaoEtapaStepperProps = {
  etapa: Etapa
  status: Situacao | string
  pulse?: boolean
  dashboardConfig?: GestaoDashboardConfig | null
}

const situacaoRingClass = (status: Situacao | string) => {
  if (status === 'concluido' || status === 'aprovado_concessionaria') return 'gestao-stepper-ring-success'
  if (status === 'em_correcao' || status === 'paralisado') return 'gestao-stepper-ring-danger'
  if (status === 'em_analise' || status === 'aguardando_terceiros') return 'gestao-stepper-ring-warning'
  return 'gestao-stepper-ring-progress'
}

export default function GestaoEtapaStepper({ etapa, status, pulse, dashboardConfig }: GestaoEtapaStepperProps) {
  const progresso = progressoEtapa(etapa)
  const rotuloEtapa = (valor: Etapa) => rotuloEtapaDashboard(valor, dashboardConfig)
  const emRamo = ETAPAS_RAMO.includes(etapa)
  return (
    <div className={`gestao-etapa-stepper ${pulse ? 'is-pulse' : ''}`} aria-label={`Etapa ${rotuloEtapa(etapa)} de ${ETAPAS_STEPPER_LINHA.length}`}>
      {emRamo && (
        <p className="gestao-stepper-branch" role="status">
          Ramo atual: <strong>{rotuloEtapa(etapa)}</strong>
        </p>
      )}
      <div className="gestao-stage-track">
        <span style={{ inlineSize: `${((progresso.indice + 0.5) / progresso.total) * 100}%` }} />
      </div>
      <ol className="gestao-stepper-nodes">
        {ETAPAS_STEPPER_LINHA.map((item, index) => {
          const done = index <= progresso.indice
          const current = item === etapa || (emRamo && index === progresso.indice)
          return (
            <li key={item} className={`gestao-stepper-node ${done ? 'is-done' : ''} ${current ? 'is-current' : ''}`}>
              <span className={`gestao-stepper-dot ${current ? situacaoRingClass(status) : ''}`} aria-hidden="true" />
              <span className="gestao-stepper-label">{rotuloEtapa(item)}</span>
            </li>
          )
        })}
      </ol>
    </div>
  )
}
