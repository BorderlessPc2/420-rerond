import { useEffect, useId, useMemo, useState } from 'react'
import {
  atualizarPonto,
  atualizarPontoCompleto,
  atualizarPlanejamentoPonto,
  excluirPonto,
  vincularPontoProtocolo,
  pontoStatus,
  type Ponto,
  type Protocolo,
} from '../../services/gestaoContratos'
import { podeEscrever } from '../../config/platformAcesso'
import { usePlatformMember } from '../../auth/PlatformMemberProvider'
import type { PontoInput } from '../../services/gestaoValidacao'
import ModalGestao from './ModalGestao'
import InputDataGestao from './InputDataGestao'
import { getPontoDetailSummary, getPontoStatusOptions } from '../../views/gestaoMapaHelpers'
import { nomeGestao } from '../../views/gestaoUi'
import GestaoEtapaStepper from './GestaoEtapaStepper'
import type { PontoPainelTab } from './pontoPainelTypes'
import { resumoCoordenadasPonto } from '../../utils/gestaoCoordenadas'
import SelectDropdown from '../ui/selectDropdown'

function SaveButton({ saving, state, label, disabled = false }: { saving: boolean; state?: 'success' | 'error'; label: string; disabled?: boolean }) {
  return <button type="submit" className={`gestao-save-button${state ? ` gestao-save-button-${state}` : ''}`} disabled={disabled || saving}>{saving ? 'Salvando…' : state === 'success' ? '✓ Salvo' : state === 'error' ? '× Não salvou' : label}</button>
}

function SaveFeedback({ state, message }: { state?: 'success' | 'error'; message: string }) {
  return state ? <p className={`gestao-save-feedback gestao-save-feedback-${state}`} role={state === 'error' ? 'alert' : 'status'}>{message}</p> : null
}

type PontoPainelModalProps = {
  open: boolean
  contratoId: string
  ponto: Ponto | null
  protocolos: Protocolo[]
  initialTab?: PontoPainelTab
  onClose: () => void
  refresh: () => Promise<void>
  onNotice?: (message: string) => void
  onError?: (message: string) => void
}

const TABS: { id: PontoPainelTab; label: string }[] = [
  { id: 'dados', label: 'Dados' },
  { id: 'situacao', label: 'Situação' },
  { id: 'planejamento', label: 'Planejamento' },
  { id: 'vinculo', label: 'Vínculo' },
]

export default function PontoPainelModal({
  open,
  contratoId,
  ponto,
  protocolos,
  initialTab = 'dados',
  onClose,
  refresh,
  onNotice,
  onError,
}: PontoPainelModalProps) {
  const { membro, legadoSemPerfil } = usePlatformMember()
  const podeExcluir = legadoSemPerfil || podeEscrever(membro)
  const modalTitleId = useId()
  const [tab, setTab] = useState<PontoPainelTab>(initialTab)
  const [saving, setSaving] = useState(false)
  const [saveState, setSaveState] = useState<'success' | 'error' | undefined>()
  const [feedback, setFeedback] = useState('')
  const [confirmandoExclusao, setConfirmandoExclusao] = useState(false)

  const [editCodigo, setEditCodigo] = useState('')
  const [editEstado, setEditEstado] = useState('')
  const [editKm, setEditKm] = useState('')
  const [editTipo, setEditTipo] = useState<Ponto['tipo']>('nova_implantacao')
  const [editLatitude, setEditLatitude] = useState('')
  const [editLongitude, setEditLongitude] = useState('')
  const [editPrecisao, setEditPrecisao] = useState<Ponto['precisao']>('confirmada')
  const [resultado, setResultado] = useState<Ponto['resultado'] | ''>('')
  const [previsao, setPrevisao] = useState('')
  const [realizadoEm, setRealizadoEm] = useState('')
  const [vinculoId, setVinculoId] = useState('')

  const protocolo = ponto?.protocoloId ? protocolos.find((item) => item.id === ponto.protocoloId) : undefined

  useEffect(() => {
    if (!open || !ponto) return
    setTab(initialTab)
    setSaveState(undefined)
    setFeedback('')
    setEditCodigo(ponto.codigo)
    setEditEstado(ponto.estado)
    setEditKm(ponto.km)
    setEditTipo(ponto.tipo)
    setEditLatitude(Number.isFinite(ponto.latitude) ? String(ponto.latitude) : '')
    setEditLongitude(Number.isFinite(ponto.longitude) ? String(ponto.longitude) : '')
    setEditPrecisao(ponto.precisao ?? 'confirmada')
    setResultado(ponto.resultado ?? '')
    setPrevisao(ponto.previsao ?? '')
    setRealizadoEm(ponto.realizadoEm ?? '')
    setVinculoId(ponto.protocoloId ?? '')
    setConfirmandoExclusao(false)
  }, [open, ponto, initialTab])

  const previewCoordenadas = useMemo(() => {
    const lat = editLatitude.trim() ? Number(editLatitude) : Number.NaN
    const lon = editLongitude.trim() ? Number(editLongitude) : Number.NaN
    return resumoCoordenadasPonto(lat, lon, editPrecisao)
  }, [editLatitude, editLongitude, editPrecisao])

  if (!ponto) return null

  const situacao = pontoStatus(ponto, protocolo)
  const resumo = getPontoDetailSummary(ponto, protocolo)

  const fail = (err: unknown) => {
    const message = err instanceof Error ? err.message : 'Erro ao salvar ponto.'
    setSaveState('error')
    setFeedback(message)
    onError?.(message)
  }

  const beginSave = () => {
    setSaveState(undefined)
    setSaving(true)
  }

  const finishSave = (message: string) => {
    setSaveState('success')
    setFeedback(message)
    onNotice?.(message)
    onError?.('')
  }

  const removerPonto = async () => {
    beginSave()
    try {
      await excluirPonto(contratoId, ponto.id)
      await refresh()
      finishSave(`Ponto ${ponto.codigo} excluído.`)
      onClose()
    } catch (err) {
      fail(err)
    } finally {
      setSaving(false)
      setConfirmandoExclusao(false)
    }
  }

  const saveDados = async (event: React.FormEvent) => {
    event.preventDefault()
    if (Boolean(editLatitude) !== Boolean(editLongitude)) {
      onError?.('Informe latitude e longitude juntas.')
      return
    }
    const input: PontoInput = {
      codigo: editCodigo,
      estado: editEstado,
      km: editKm,
      tipo: editTipo,
      concessionaria: ponto.concessionaria,
      rodovia: ponto.rodovia,
      previsao,
      realizadoEm,
      ...(editLatitude && editLongitude
        ? { latitude: Number(editLatitude), longitude: Number(editLongitude), precisao: editPrecisao }
        : {}),
    }
    beginSave()
    try {
      await atualizarPontoCompleto(contratoId, ponto.id, input)
      await refresh()
      finishSave(`Ponto ${input.codigo} atualizado.`)
    } catch (err) {
      fail(err)
    } finally {
      setSaving(false)
    }
  }

  const saveSituacao = async (event: React.FormEvent) => {
    event.preventDefault()
    beginSave()
    try {
      const patch = resultado
        ? { resultado: resultado as Ponto['resultado'] }
        : { resultado: undefined as undefined }
      await atualizarPonto(contratoId, ponto.id, patch)
      await refresh()
      finishSave(`Situação de ${ponto.codigo} atualizada.`)
    } catch (err) {
      fail(err)
    } finally {
      setSaving(false)
    }
  }

  const savePlanejamento = async (event: React.FormEvent) => {
    event.preventDefault()
    beginSave()
    try {
      await atualizarPlanejamentoPonto(contratoId, ponto.id, previsao, realizadoEm)
      await refresh()
      finishSave(`Planejamento de ${ponto.codigo} salvo.`)
    } catch (err) {
      fail(err)
    } finally {
      setSaving(false)
    }
  }

  const saveVinculo = async (event: React.FormEvent) => {
    event.preventDefault()
    if (!vinculoId) {
      onError?.('Selecione um protocolo.')
      return
    }
    beginSave()
    try {
      await vincularPontoProtocolo(contratoId, ponto.id, vinculoId)
      await refresh()
      finishSave(`Ponto ${ponto.codigo} vinculado.`)
    } catch (err) {
      fail(err)
    } finally {
      setSaving(false)
    }
  }

  return (
    <ModalGestao
      open={open}
      title={ponto.codigo}
      description={`${resumo.local} · ${resumo.classificacao}${protocolo ? ` · ${protocolo.titulo}` : ''}`}
      labelledBy={modalTitleId}
      onClose={onClose}
    >
      <div className="gestao-ponto-painel">
        <p className="gestao-ponto-painel-status">
          <span className="gestao-status">{nomeGestao(situacao.valor)}</span>
          {situacao.herdado && ponto.protocoloId ? <small> · herdado do protocolo</small> : null}
        </p>
        {protocolo && (
          <section className="gestao-ponto-planejamento" aria-label="Fases do planejamento do protocolo">
            <div className="gestao-ponto-planejamento-head">
              <div>
                <span className="gestao-eyebrow">Planejamento do protocolo</span>
                <strong>{nomeGestao(protocolo.etapa)}</strong>
              </div>
              <small>Etapa herdada do protocolo</small>
            </div>
            <GestaoEtapaStepper etapa={protocolo.etapa} status={protocolo.status} />
          </section>
        )}
        <div className="gestao-ponto-painel-tabs" role="tablist" aria-label="Seções do ponto">
          {TABS.map((item) => (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={tab === item.id}
              className={tab === item.id ? 'is-active' : ''}
              onClick={() => setTab(item.id)}
            >
              {item.label}
            </button>
          ))}
        </div>

        {tab === 'dados' && (
          <form className="gestao-form gestao-form-grid" role="tabpanel" onSubmit={(event) => void saveDados(event)}>
            <label>
              Código
              <input name="codigo" required value={editCodigo} onChange={(e) => setEditCodigo(e.target.value)} />
            </label>
            <label>
              Estado
              <input name="estado" required value={editEstado} onChange={(e) => setEditEstado(e.target.value)} />
            </label>
            <label>
              Quilômetro
              <input name="km" required value={editKm} onChange={(e) => setEditKm(e.target.value)} />
            </label>
            <SelectDropdown
              id="gestao-painel-tipo"
              label="Classificação"
              value={editTipo}
              onChange={(value) => setEditTipo(value as Ponto['tipo'])}
              options={[
                { value: 'nova_implantacao', label: 'Nova implantação' },
                { value: 'regularizacao', label: 'Regularização' },
              ]}
            />
            <label>
              Latitude (° decimal)
              <input name="latitude" type="number" step="any" value={editLatitude} onChange={(e) => setEditLatitude(e.target.value)} />
            </label>
            <label>
              Longitude (° decimal)
              <input name="longitude" type="number" step="any" value={editLongitude} onChange={(e) => setEditLongitude(e.target.value)} />
            </label>
            {!previewCoordenadas.pendente ? (
              <p className="gestao-coordenadas-preview gestao-ponto-painel-hint">
                <small>
                  <strong>Decimal:</strong> {previewCoordenadas.decimal}
                  <br />
                  <strong>Graus (GMS):</strong> {previewCoordenadas.graus}
                </small>
              </p>
            ) : null}
            <SelectDropdown
              id="gestao-painel-precisao"
              label="Precisão"
              value={editPrecisao ?? 'confirmada'}
              onChange={(value) => setEditPrecisao(value as Ponto['precisao'])}
              options={[
                { value: 'confirmada', label: 'Confirmada' },
                { value: 'aproximada', label: 'Aproximada' },
              ]}
            />
            {ponto.protocoloId && (
              <p className="gestao-ponto-painel-hint">
                <small>Este ponto permanece em {ponto.concessionaria} · {ponto.rodovia}. O vínculo aceita rodovia diferente da do protocolo.</small>
              </p>
            )}
            <div className="gestao-form-footer">
              <button type="button" className="gestao-button-secondary" onClick={onClose}>Fechar</button>
              <SaveButton saving={saving} state={saveState} label="Salvar dados" />
            </div>
            {podeExcluir ? (
              confirmandoExclusao ? (
                <div className="gestao-delete-confirm">
                  <p>Excluir o ponto <strong>{ponto.codigo}</strong>? Esta exclusão não pode ser desfeita.</p>
                  <div className="gestao-form-footer">
                    <button type="button" className="gestao-button-secondary" onClick={() => setConfirmandoExclusao(false)} disabled={saving}>
                      Cancelar
                    </button>
                    <button type="button" className="gestao-danger-button" onClick={() => void removerPonto()} disabled={saving}>
                      {saving ? 'Excluindo…' : 'Excluir ponto'}
                    </button>
                  </div>
                </div>
              ) : (
                <button type="button" className="gestao-button-secondary gestao-list-delete" onClick={() => setConfirmandoExclusao(true)} disabled={saving}>
                  Excluir ponto
                </button>
              )
            ) : null}
            <SaveFeedback state={saveState} message={feedback} />
          </form>
        )}

        {tab === 'situacao' && (
          <form className="gestao-form" role="tabpanel" onSubmit={(event) => void saveSituacao(event)}>
            <SelectDropdown
              id="gestao-painel-resultado"
              label="Resultado operacional"
              value={resultado ?? ''}
              onChange={(value) => setResultado((value || '') as Ponto['resultado'] | '')}
              options={getPontoStatusOptions(ponto).map((option) => ({
                value: option.value ?? '',
                label: option.label,
              }))}
            />
            <p className="gestao-ponto-painel-hint">
              <small>Vazio = exibição herdada do status do protocolo ({nomeGestao(protocolo?.status ?? 'nao_iniciado')}).</small>
            </p>
            <div className="gestao-form-footer">
              <button type="button" className="gestao-button-secondary" onClick={onClose}>
                Cancelar
              </button>
              <SaveButton saving={saving} state={saveState} label="Salvar situação" />
            </div>
            <SaveFeedback state={saveState} message={feedback} />
          </form>
        )}

        {tab === 'planejamento' && (
          <form className="gestao-form gestao-form-grid" role="tabpanel" onSubmit={(event) => void savePlanejamento(event)}>
            <label>
              Previsto
              <InputDataGestao value={previsao} onChange={setPrevisao} />
            </label>
            <label>
              Realizado
              <InputDataGestao value={realizadoEm} onChange={setRealizadoEm} />
            </label>
            <div className="gestao-form-footer">
              <button type="button" className="gestao-button-secondary" onClick={onClose}>
                Cancelar
              </button>
              <SaveButton saving={saving} state={saveState} label="Salvar planejamento" />
            </div>
            <SaveFeedback state={saveState} message={feedback} />
          </form>
        )}

        {tab === 'vinculo' && (
          <form className="gestao-form" role="tabpanel" onSubmit={(event) => void saveVinculo(event)}>
            {ponto.protocoloId ? (
              <p>
                Vinculado a <strong>{protocolo?.titulo ?? ponto.protocoloId}</strong> · {ponto.concessionaria} · {ponto.rodovia}
              </p>
            ) : (
              <p>Nenhum protocolo vinculado.</p>
            )}
            <p className="gestao-ponto-painel-hint"><small>O ponto pode ficar em outra rodovia ou concessionária. O vínculo não altera esses dados.</small></p>
            <SelectDropdown
              id="gestao-painel-vinculo"
              label="Protocolo"
              value={vinculoId}
              onChange={setVinculoId}
              options={[
                { value: '', label: 'Selecionar protocolo' },
                ...protocolos.map((item) => ({
                  value: item.id,
                  label: `${item.titulo} · ${item.rodovia}`,
                })),
              ]}
            />
            <div className="gestao-form-footer">
              <button type="button" className="gestao-button-secondary" onClick={onClose}>
                Cancelar
              </button>
              <SaveButton saving={saving} state={saveState} label={ponto.protocoloId ? 'Alterar vínculo' : 'Vincular'} disabled={saving || !vinculoId || vinculoId === ponto.protocoloId} />
            </div>
            <SaveFeedback state={saveState} message={feedback} />
          </form>
        )}

      </div>
    </ModalGestao>
  )
}
