import { describe, expect, it } from 'vitest'
import {
  dataBrParaIso,
  isoParaDataBr,
  mascaraEntradaDataBr,
} from './dataInputBr'

describe('dataInputBr', () => {
  it('aplica máscara enquanto digita', () => {
    expect(mascaraEntradaDataBr('3')).toBe('3')
    expect(mascaraEntradaDataBr('3012')).toBe('30/12')
    expect(mascaraEntradaDataBr('30122026')).toBe('30/12/2026')
    expect(mascaraEntradaDataBr('30/12/2026x')).toBe('30/12/2026')
  })

  it('converte ISO para BR e de volta', () => {
    expect(isoParaDataBr('2026-10-30')).toBe('30/10/2026')
    expect(dataBrParaIso('30/10/2026')).toBe('2026-10-30')
  })

  it('rejeita data inválida', () => {
    expect(dataBrParaIso('31/02/2026')).toBeNull()
    expect(dataBrParaIso('30/10/20')).toBeNull()
  })
})