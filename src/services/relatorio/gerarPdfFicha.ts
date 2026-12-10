import { PDFDocument, StandardFonts, rgb } from 'pdf-lib'
import type { FichaAnalise } from '../../models/Solicitacao'
import { textoFicha } from '../../utils/fichaAnalise'

export async function gerarPdfFicha(
  ficha: FichaAnalise,
  titulo: string,
  extras?: { volumesPendentes?: string[] },
): Promise<Uint8Array> {
  const pdf = await PDFDocument.create()
  const font = await pdf.embedFont(StandardFonts.Helvetica)
  const fontBold = await pdf.embedFont(StandardFonts.HelveticaBold)
  const pageWidth = 595.28
  const pageHeight = 841.89
  const margin = 48
  let page = pdf.addPage([pageWidth, pageHeight])
  let y = pageHeight - margin

  const novaPagina = () => {
    page = pdf.addPage([pageWidth, pageHeight])
    y = pageHeight - margin
  }

  const escrever = (texto: string, negrito = false, tamanho = 11) => {
    const fonte = negrito ? fontBold : font
    const largura = pageWidth - margin * 2
    const palavras = texto.split(/\s+/)
    let linha = ''
    const linhas: string[] = []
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
    for (const item of linhas) {
      if (y < margin) novaPagina()
      page.drawText(item, { x: margin, y, size: tamanho, font: fonte, color: rgb(0.1, 0.16, 0.28) })
      y -= tamanho + 6
    }
  }

  escrever(titulo || 'Ficha de análise', true, 16)
  y -= 6
  if (ficha.parcial) {
    escrever('PARCIAL', true, 12)
    y -= 4
    const pendentes = extras?.volumesPendentes?.filter(Boolean) ?? []
    if (pendentes.length > 0) {
      escrever(`Volumes ainda sem análise: ${pendentes.join(', ')}`, false, 11)
      y -= 4
    }
  }
  for (const bloco of textoFicha(ficha).split('\n')) {
    if (!bloco.trim()) {
      y -= 8
      continue
    }
    const tituloBloco = bloco.startsWith('## ')
    escrever(tituloBloco ? bloco.replace(/^##\s+/, '') : bloco.replace(/\*\*/g, ''), tituloBloco, tituloBloco ? 13 : 11)
  }

  return pdf.save()
}
