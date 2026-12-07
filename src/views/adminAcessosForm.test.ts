import { describe, expect, it } from 'vitest'
import type { PlatformMembroListItem } from '../services/platformMembroClient'
import {
  MSG_CONTRATO,
  MSG_EMAIL_EM_USO,
  MSG_MODULO,
  MSG_SEM_CONTRATOS,
  MSG_SENHA,
  formularioValido,
  ordenarMembros,
  rascunhoAlterado,
  rotuloPapel,
  validarFormAcesso,
  type FormAcesso,
} from './adminAcessosForm'

const base: FormAcesso = {
  email: 'ana@empresa.com',
  displayName: 'Ana Lima',
  role: 'membro',
  modulos: ['gestao_contratos'],
  gestaoContratoIds: ['pax'],
  ativo: true,
  password: '',
}

describe('validarFormAcesso', () => {
  it('aceita membro com gestão e contrato', () => {
    expect(formularioValido(validarFormAcesso(base, { contratosDisponiveis: 2 }))).toBe(true)
  })

  it('bloqueia membro sem módulo, sem contrato e senha curta', () => {
    const erros = validarFormAcesso(
      { ...base, modulos: [], gestaoContratoIds: [], password: '1234567' },
      { contratosDisponiveis: 2 },
    )
    expect(erros.modulos).toBe(MSG_MODULO)
    expect(erros.password).toBe(MSG_SENHA)
  })

  it('exige contrato quando há contratos e gestão está marcada', () => {
    const erros = validarFormAcesso(
      { ...base, gestaoContratoIds: [] },
      { contratosDisponiveis: 3 },
    )
    expect(erros.contratos).toBe(MSG_CONTRATO)
  })

  it('explica a ausência de contratos no sistema', () => {
    const erros = validarFormAcesso(base, { contratosDisponiveis: 0 })
    expect(erros.contratos).toBe(MSG_SEM_CONTRATOS)
  })

  it('deixa administrador sem módulo passar e marca e-mail em uso', () => {
    const erros = validarFormAcesso(
      { ...base, role: 'admin', modulos: [], gestaoContratoIds: [] },
      { contratosDisponiveis: 0, emailEmUso: true },
    )
    expect(erros.modulos).toBeUndefined()
    expect(erros.contratos).toBeUndefined()
    expect(erros.email).toBe(MSG_EMAIL_EM_USO)
  })
})

describe('lista e rascunho', () => {
  it('rotula os papéis', () => {
    expect(rotuloPapel('membro')).toBe('Membro')
    expect(rotuloPapel('admin')).toBe('Administrador')
    expect(rotuloPapel('super_admin')).toBe('Super administrador')
  })

  it('ordena ativos primeiro e o nome em pt-BR', () => {
    const itens = [
      { displayName: 'Ícaro', ativo: true },
      { displayName: 'ana', ativo: false },
      { displayName: 'Bruno', ativo: true },
    ]
    expect(ordenarMembros(itens).map((item) => item.displayName)).toEqual(['Bruno', 'Ícaro', 'ana'])
  })

  it('detecta rascunho pelo conteúdo do formulário', () => {
    expect(rascunhoAlterado(base, { ...base })).toBe(false)
    expect(rascunhoAlterado(base, { ...base, email: 'outra@empresa.com' })).toBe(true)
  })

  it('busca considera o rótulo do papel', () => {
    const membro = {
      uid: '1',
      email: 'ana@empresa.com',
      displayName: 'Ana',
      role: 'admin',
      modulos: [],
      gestaoContratoIds: [],
      ativo: true,
    } satisfies PlatformMembroListItem
    const hay = `${membro.displayName} ${membro.email} ${membro.role} ${rotuloPapel(membro.role)}`.toLowerCase()
    expect(hay.includes('administrador')).toBe(true)
  })
})
