import { describe, expect, it } from 'vitest'
import {
  aplicarIntencaoTransicao,
  descreverTransicao,
  listarEtapasPermitidas,
  listarSituacoesAlcancaveis,
  validarCombinacaoEtapaStatus,
  validarConclusaoProtocolo,
  validarTransicao,
} from './gestaoTransicoes'

describe('gestaoTransicoes', () => {
  it('exige etapa e situação concluídas juntas', () => {
    expect(validarCombinacaoEtapaStatus('concluido', 'em_andamento')).toMatch(/Etapa concluída/)
    expect(validarCombinacaoEtapaStatus('fase_1', 'concluido')).toMatch(/Situação concluída/)
    expect(validarCombinacaoEtapaStatus('concluido', 'concluido')).toBeNull()
  })

  it('restringe não iniciado à etapa planejamento', () => {
    expect(validarCombinacaoEtapaStatus('elaboracao', 'nao_iniciado')).toMatch(/não iniciada/)
  })

  it('bloqueia conclusão com pontos sem resultado', () => {
    expect(validarConclusaoProtocolo([{ resultado: 'regularizado' }, {}])).toMatch(/Conclusão bloqueada/)
    expect(validarConclusaoProtocolo([{ resultado: 'regularizado' }])).toBeNull()
    expect(validarConclusaoProtocolo([])).toBeNull()
  })

  it('rejeita transição para correção sem observação', () => {
    expect(validarTransicao('fase_1', 'em_andamento', 'fase_1', 'em_correcao', '')).toBe('Informe observação para correção ou paralisação.')
  })

  it('rejeita conclusão operacional com pendências nos pontos', () => {
    expect(validarTransicao('fiscalizacao', 'em_andamento', 'concluido', 'concluido', 'Encerramento', [{}, { resultado: 'aprovado_implantacao' }])).toMatch(/Conclusão bloqueada/)
  })

  it('impede retrocesso de protocolo concluído', () => {
    expect(validarTransicao('concluido', 'concluido', 'homologacao', 'em_andamento', 'Reabrir', [])).toMatch(/concluído não pode retroceder/)
  })

  it('permite reinício do grafo para elaboração', () => {
    expect(validarTransicao('reorganizacao_cronograma', 'em_andamento', 'elaboracao', 'em_andamento', 'Nova rodada', [])).toBeNull()
    expect(validarTransicao('fase_1_correcao', 'em_correcao', 'elaboracao', 'em_andamento', 'Recomeço', [])).toBeNull()
  })

  it('bloqueia volta fora do grafo', () => {
    expect(validarTransicao('fiscalizacao', 'em_andamento', 'elaboracao', 'em_andamento', 'Inválido', [])).toMatch(/não permitida/)
  })

  it('lista destinos do grafo, não só índice linear', () => {
    expect(listarEtapasPermitidas('analise_tecnica')).toEqual(expect.arrayContaining(['correcao_interna', 'protocolo_concessionaria']))
    expect(listarEtapasPermitidas('homologacao')).toEqual(['homologacao', 'cpeu'])
    expect(listarEtapasPermitidas('concluido')).toEqual(['concluido'])
  })

  it('marca situações indisponíveis com motivo', () => {
    const opcoes = listarSituacoesAlcancaveis('fase_1', 'em_andamento', 'fase_1', '', [])
    const correcao = opcoes.find((item) => item.situacao === 'em_correcao')
    expect(correcao?.disponivel).toBe(false)
    expect(correcao?.motivo).toMatch(/observação/)
  })

  it('descreve transição válida e pendências de conclusão', () => {
    const ok = descreverTransicao('fase_1', 'em_andamento', 'fase_1', 'em_analise', '', [])
    expect(ok.valido).toBe(true)
    const bloqueada = descreverTransicao('fiscalizacao', 'em_andamento', 'concluido', 'concluido', 'Fim', [{}, {}])
    expect(bloqueada.valido).toBe(false)
    expect(bloqueada.pontosSemResultado).toBe(2)
  })

  it('aplica intenções de correção e avanço de etapa pelo grafo', () => {
    expect(aplicarIntencaoTransicao('correcao', 'fase_1', 'em_andamento')).toEqual({ etapa: 'fase_1', status: 'em_correcao' })
    expect(aplicarIntencaoTransicao('avancar_etapa', 'elaboracao', 'em_andamento')).toEqual({ etapa: 'analise_tecnica', status: 'em_andamento' })
  })

  it('aceita status personalizado na etapa operacional', () => {
    const personalizados = [{ id: 'custom_em_vistoria', label: 'Em vistoria' }]
    expect(validarCombinacaoEtapaStatus('fase_1', 'custom_em_vistoria', personalizados)).toBeNull()
    expect(validarCombinacaoEtapaStatus('concluido', 'custom_em_vistoria', personalizados)).toMatch(/personalizado/)
    const opcoes = listarSituacoesAlcancaveis('fase_1', 'em_andamento', 'fase_1', '', [], personalizados)
    const custom = opcoes.find((item) => item.situacao === 'custom_em_vistoria')
    expect(custom?.disponivel).toBe(true)
  })

  it('permite correção de histórico sem aresta do grafo', () => {
    expect(
      validarTransicao('fase_2', 'em_andamento', 'fase_1', 'em_analise', '', [], [], { corrigindoHistorico: true }),
    ).toBeNull()
  })

  it('permite corrigir movimentação antiga que estava concluída', () => {
    expect(
      validarTransicao('concluido', 'concluido', 'fase_2', 'em_andamento', '', [], [], { corrigindoHistorico: true }),
    ).toBeNull()
  })
})