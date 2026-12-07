import { describe, expect, it } from 'vitest'
import {
  listaItemRelevanteIgual,
  patchListaItemJob,
  podeMostrarRelatorio,
  type SolicitacaoListaItem,
} from './solicitacaoLista'

const base: SolicitacaoListaItem = {
  id: '1',
  titulo: 'PIT teste',
  tipoObra: 'pit',
  localizacao: 'SP',
  status: 'em_analise',
  temRelatorio: false,
  analisadoPorIA: false,
}

describe('podeMostrarRelatorio', () => {
  it('libera por flag, versão ou job completed', () => {
    expect(podeMostrarRelatorio(base)).toBe(false)
    expect(podeMostrarRelatorio({ ...base, analisadoPorIA: true })).toBe(true)
    expect(podeMostrarRelatorio({ ...base, analiseVersaoAtual: 2 })).toBe(true)
    expect(podeMostrarRelatorio({ ...base, analiseJobStatus: 'completed' })).toBe(true)
  })
})

describe('patchListaItemJob', () => {
  it('limpa activeAnaliseJobId no terminal e marca relatório no complete', () => {
    const patched = patchListaItemJob(
      { ...base, activeAnaliseJobId: 'job-1' },
      { id: 'job-1', state: 'completed', progress: 100 },
    )
    expect(patched.activeAnaliseJobId).toBeNull()
    expect(patched.analisadoPorIA).toBe(true)
    expect(patched.temRelatorio).toBe(true)
  })

  it('detecta igualdade relevante', () => {
    const a = patchListaItemJob(base, { id: 'j', state: 'analyzing', progress: 40 })
    const b = patchListaItemJob(base, { id: 'j', state: 'analyzing', progress: 40 })
    expect(listaItemRelevanteIgual(a, b)).toBe(true)
    expect(listaItemRelevanteIgual(a, { ...b, analiseJobProgress: 41 })).toBe(false)
  })
})
