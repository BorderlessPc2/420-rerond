import PontoIconBar from './PontoIconBar'
import type { PontoPainelTab } from './pontoPainelTypes'
import { pontoStatus, type Ponto, type Protocolo } from '../../services/gestaoContratos'
import { nomeGestao } from '../../views/gestaoUi'
import { getPontoDetailSummary } from '../../views/gestaoMapaHelpers'
import { resumoCoordenadasPonto } from '../../utils/gestaoCoordenadas'

type MapaPontoFichaProps = {
  contratoId: string
  ponto: Ponto
  protocolo?: Protocolo
  onOpenPainel: (tab: PontoPainelTab) => void
  onClose: () => void
}

export default function MapaPontoFicha({ contratoId, ponto, protocolo, onOpenPainel, onClose }: MapaPontoFichaProps) {
  const resumo = getPontoDetailSummary(ponto, protocolo)
  const coordenadas = resumoCoordenadasPonto(ponto.latitude, ponto.longitude, ponto.precisao)
  const situacao = pontoStatus(ponto, protocolo)
  return (
    <div className="gestao-map-modal">
      <div className="gestao-map-modal-head">
        <div>
          <span className="gestao-eyebrow">Ponto selecionado</span>
          <h3>{ponto.codigo}</h3>
          <p>{resumo.local}</p>
        </div>
        <button type="button" className="gestao-map-inspector-close" onClick={onClose} aria-label="Fechar ficha do ponto">
          Fechar
        </button>
      </div>
      <div className="gestao-point-detail-grid">
        <div>
          <span>Classificação</span>
          <strong>{resumo.classificacao}</strong>
        </div>
        <div>
          <span>Protocolo</span>
          <strong>{resumo.protocolo}</strong>
        </div>
        {!coordenadas.pendente ? (
          <>
            <div>
              <span>Latitude / longitude</span>
              <strong>{coordenadas.decimal}</strong>
            </div>
            <div>
              <span>Graus (GMS)</span>
              <strong>{coordenadas.graus}</strong>
            </div>
            {coordenadas.precisao ? (
              <div>
                <span>Precisão</span>
                <strong>{coordenadas.precisao}</strong>
              </div>
            ) : null}
          </>
        ) : (
          <div>
            <span>Localização</span>
            <strong>Coordenadas pendentes</strong>
          </div>
        )}
      </div>
      <div className="gestao-map-modal-status">
        <span className="gestao-status">{nomeGestao(situacao.valor)}</span>
        {situacao.herdado && ponto.protocoloId ? <small> · protocolo</small> : null}
      </div>
      <PontoIconBar contratoId={contratoId} ponto={ponto} protocolo={protocolo} mapaAtual onOpenPainel={onOpenPainel} />
      <p className="gestao-ponto-painel-hint">
        <small>Use os ícones para editar dados, situação, prazos ou vínculo no mesmo painel da aba Pontos.</small>
      </p>
    </div>
  )
}