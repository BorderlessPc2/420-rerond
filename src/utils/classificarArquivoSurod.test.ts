import { describe, expect, it } from 'vitest'
import { volumesDoTipo } from '../config/volumesAnalise'
import { classificarArquivo, presencaDoVolume } from './classificarArquivoSurod'

const volumes = volumesDoTipo('pac-viabilidade')

describe('classificarArquivo', () => {
  it('reconhece ART pelo código no nome e recusa no volume errado', () => {
    expect(classificarArquivo('01-ART-acesso.pdf', volumes, 'vol-1').status).toBe('unico')
    const outro = classificarArquivo('01-ART-acesso.pdf', volumes, 'vol-2')
    expect(outro.status).toBe('outro_volume')
    if (outro.status === 'outro_volume') expect(outro.volumeId).toBe('vol-1')
  })

  it('reconhece memorial descritivo', () => {
    const classe = classificarArquivo('Memorial_descritivo_viabilidade.pdf', volumes, 'vol-1')
    expect(classe.status).toBe('unico')
    if (classe.status === 'unico') expect(classe.codigo).toBe('MEMORIAL')
  })

  it('casa o código da tabela SUROD no token do nome', () => {
    const classe = classificarArquivo('REQ-acesso-viabilidade.pdf', volumes, 'vol-1')
    expect(classe.status).toBe('unico')
    if (classe.status === 'unico') expect(classe.codigo).toBe('REQUERIMENTO')
  })

  it('pede escolha quando o nome casa mais de um código', () => {
    const classe = classificarArquivo('planta memorial acesso.pdf', volumes, 'vol-1')
    expect(classe.status).toBe('ambiguo')
    if (classe.status === 'ambiguo') {
      expect(classe.opcoes.map((item) => item.codigo).sort()).toEqual(['MEMORIAL', 'PLANTA'])
    }
  })

  it('não trata perfil sozinho como desenho auxiliar', () => {
    expect(classificarArquivo('perfil-longitudinal.pdf', volumes, 'vol-1').status).not.toBe('ambiguo')
  })

  it('pede escolha quando o nome não tem código', () => {
    expect(classificarArquivo('documento-final.pdf', volumes, 'vol-1').status).toBe('desconhecido')
  })

  it('lista presença do volume 1 sem cobrar o volume 2', () => {
    const presenca = presencaDoVolume(
      volumes[0],
      [{ nome: 'ART_123.pdf' }, { nome: 'memorial.pdf' }],
      volumes,
    )
    expect(presenca.find((item) => item.codigo === 'ART')?.apresentado).toBe(true)
    expect(presenca.find((item) => item.codigo === 'GEOMETRICO')).toBeUndefined()
    expect(presenca.find((item) => item.codigo === 'REQUERIMENTO')?.apresentado).toBe(false)
  })
})
