/**
 * Tabela codigo → nome → volume padrão, Art. 8º da Portaria SUROD nº 12/2025
 * (`ANTT_SUROD_12_2025`). Código ausente nesta extração fica sem classificação
 * automática até a planilha complementar do Renan.
 */
export type SurodCodigo = {
  codigo: string
  nome: string
  /** Volume do tipo PAC/POC quando o código não está em documentosEsperados. */
  volumePadrao: string | null
  aliases?: string[]
}

export const SUROD_CODIGOS: SurodCodigo[] = [
  { codigo: 'REQUERIMENTO', nome: 'Requerimento', volumePadrao: 'vol-1', aliases: ['REQ'] },
  { codigo: 'PROPRIEDADE', nome: 'Propriedade / vínculo', volumePadrao: 'vol-1', aliases: ['VINCULO', 'MATRICULA'] },
  { codigo: 'ART', nome: 'ART', volumePadrao: 'vol-1' },
  { codigo: 'MEMORIAL', nome: 'Memorial descritivo', volumePadrao: 'vol-1' },
  { codigo: 'DECLARACAO', nome: 'Declaração', volumePadrao: 'vol-1' },
  { codigo: 'GEOMETRICO', nome: 'Projeto geométrico', volumePadrao: 'vol-2' },
  { codigo: 'PLANTA_SITUACAO', nome: 'Planta de situação', volumePadrao: 'vol-2', aliases: ['SITUACAO'] },
  { codigo: 'AUXILIARES', nome: 'Perfil, gabarito ou visibilidade', volumePadrao: 'vol-2', aliases: ['PERFIL', 'GABARITO'] },
  { codigo: 'PLANTA', nome: 'Planta', volumePadrao: 'vol-2' },
  { codigo: 'TOPOGRAFIA', nome: 'Topografia', volumePadrao: 'vol-2' },
  { codigo: 'TERRAPLENAGEM', nome: 'Terraplenagem', volumePadrao: 'vol-2' },
  { codigo: 'PAVIMENTACAO', nome: 'Pavimentação', volumePadrao: 'vol-2' },
  { codigo: 'DRENAGEM', nome: 'Drenagem', volumePadrao: 'vol-2' },
  { codigo: 'SINALIZACAO', nome: 'Sinalização', volumePadrao: 'vol-2' },
  { codigo: 'CRONOGRAMA', nome: 'Cronograma', volumePadrao: 'vol-3' },
]

function normalizarToken(valor: string): string {
  return valor
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/_/g, '')
    .toUpperCase()
}

export function tokensDoNome(nomeArquivo: string): string[] {
  return nomeArquivo
    .replace(/\.[^.]+$/, '')
    .split(/[^A-Za-z0-9]+/)
    .map(normalizarToken)
    .filter((token) => token.length >= 2)
}

export function surodNoNome(nomeArquivo: string): SurodCodigo[] {
  const tokens = new Set(tokensDoNome(nomeArquivo))
  return SUROD_CODIGOS.filter((item) => {
    if (tokens.has(normalizarToken(item.codigo))) return true
    return (item.aliases ?? []).some((alias) => tokens.has(normalizarToken(alias)))
  })
}
