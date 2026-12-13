type Entrada = { blob: Blob; bytes: number }

const cache = new Map<string, Entrada>()
const ordem: string[] = []
const MAX_ITENS = 8
const MAX_BYTES = 80 * 1024 * 1024

function bytesEmCache(): number {
  let total = 0
  for (const entrada of cache.values()) total += entrada.bytes
  return total
}

export function chaveDocumento(url: string, tamanho?: number): string {
  return `${url}::${tamanho ?? ''}`
}

export async function obterBlobDocumento(url: string, tamanho?: number): Promise<Blob> {
  const chave = chaveDocumento(url, tamanho)
  const existente = cache.get(chave)
  if (existente) {
    const posicao = ordem.indexOf(chave)
    if (posicao >= 0) ordem.splice(posicao, 1)
    ordem.push(chave)
    return existente.blob
  }

  const resposta = await fetch(url)
  if (!resposta.ok) throw new Error('Não foi possível abrir o documento.')
  const blob = await resposta.blob()
  cache.set(chave, { blob, bytes: blob.size })
  ordem.push(chave)
  while ((ordem.length > MAX_ITENS || bytesEmCache() > MAX_BYTES) && ordem.length > 1) {
    const antiga = ordem.shift()
    if (!antiga || antiga === chave) continue
    cache.delete(antiga)
  }
  return blob
}
