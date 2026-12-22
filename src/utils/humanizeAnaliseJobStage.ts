const STAGE_LABELS: Record<string, string> = {
  pdfs: 'Baixando documentos do projeto',
  normas: 'Carregando normas de referência',
  checklist: 'Analisando conformidade do lote',
  continuation: 'Continuando a análise em nova etapa',
  parecer: 'Gerando parecer técnico',
  fatiando: 'Preparando PDFs grandes',
  tipo: 'Identificando o tipo de relatório',
  rag: 'Selecionando trechos dos documentos',
}

/** Texto do overlay a partir do `stage` gravado no job. */
export function humanizeAnaliseJobStage(stage?: string | null): string | null {
  const raw = stage?.trim()
  if (!raw) return null

  const pdfMatch = raw.match(/^pdf\s+(\d+)\s*\/\s*(\d+)\s*:\s*(.+)$/i)
  if (pdfMatch) {
    return `Baixando ${pdfMatch[1]} de ${pdfMatch[2]} — ${pdfMatch[3].trim()}`
  }

  return STAGE_LABELS[raw] ?? raw
}
