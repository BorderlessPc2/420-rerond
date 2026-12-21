import { describe, expect, it } from 'vitest'
import { humanizeAnaliseJobStage } from './humanizeAnaliseJobStage'

describe('humanizeAnaliseJobStage', () => {
  it('mostra o arquivo em download', () => {
    expect(humanizeAnaliseJobStage('pdf 2/6: memorial.pdf')).toBe(
      'Baixando 2 de 6 — memorial.pdf',
    )
  })

  it('traduz estágios internos e preserva texto já legível', () => {
    expect(humanizeAnaliseJobStage('normas')).toBe('Carregando normas de referência')
    expect(humanizeAnaliseJobStage('Lote 1/3')).toBe('Lote 1/3')
    expect(humanizeAnaliseJobStage('')).toBeNull()
  })
})
