import { PDFDocument, StandardFonts, rgb, type PDFFont } from 'pdf-lib'
import {
  ROTULO_TIPO_CRONOGRAMA,
  type ItemCronogramaUniversal,
  type SemanaUniversal,
} from '../gestaoCronogramaUniversal'

const LARGURA = 595.28
const ALTURA = 841.89
const MARGEM = 42
const COR = rgb(0.1, 0.16, 0.28)
const COR_SUAVE = rgb(0.33, 0.4, 0.5)
const COR_ATRASO = rgb(0.55, 0.22, 0.08)

function textoPdf(valor: string): string {
  return valor
    .replace(/[–—]/g, '-')
    .replace(/[“”]/g, '"')
    .replace(/[‘’]/g, "'")
    .replace(/[^\u0000-\u00FF]/g, '')
}

function dataBr(iso: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return iso
  const [ano, mes, dia] = iso.split('-')
  return `${dia}/${mes}/${ano}`
}

function baixarPdf(bytes: Uint8Array, nome: string) {
  const blob = new Blob([bytes.buffer as ArrayBuffer], { type: 'application/pdf' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = nome
  link.click()
  URL.revokeObjectURL(url)
}

type Escritor = {
  titulo: (texto: string) => void
  secao: (texto: string, atraso?: boolean) => void
  linha: (texto: string) => void
  vazio: (texto: string) => void
  bytes: () => Promise<Uint8Array>
}

function criarEscritor(pdf: PDFDocument, font: PDFFont, fontBold: PDFFont): Escritor {
  let page = pdf.addPage([LARGURA, ALTURA])
  let y = ALTURA - MARGEM

  const novaPagina = () => {
    page = pdf.addPage([LARGURA, ALTURA])
    y = ALTURA - MARGEM
  }

  const escrever = (texto: string, fonte: PDFFont, tamanho: number, cor = COR) => {
    const largura = LARGURA - MARGEM * 2
    const palavras = textoPdf(texto).split(/\s+/).filter(Boolean)
    const linhas: string[] = []
    let linha = ''
    for (const palavra of palavras) {
      const candidata = linha ? `${linha} ${palavra}` : palavra
      if (fonte.widthOfTextAtSize(candidata, tamanho) > largura && linha) {
        linhas.push(linha)
        linha = palavra
      } else {
        linha = candidata
      }
    }
    if (linha) linhas.push(linha)
    if (!linhas.length) linhas.push('')
    for (const item of linhas) {
      if (y < MARGEM + tamanho) novaPagina()
      page.drawText(item, { x: MARGEM, y, size: tamanho, font: fonte, color: cor })
      y -= tamanho + 5
    }
  }

  return {
    titulo: (texto) => {
      escrever(texto, fontBold, 16)
      y -= 4
    },
    secao: (texto, atraso = false) => {
      y -= 8
      escrever(texto, fontBold, 12, atraso ? COR_ATRASO : COR)
      y -= 2
    },
    linha: (texto) => escrever(texto, font, 10),
    vazio: (texto) => escrever(texto, font, 10, COR_SUAVE),
    bytes: () => pdf.save(),
  }
}

async function documento(): Promise<Escritor> {
  const pdf = await PDFDocument.create()
  const font = await pdf.embedFont(StandardFonts.Helvetica)
  const fontBold = await pdf.embedFont(StandardFonts.HelveticaBold)
  return criarEscritor(pdf, font, fontBold)
}

function linhaItem(item: ItemCronogramaUniversal): string {
  return `${dataBr(item.data)}  ${item.titulo}  ·  ${item.contratoNome}  ·  ${ROTULO_TIPO_CRONOGRAMA[item.tipo]}`
}

export async function gerarPdfCronogramaUniversal(input: {
  geradoEm: string
  atrasados: ItemCronogramaUniversal[]
  semanas: SemanaUniversal[]
}): Promise<Uint8Array> {
  const pdf = await documento()
  pdf.titulo('Cronograma dos contratos')
  pdf.vazio(`Gerado em ${dataBr(input.geradoEm)}. Inclui o que está em atraso e as próximas semanas.`)
  pdf.secao(input.atrasados.length ? `Em atraso (${input.atrasados.length})` : 'Em atraso', true)
  if (!input.atrasados.length) pdf.vazio('Nenhum item em atraso.')
  input.atrasados.forEach((item) => pdf.linha(linhaItem(item)))
  input.semanas.forEach((semana, indice) => {
    const nome = indice === 0 ? 'Esta semana' : `Semana de ${dataBr(semana.inicio)}`
    pdf.secao(`${nome} (${dataBr(semana.inicio)} a ${dataBr(semana.fim)}) · ${semana.itens.length}`)
    if (!semana.itens.length) pdf.vazio('Nada nesta semana.')
    semana.itens.forEach((item) => pdf.linha(linhaItem(item)))
  })
  return pdf.bytes()
}

export async function baixarPdfCronogramaUniversal(input: {
  geradoEm: string
  atrasados: ItemCronogramaUniversal[]
  semanas: SemanaUniversal[]
}) {
  const bytes = await gerarPdfCronogramaUniversal(input)
  baixarPdf(bytes, `cronograma-contratos-${input.geradoEm}.pdf`)
}

export type LinhaPdfCronograma = { titulo: string; detalhe: string }

export async function gerarPdfCronogramaSemana(input: {
  contrato: string
  inicio: string
  fim: string
  naFila: number
  entregasSemana: number
  atrasados: number
  dias: { rotulo: string; itens: LinhaPdfCronograma[] }[]
  fila: { ordem: number; titulo: string; previsto: string; etapa: string; status: string }[]
}): Promise<Uint8Array> {
  const pdf = await documento()
  pdf.titulo(`Cronograma · ${input.contrato || 'Contrato'}`)
  pdf.vazio(`Semana de ${dataBr(input.inicio)} a ${dataBr(input.fim)}`)
  pdf.linha(`${input.naFila} na fila. ${input.entregasSemana} com previsto nesta semana. ${input.atrasados} em atraso.`)
  pdf.secao('Dias úteis')
  for (const dia of input.dias) {
    pdf.linha(dia.rotulo)
    if (!dia.itens.length) pdf.vazio('  Sem entrega.')
    dia.itens.forEach((item) => pdf.linha(`  ${item.titulo} - ${item.detalhe}`))
  }
  pdf.secao(`Fila da semana (${input.fila.length})`)
  if (!input.fila.length) pdf.vazio('Nenhum protocolo nesta visão.')
  input.fila.forEach((item) => {
    pdf.linha(`${item.ordem}. ${item.titulo}`)
    pdf.vazio(`   Previsto ${item.previsto}. ${item.etapa}. ${item.status}.`)
  })
  return pdf.bytes()
}

export async function baixarPdfCronogramaSemana(
  input: Parameters<typeof gerarPdfCronogramaSemana>[0],
) {
  const bytes = await gerarPdfCronogramaSemana(input)
  const nome = (input.contrato || 'contrato').replace(/[^\w\-]+/g, '_').slice(0, 40)
  baixarPdf(bytes, `cronograma-${nome}-${input.inicio}.pdf`)
}
