import { describe, expect, it } from 'vitest'
import { gerarPdfCronogramaSemana, gerarPdfCronogramaUniversal } from './gerarPdfCronograma'
import type { ItemCronogramaUniversal, SemanaUniversal } from '../gestaoCronogramaUniversal'

const item = (parcial: Partial<ItemCronogramaUniversal>): ItemCronogramaUniversal => ({
  id: '1',
  contratoId: 'eco',
  contratoNome: 'ECO101',
  titulo: 'Acesso km 214',
  detalhe: 'Previsto do protocolo',
  data: '2026-12-16',
  href: '/gestao-contratos/eco/cronograma',
  tipo: 'protocolo',
  importancia: 'media',
  ...parcial,
})

describe('pdf do cronograma', () => {
  it('gera o panorama com acento e semana vazia', async () => {
    const semanas: SemanaUniversal[] = [
      { inicio: '2026-12-14', fim: '2026-12-20', itens: [item({})] },
      { inicio: '2026-12-21', fim: '2026-12-27', itens: [] },
    ]
    const bytes = await gerarPdfCronogramaUniversal({
      geradoEm: '2026-12-16',
      atrasados: [item({ id: 'atraso', titulo: 'Ocupação km 88', data: '2026-12-02' })],
      semanas,
    })
    expect(new TextDecoder().decode(bytes.slice(0, 5))).toBe('%PDF-')
  })

  it('gera a semana de um contrato', async () => {
    const bytes = await gerarPdfCronogramaSemana({
      contrato: 'ECO101',
      inicio: '2026-12-14',
      fim: '2026-12-20',
      naFila: 1,
      entregasSemana: 1,
      atrasados: 0,
      dias: [{ rotulo: 'Seg 14', itens: [{ titulo: 'Acesso', detalhe: 'Previsto' }] }],
      fila: [{ ordem: 1, titulo: 'Acesso', previsto: '16/12/2026', etapa: 'Elaboração', status: 'Em andamento' }],
    })
    expect(new TextDecoder().decode(bytes.slice(0, 5))).toBe('%PDF-')
  })
})