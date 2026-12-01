import { useEffect, useMemo } from 'react'
import { ETAPAS_TODAS } from '../../services/gestaoFluxoGrafo'
import {
  aplicarIntencaoTransicao,
  descreverTransicao,
  listarEtapasPermitidas,
  listarSituacoesAlcancaveis,
  type IntencaoTransicao,
} from '../../services/gestaoTransicoes'
import type { Etapa, Ponto, Situacao } from '../../services/gestaoContratos'
import type { StatusPersonalizado } from '../../services/gestaoStatusCatalogo'
import { isFormatoStatusCustom, rotuloStatusProtocolo } from '../../services/gestaoStatusCatalogo'
import { rotuloEtapaDashboard, type GestaoDashboardConfig } from '../../services/gestaoDashboardConfig'

type GestaoTransicaoComposerProps = {
  etapaAtual: Etapa
  statusAtual: Situacao | string
  etapa: Etapa
  status: Situacao | string
  observacao: string
  pontosVinculados: Pick<Ponto, 'id' | 'codigo' | 'resultado'>[]
  statusPersonalizados?: StatusPersonalizado[]
  dashboardConfig?: GestaoDashboardConfig | null
  onEtapaChange: (etapa: Etapa) => void
  onStatusChange: (status: Situacao | string) => void
  onIntencao?: (intencao: IntencaoTransicao) => void
  pontosPendentesHref?: string
  observacaoInputId?: string
  /** Edição de histórico: permite qualquer etapa válida sem aresta do grafo. */
  corrigindoHistorico?: boolean
}

const intencoes: { id: IntencaoTransicao; label: string; hidden?: (etapa: Etapa, status: Situacao | string) => boolean }[] = [
  { id: 'retomar_andamento', label: 'Retomar andamento', hidden: (_, status) => status === 'em_andamento' || status === 'concluido' },
  { id: 'correcao', label: 'Correção', hidden: (_, status) => status === 'em_correcao' },
  { id: 'paralisacao', label: 'Paralisar', hidden: (_, status) => status === 'paralisado' || status === 'concluido' },
  { id: 'avancar_etapa', label: 'Avançar etapa', hidden: (etapa) => etapa === 'concluido' },
  { id: 'concluir', label: 'Concluir', hidden: (etapa) => etapa === 'concluido' },
]

export default function GestaoTransicaoComposer({
  etapaAtual,
  statusAtual,
  etapa,
  status,
  observacao,
  pontosVinculados,
  statusPersonalizados,
  dashboardConfig,
  onEtapaChange,
  onStatusChange,
  onIntencao,
  pontosPendentesHref,
  observacaoInputId = 'gestao-movimentacao-observacao',
  corrigindoHistorico = false,
}: GestaoTransicaoComposerProps) {
  const opcoesTransicao = corrigindoHistorico ? { corrigindoHistorico: true as const } : {}
  const rotulo = (valor: string) => rotuloStatusProtocolo(valor, statusPersonalizados)
  const rotuloEtapa = (valor: Etapa) => rotuloEtapaDashboard(valor, dashboardConfig)
  const classeStatus = (valor: string) =>
    isFormatoStatusCustom(valor) ? 'gestao-status gestao-status-custom' : `gestao-status gestao-status-${valor}`

  const descricao = useMemo(
    () => descreverTransicao(etapaAtual, statusAtual, etapa, status, observacao, pontosVinculados, statusPersonalizados ?? [], opcoesTransicao),
    [etapa, etapaAtual, observacao, opcoesTransicao, pontosVinculados, status, statusAtual, statusPersonalizados],
  )
  const etapasPermitidas = useMemo(
    () => (corrigindoHistorico ? [...ETAPAS_TODAS] : listarEtapasPermitidas(etapaAtual)),
    [corrigindoHistorico, etapaAtual],
  )
  const situacoesAlcancaveis = useMemo(
    () => listarSituacoesAlcancaveis(etapaAtual, statusAtual, etapa, observacao, pontosVinculados, statusPersonalizados ?? [], opcoesTransicao),
    [etapa, etapaAtual, observacao, opcoesTransicao, pontosVinculados, statusAtual, statusPersonalizados],
  )

  useEffect(() => {
    const presente = situacoesAlcancaveis.some((item) => item.situacao === status)
    if (corrigindoHistorico) {
      const permitido = situacoesAlcancaveis.find((item) => item.situacao === status && item.disponivel)
      if (permitido) return
    } else if (status === statusAtual && presente) return
    const atual = situacoesAlcancaveis.find((item) => item.situacao === status && item.disponivel)
    if (atual) return
    const fallback = situacoesAlcancaveis.find((item) => item.disponivel) ?? situacoesAlcancaveis[0]
    if (fallback && fallback.situacao !== status) onStatusChange(fallback.situacao)
  }, [corrigindoHistorico, etapa, onStatusChange, situacoesAlcancaveis, status, statusAtual])

  useEffect(() => {
    if (descricao.requerObservacao && !observacao.trim()) {
      document.getElementById(observacaoInputId)?.focus()
    }
  }, [descricao.requerObservacao, etapa, observacao, observacaoInputId, status])

  const aplicarIntencao = (intencao: IntencaoTransicao) => {
    const next = aplicarIntencaoTransicao(intencao, etapaAtual, statusAtual)
    onEtapaChange(next.etapa)
    onStatusChange(next.status)
    onIntencao?.(intencao)
    if (intencao === 'correcao' || intencao === 'paralisacao') {
      requestAnimationFrame(() => document.getElementById(observacaoInputId)?.focus())
    }
  }

  return (
    <div className={`gestao-transicao-composer ${descricao.valido ? 'is-valid' : 'is-invalid'}`}>
      <div className="gestao-transicao-intencoes" role="group" aria-label="Intenção da movimentação">
        {!corrigindoHistorico &&
          intencoes
          .filter((item) => !item.hidden?.(etapaAtual, statusAtual))
          .map((item) => (
            <button key={item.id} type="button" className="gestao-chip-intencao" onClick={() => aplicarIntencao(item.id)}>
              {item.label}
            </button>
          ))}
      </div>
      <div className="gestao-transicao-diff" aria-live="polite">
        <div>
          <span className="gestao-eyebrow">De</span>
          <span className={classeStatus(descricao.de.status)}>{rotulo(descricao.de.status)}</span>
          <small>{rotuloEtapa(descricao.de.etapa)}</small>
        </div>
        <span className="gestao-transicao-arrow" aria-hidden="true">
          →
        </span>
        <div>
          <span className="gestao-eyebrow">Para</span>
          <span className={classeStatus(descricao.para.status)}>{rotulo(descricao.para.status)}</span>
          <small>{rotuloEtapa(descricao.para.etapa)}</small>
        </div>
      </div>
      <div className="gestao-transicao-fields">
        <label>
          Etapa
          <select name="etapa" value={etapa} onChange={(event) => onEtapaChange(event.target.value as Etapa)}>
            {etapasPermitidas.map((item) => (
              <option value={item} key={item}>
                {rotuloEtapa(item)}
              </option>
            ))}
          </select>
        </label>
        <label>
          Situação
          <select name="status" value={status} onChange={(event) => onStatusChange(event.target.value)}>
            {situacoesAlcancaveis.map((entry) => (
              <option value={entry.situacao} key={entry.situacao} disabled={!entry.disponivel} title={entry.motivo ?? undefined}>
                {rotulo(entry.situacao)}
              </option>
            ))}
          </select>
        </label>
      </div>
      {descricao.para.etapa === 'concluido' && descricao.pontosSemResultado > 0 ? (
        <p className="gestao-error gestao-transicao-feedback" role="alert">
          Conclusão bloqueada: {descricao.pontosSemResultado} ponto(s) sem resultado operacional.
          {pontosPendentesHref && (
            <>
              {' '}
              <a href={pontosPendentesHref}>Ver pontos vinculados</a>
            </>
          )}
        </p>
      ) : descricao.erro ? (
        <p className="gestao-error gestao-transicao-feedback" role="alert">
          {descricao.erro}
        </p>
      ) : (
        <p className="gestao-transition-preview gestao-transicao-feedback" role="status">
          Transição permitida para registrar no histórico.
        </p>
      )}
    </div>
  )
}
