import { describe, expect, it } from 'vitest'
import {
  ANALISE_CLIENTE_ETAPAS,
  resolveAnaliseClienteEtapa,
} from './analiseClienteEtapa'

describe('resolveAnaliseClienteEtapa', () => {
  it('esconde o nome do arquivo e fala em revisão dos PDFs', () => {
    const etapa = resolveAnaliseClienteEtapa({
      stage: 'pdf 2/6: memorial.pdf',
      jobState: 'extracting',
    })
    expect(etapa.id).toBe('arquivos')
    expect(etapa.titulo).toBe('Revisando os arquivos do projeto')
    expect(etapa.apoio).toBe('Lendo os PDFs que entram nesta análise')
    expect(etapa.titulo + etapa.apoio).not.toMatch(/memorial\.pdf|2 de 6|RAG|lote|fatia/i)
  })

  it('marca consulta às normas para normas, rag e contexto', () => {
    for (const stage of ['normas', 'rag', 'contexto']) {
      const etapa = resolveAnaliseClienteEtapa({ stage, jobState: 'analyzing' })
      expect(etapa.id).toBe('normas')
      expect(etapa.titulo).toBe('Consultando as normas')
    }
  })

  it('na análise de conformidade, normas já ficou concluída', () => {
    const etapa = resolveAnaliseClienteEtapa({ stage: 'checklist', jobState: 'analyzing' })
    expect(etapa.id).toBe('analisando')
    expect(etapa.titulo).toBe('Analisando a conformidade')
    const normasIndex = ANALISE_CLIENTE_ETAPAS.findIndex((item) => item.id === 'normas')
    const atualIndex = ANALISE_CLIENTE_ETAPAS.findIndex((item) => item.id === etapa.id)
    expect(normasIndex).toBeGreaterThan(-1)
    expect(atualIndex).toBeGreaterThan(normasIndex)
  })

  it('lista arquivos antes de normas', () => {
    const ids = ANALISE_CLIENTE_ETAPAS.map((item) => item.id)
    expect(ids.indexOf('arquivos')).toBeLessThan(ids.indexOf('normas'))
  })

  it('continuação usa título próprio e permanece na análise', () => {
    const etapa = resolveAnaliseClienteEtapa({
      stage: 'continuation',
      jobState: 'analyzing',
    })
    expect(etapa.id).toBe('analisando')
    expect(etapa.tituloModal).toBe('Retomando a análise')
    expect(etapa.apoio).toBe('Seguindo a comparação do projeto com as normas')
    expect(etapa.titulo).toBe('Analisando a conformidade')
  })

  it('compatibilização tem leitura própria', () => {
    const etapa = resolveAnaliseClienteEtapa({
      stage: 'compatibilizacao',
      jobState: 'analyzing',
    })
    expect(etapa.titulo).toBe('Compatibilizando os volumes')
    expect(etapa.tituloModal).toBe('Compatibilizando os volumes')
    expect(etapa.apoio).toBe('Cruzando os apontamentos de cada volume')
  })

  it('acrescenta parte só quando há mais de um lote', () => {
    const comParte = resolveAnaliseClienteEtapa({
      stage: 'checklist',
      jobState: 'analyzing',
      loteAtual: 2,
      loteTotal: 3,
    })
    expect(comParte.apoio).toBe('Comparando o projeto com as normas · parte 2 de 3')

    const umLote = resolveAnaliseClienteEtapa({
      stage: 'checklist',
      jobState: 'analyzing',
      loteAtual: 1,
      loteTotal: 1,
    })
    expect(umLote.apoio).toBe('Comparando o projeto com as normas')
  })

  it('sem stage, usa o estado do job sem inventar etapa futura', () => {
    expect(resolveAnaliseClienteEtapa({ jobState: 'queued' }).id).toBe('preparando')
    expect(resolveAnaliseClienteEtapa({ jobState: 'extracting' }).id).toBe('arquivos')
    expect(resolveAnaliseClienteEtapa({ jobState: 'generating_report' }).id).toBe('parecer')
  })
})
