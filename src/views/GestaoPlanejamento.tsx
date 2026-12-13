import { useMemo, useState } from 'react'
import { useOutletContext, useParams } from 'react-router-dom'
import { atualizarPlanejamento, atualizarPlanejamentoPonto, pontoStatus, type Ponto } from '../services/gestaoContratos'
import PontoIconBar from '../components/gestao/PontoIconBar'
import GestaoLoadingSkeleton from '../components/gestao/GestaoLoadingSkeleton'
import PontoPainelModal from '../components/gestao/PontoPainelModal'
import type { PontoPainelTab } from '../components/gestao/pontoPainelTypes'
import type { GestaoContext } from './GestaoContratoDetalhe'
import { nomeGestao } from './gestaoUi'
import { gestaoSaveFeedback, type GestaoSaveState } from '../utils/gestaoSaveFeedback'
import InputDataGestao from '../components/gestao/InputDataGestao'

export default function GestaoPlanejamento() {
  const { contratoId = '' } = useParams()
  const { protocolos, pontos, loading, refresh } = useOutletContext<GestaoContext>()
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [savingId, setSavingId] = useState('')
  const [saveStates, setSaveStates] = useState<Record<string, GestaoSaveState | undefined>>({})
  const [painel, setPainel] = useState<{ ponto: Ponto; tab: PontoPainelTab } | null>(null)
  const [busca, setBusca] = useState('')
  const termo = busca.trim().toLocaleLowerCase('pt-BR')
  const protocolosLista = useMemo(
    () => (termo ? protocolos.filter((item) => `${item.titulo} ${item.rodovia} ${item.concessionaria}`.toLocaleLowerCase('pt-BR').includes(termo)) : protocolos),
    [protocolos, termo],
  )
  const pontosLista = useMemo(
    () => (termo ? pontos.filter((item) => `${item.codigo} ${item.rodovia} ${item.km}`.toLocaleLowerCase('pt-BR').includes(termo)) : pontos),
    [pontos, termo],
  )
  const painelPonto = painel ? pontos.find((item) => item.id === painel.ponto.id) ?? painel.ponto : null

  const openPainel = (ponto: Ponto, tab: PontoPainelTab) => {
    setPainel({ ponto, tab })
    setError('')
  }

  const save = async (unit: 'protocolo' | 'ponto', id: string, event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (savingId) return
    const data = new FormData(event.currentTarget)
    const previsto = String(data.get('previsto') ?? '')
    const realizado = String(data.get('realizado') ?? '')
    setSavingId(id)
    setSaveStates((states) => ({ ...states, [id]: undefined }))
    try {
      if (unit === 'protocolo') await atualizarPlanejamento(contratoId, id, previsto, realizado)
      else await atualizarPlanejamentoPonto(contratoId, id, previsto, realizado)
      await refresh()
      setError('')
      setNotice('')
      setSaveStates((states) => ({ ...states, [id]: 'success' }))
    } catch {
      setError('')
      setNotice('')
      setSaveStates((states) => ({ ...states, [id]: 'error' }))
    } finally {
      setSavingId('')
    }
  }

  if (loading) return <GestaoLoadingSkeleton variant="planejamento" label="Carregando planejamento" />

  return (
    <section>
      <div className="gestao-section-head">
        <div>
          <h2>Planejamento</h2>
          <p>Grave a previsão e a realização. Use os ícones do ponto para situação e demais dados.</p>
        </div>
        <label className="gestao-contracts-search">
          Buscar
          <input type="search" value={busca} placeholder="Protocolo ou código do ponto" onChange={(event) => setBusca(event.target.value)} />
        </label>
      </div>
      {error && <p className="gestao-error" role="alert">{error}</p>}
      {notice && <p className="gestao-success" role="status">{notice}</p>}

      <PontoPainelModal
        open={Boolean(painelPonto)}
        contratoId={contratoId}
        ponto={painelPonto}
        protocolos={protocolos}
        initialTab={painel?.tab ?? 'planejamento'}
        onClose={() => setPainel(null)}
        refresh={refresh}
        onNotice={(message) => { setNotice(message); setError('') }}
        onError={(message) => { if (message) setError(message) }}
      />

      <h3>
        Protocolos <span className="gestao-count">{protocolosLista.length}</span>
      </h3>
      {protocolosLista.length ? (
        <ul className="gestao-planning-list">
          {protocolosLista.map((item) => (
            <li key={item.id}>
              <div>
                <strong>{item.titulo}</strong>
                <small>
                  {item.rodovia} · {item.concessionaria}
                </small>
              </div>
              <form className="gestao-form" onSubmit={(e) => void save('protocolo', item.id, e)}>
                <label>
                  Previsto
                  <InputDataGestao name="previsto" defaultValue={item.previsao ?? ''} key={`${item.id}-p-${item.previsao}`} />
                </label>
                <label>
                  Realizado
                  <InputDataGestao name="realizado" defaultValue={item.realizadoEm ?? ''} key={`${item.id}-r-${item.realizadoEm}`} />
                </label>
                <button type="submit" className={`gestao-save-button${saveStates[item.id] ? ` gestao-save-button-${saveStates[item.id]}` : ''}`} disabled={savingId === item.id}>{savingId === item.id ? 'Salvando…' : saveStates[item.id] ? gestaoSaveFeedback(saveStates[item.id]!, 'protocolo').label : 'Salvar protocolo'}</button>
                {saveStates[item.id] && <p className={`gestao-save-feedback gestao-save-feedback-${saveStates[item.id]}`} role={saveStates[item.id] === 'error' ? 'alert' : 'status'}>{saveStates[item.id] === 'success' ? '✓ Prazo do protocolo salvo.' : '× Não foi possível salvar protocolo. Tente novamente.'}</p>}
              </form>
            </li>
          ))}
        </ul>
      ) : (
        <p className="gestao-empty">{termo ? `Nenhum resultado para “${busca.trim()}”.` : 'Nenhum protocolo neste recorte.'}</p>
      )}

      <h3>
        Pontos <span className="gestao-count">{pontosLista.length}</span>
      </h3>
      {pontosLista.length ? (
        <ul className="gestao-planning-list">
          {pontosLista.map((item) => {
            const proc = protocolos.find((p) => p.id === item.protocoloId)
            const situacao = pontoStatus(item, proc)
            return (
              <li key={item.id}>
                <div className="gestao-point-row-meta">
                  <strong>{item.codigo}</strong>
                  <small>
                    {item.estado} · {item.rodovia} km {item.km}
                  </small>
                  <span className={`gestao-status gestao-point-status-pill${item.resultado ? ' gestao-point-status-pill-ok' : ''}`}>
                    {nomeGestao(situacao.valor)}
                  </span>
                </div>
                <div className="gestao-point-row-aside">
                  <PontoIconBar contratoId={contratoId} ponto={item} protocolo={proc} onOpenPainel={(tab) => openPainel(item, tab)} />
                </div>
                <form className="gestao-form gestao-planning-inline" onSubmit={(e) => void save('ponto', item.id, e)}>
                  <label>
                    Previsto
                    <InputDataGestao name="previsto" defaultValue={item.previsao ?? ''} key={`${item.id}-p-${item.previsao}`} />
                  </label>
                  <label>
                    Realizado
                    <InputDataGestao name="realizado" defaultValue={item.realizadoEm ?? ''} key={`${item.id}-r-${item.realizadoEm}`} />
                  </label>
                  <button type="submit" className={`gestao-save-button${saveStates[item.id] ? ` gestao-save-button-${saveStates[item.id]}` : ''}`} disabled={savingId === item.id}>{savingId === item.id ? 'Salvando…' : saveStates[item.id] ? gestaoSaveFeedback(saveStates[item.id]!, 'ponto').label : 'Salvar datas'}</button>
                {saveStates[item.id] && <p className={`gestao-save-feedback gestao-save-feedback-${saveStates[item.id]}`} role={saveStates[item.id] === 'error' ? 'alert' : 'status'}>{saveStates[item.id] === 'success' ? '✓ Datas do ponto salvas.' : '× Não foi possível salvar ponto. Tente novamente.'}</p>}
                </form>
              </li>
            )
          })}
        </ul>
      ) : (
        <p className="gestao-empty">{termo ? `Nenhum resultado para “${busca.trim()}”.` : 'Nenhum ponto neste recorte.'}</p>
      )}
    </section>
  )
}
