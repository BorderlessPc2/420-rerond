import { describe, expect, it } from 'vitest'
import { ehReinicio, listarDestinosEtapa, progressoEtapaFluxo, transicaoPermitida } from './gestaoFluxoGrafo'

describe('gestaoFluxoGrafo', () => {
  it('marca reinício para elaboração', () => {
    expect(ehReinicio('reorganizacao_cronograma', 'elaboracao')).toBe(true)
    expect(ehReinicio('fase_2_correcao', 'elaboracao')).toBe(true)
    expect(ehReinicio('fase_1_correcao', 'aguardando_concessionaria')).toBe(false)
  })

  it('permite reentrada na análise da Fase I', () => {
    expect(transicaoPermitida('fase_1_correcao', 'aguardando_concessionaria')).toBe(true)
    expect(transicaoPermitida('fase_2_correcao', 'fase_2')).toBe(true)
  })

  it('recua o stepper após reinício', () => {
    const antes = progressoEtapaFluxo('fase_2')
    const depois = progressoEtapaFluxo('elaboracao')
    expect(depois.indice).toBeLessThan(antes.indice)
  })

  it('lista destinos incluindo permanência na etapa', () => {
    expect(listarDestinosEtapa('analise_devolutiva')).toEqual(['analise_devolutiva', 'aprovacao_fase_1', 'ordem_prioridade'])
  })
})