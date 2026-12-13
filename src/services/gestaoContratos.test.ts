import { describe, expect, it } from 'vitest'
import { atualizarMovimento, calcularDashboardGestao, criarProtocoloComPontos, excluirMovimento, excluirPonto, excluirProtocolo, filtrarGestao, getContratoCascadeCollections, indicadoresGestao, pontoStatus, progressoEtapa, situacaoAposExcluirMovimento, validarEdicaoPonto, validarPontoInput, validarTransicao, vincularPontoProtocolo, type Ponto, type Protocolo } from './gestaoContratos'
import { getMapBounds, getMapPoints, getPontoColor } from '../components/gestao/mapaUtils'
import { validarInputContrato, validarInputPonto, validarInputProtocolo, type PontoInput, type ProtocoloInput } from './gestaoValidacao'

const protocolos: Protocolo[] = [
  { id: 'a', contratoId: 'c', titulo: 'A', concessionaria: 'Eco', rodovia: 'BR-101', etapa: 'fase_1', status: 'em_correcao' },
  { id: 'b', contratoId: 'c', titulo: 'B', concessionaria: 'Eco', rodovia: 'BR-101', etapa: 'planejamento', status: 'nao_iniciado' },
]
const pontos: Ponto[] = [
  { id: 'p1', contratoId: 'c', protocoloId: 'a', codigo: '1', estado: 'ES', concessionaria: 'Eco', rodovia: 'BR-101', km: '10', tipo: 'regularizacao', resultado: 'regularizado' },
  { id: 'p2', contratoId: 'c', protocoloId: 'a', codigo: '2', estado: 'RJ', concessionaria: 'Eco', rodovia: 'BR-101', km: '20', tipo: 'nova_implantacao' },
]
describe('exclusão de contrato', () => {
  it('remove contrato e dados operacionais vinculados', () => {
    expect(getContratoCascadeCollections()).toEqual(['gestaoContratos', 'gestaoProtocolos', 'gestaoPontos', 'gestaoMovimentos'])
  })
})

describe('recorte operacional', () => {
  it('distingue pontos de protocolos e conclusão por classificação', () => {
    expect(indicadoresGestao(protocolos, pontos)).toMatchObject({ protocolos: 2, pontos: 2, regularizados: 1, aprovadosImplantacao: 0 })
    expect(pontoStatus(pontos[1], protocolos[0])).toEqual({ valor: 'em_correcao', herdado: true })
    expect(pontoStatus(pontos[0], protocolos[0])).toEqual({ valor: 'regularizado', herdado: false })
  })
  it('aplica filtro à mesma população de pontos e protocolos', () => {
    const recorte = filtrarGestao(protocolos, pontos, { estado: 'RJ', tipo: 'nova_implantacao', status: 'em_correcao' })
    expect(recorte.pontos.map((p) => p.id)).toEqual(['p2'])
    expect(recorte.protocolos.map((p) => p.id)).toEqual(['a'])
    expect(filtrarGestao(protocolos, pontos, { status: 'nao_iniciado' }).protocolos.map((p) => p.id)).toEqual(['b'])
    const soResultado = filtrarGestao(protocolos, [pontos[0]], { status: 'em_correcao' })
    expect(soResultado.protocolos.map((p) => p.id)).toEqual(['a'])
    expect(soResultado.pontos.map((p) => p.id)).toEqual(['p1'])
  })
  it('combina concessionária, protocolo e código sem trazer pontos fora do recorte', () => {
    const recorte = filtrarGestao(protocolos, pontos, { concessionaria: 'Eco', protocoloId: 'a', pontoCodigo: '2' })
    expect(recorte.pontos.map((p) => p.id)).toEqual(['p2'])
    expect(recorte.protocolos.map((p) => p.id)).toEqual(['a'])
    expect(filtrarGestao(protocolos, pontos, { protocoloId: 'b' }).protocolos.map((p) => p.id)).toEqual(['b'])
    expect(filtrarGestao(protocolos, pontos, { protocoloId: 'a', concessionaria: 'Outra' }).protocolos).toEqual([])
  })
  it('prepara pontos geolocalizados e cores operacionais para o mapa', () => {
    expect(getMapPoints([{ ...pontos[0], latitude: 10, longitude: -40 }, { ...pontos[1], latitude: undefined, longitude: undefined }])).toHaveLength(1)
    expect(getMapBounds([{ ...pontos[0], latitude: 10, longitude: -40 }])).toEqual([[10, -40], [10, -40]])
    expect(getPontoColor(pontos[0], protocolos[0])).toBe('#1f8f5f')
  })
  it('conta protocolos paralisados e prazos vencidos', () => {
    const data = new Date().toISOString().slice(0, 10)
    expect(indicadoresGestao([{ ...protocolos[0], status: 'paralisado', previsao: '2020-01-01' }], [])).toMatchObject({ paralisados: 1, atrasados: 1 })
    expect(indicadoresGestao([{ ...protocolos[0], previsao: data }], [])).toMatchObject({ atrasados: 0 })
  })
  it('gera séries do dashboard por status e estado', () => {
    expect(calcularDashboardGestao(protocolos, pontos, 'ES')).toMatchObject({ estados: ['ES', 'RJ'], totalPontos: 1, totalProtocolos: 1 })
    expect(calcularDashboardGestao(protocolos, pontos, 'ES').status).toEqual(expect.arrayContaining([expect.objectContaining({ status: 'em_correcao', total: 1 })]))
  })
})

describe('validação de gestão', () => {
  const protocolo: ProtocoloInput = { titulo: 'P', concessionaria: 'Eco', rodovia: 'BR-101' }
  const ponto: PontoInput = { codigo: '1', estado: 'ES', km: '10', tipo: 'nova_implantacao', concessionaria: 'Eco', rodovia: 'BR-101' }
  it('aceita protocolo e ponto válidos', () => {
    expect(validarInputProtocolo(protocolo)).toEqual([])
    expect(validarInputPonto(ponto, protocolo)).toEqual([])
  })
  it('aceita ponto sem protocolo quando concessionária e rodovia são informadas', () => {
    expect(validarPontoInput(ponto, undefined)).toBeNull()
  })
  it('rejeita campos obrigatórios, coordenadas incompletas e limites inválidos', () => {
    expect(validarInputProtocolo({ ...protocolo, titulo: ' ' })).toContain('Informe título, concessionária e rodovia.')
    expect(validarInputPonto({ ...ponto, latitude: 10 }, protocolo)).toContain('Coordenadas inválidas.')
    expect(validarInputPonto({ ...ponto, latitude: 91, longitude: 0 }, protocolo)).toContain('Coordenadas inválidas.')
  })
  it('aceita ponto de outra rodovia ou concessionária no mesmo protocolo', () => {
    expect(validarInputPonto({ ...ponto, rodovia: 'BR-116' }, protocolo)).toEqual([])
    expect(validarInputPonto({ ...ponto, concessionaria: 'Outra', rodovia: 'BR-153' }, protocolo)).toEqual([])
  })
  it('rejeita resultado incompatível com a classificação', () => {
    expect(validarInputPonto({ ...ponto, resultado: 'regularizado' }, protocolo)).toContain('Resultado incompatível com classificação do ponto.')
  })
  it('calcula progresso da etapa', () => {
    const p = progressoEtapa('fase_2')
    expect(p.total).toBeGreaterThan(10)
    expect(p.indice).toBeGreaterThan(5)
  })
  it('expõe criação conjunta como operação assíncrona', () => {
    expect(criarProtocoloComPontos).toBeTypeOf('function')
  })
  it('expõe vínculo posterior de ponto a protocolo', () => {
    expect(vincularPontoProtocolo).toBeTypeOf('function')
  })
  it('recusa protocolo com pontos acima do limite atômico do Firestore', async () => {
    const pontos = Array.from({ length: 500 }, (_, index) => ({ ...ponto, codigo: String(index) }))
    await expect(criarProtocoloComPontos('contrato', protocolo, pontos)).rejects.toThrow('Limite de 499 pontos por protocolo')
  })
  it('aceita edição de ponto em rodovia diferente da do protocolo', () => {
    expect(validarEdicaoPonto({ ...ponto, rodovia: 'BR-116' }, protocolo)).toEqual([])
  })
  it('restaura a situação do protocolo a partir da movimentação anterior', () => {
    expect(situacaoAposExcluirMovimento([
      { etapa: 'planejamento', status: 'nao_iniciado', em: '2026-01-01', id: 'a' },
      { etapa: 'elaboracao', status: 'em_andamento', em: '2026-01-02', id: 'b' },
    ])).toEqual({ etapa: 'elaboracao', status: 'em_andamento' })
    expect(situacaoAposExcluirMovimento([])).toEqual({ etapa: 'planejamento', status: 'nao_iniciado' })
    expect(excluirProtocolo).toBeTypeOf('function')
    expect(excluirMovimento).toBeTypeOf('function')
    expect(excluirPonto).toBeTypeOf('function')
    expect(atualizarMovimento).toBeTypeOf('function')
  })
  it('rejeita transição para correção sem observação', () => {
    expect(validarTransicao('fase_1', 'em_andamento', 'fase_1', 'em_correcao', '')).toBe('Informe observação para correção ou paralisação.')
  })
  it('valida cadastro contratual estendido', () => {
    expect(validarInputContrato({ nome: 'Contrato A', vigenciaInicio: '2026-12-01', vigenciaFim: '2026-01-01' })).toContain('Vigência inicial não pode ser posterior à final.')
    expect(validarInputContrato({ nome: 'Contrato A', situacao: 'ativo' })).toEqual([])
  })
})
