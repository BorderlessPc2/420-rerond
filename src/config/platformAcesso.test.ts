import { describe, expect, it } from 'vitest'
import {
  gestaoContratoVisivel,
  podeEscrever,
  podeGerirMembros,
  rotaInicialMembro,
  temModulo,
  type PlatformMembro,
} from './platformAcesso'

const estagiaria: PlatformMembro = {
  email: 'estagiaria@teste.app',
  displayName: 'Estagiária',
  role: 'membro',
  modulos: ['gestao_contratos'],
  gestaoContratoIds: ['contrato-pax'],
  ativo: true,
}

describe('platformAcesso', () => {
  it('estagiária só vê módulo gestão e um contrato', () => {
    expect(temModulo(estagiaria, 'gestao_contratos')).toBe(true)
    expect(temModulo(estagiaria, 'solicitacoes')).toBe(false)
    expect(gestaoContratoVisivel(estagiaria, 'contrato-pax')).toBe(true)
    expect(gestaoContratoVisivel(estagiaria, 'outro')).toBe(false)
    expect(rotaInicialMembro(estagiaria)).toBe('/gestao-contratos/contrato-pax')
  })

  it('somente leitura enxerga o módulo e não grava', () => {
    const leitura: PlatformMembro = { ...estagiaria, role: 'leitura' }
    expect(temModulo(leitura, 'gestao_contratos')).toBe(true)
    expect(podeEscrever(leitura)).toBe(false)
    expect(podeEscrever(estagiaria)).toBe(true)
  })

  it('bootstrap email pode gerir sem doc', () => {
    expect(podeGerirMembros(null, 'borderlessrerond@gmail.com')).toBe(true)
  })
})