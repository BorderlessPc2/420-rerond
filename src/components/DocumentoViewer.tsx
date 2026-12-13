import { useEffect, useState } from 'react'
import { obterBlobDocumento } from '../services/documentoCache'
import './DocumentoViewer.css'

type Props = {
  url: string
  nome: string
  onClose: () => void
}

export default function DocumentoViewer({ url, nome, onClose }: Props) {
  const [src, setSrc] = useState<string | null>(null)
  const [erro, setErro] = useState('')
  const pdf = nome.toLowerCase().endsWith('.pdf')

  useEffect(() => {
    let ativo = true
    let objectUrl = ''
    setSrc(null)
    setErro('')
    void obterBlobDocumento(url)
      .then((blob) => {
        if (!ativo) return
        objectUrl = URL.createObjectURL(blob)
        setSrc(objectUrl)
      })
      .catch((err: unknown) => {
        if (!ativo) return
        setErro(err instanceof Error ? err.message : 'Não foi possível abrir o documento.')
      })
    return () => {
      ativo = false
      if (objectUrl) URL.revokeObjectURL(objectUrl)
    }
  }, [url])

  return (
    <div className="documento-viewer" role="dialog" aria-modal="true" aria-label={nome}>
      <div className="documento-viewer-painel">
        <header>
          <strong>{nome}</strong>
          <button type="button" onClick={onClose}>Fechar</button>
        </header>
        {erro && <p role="alert">{erro}</p>}
        {!erro && !src && <p>Abrindo documento…</p>}
        {src && pdf && <iframe title={nome} src={src} />}
        {src && !pdf && <img alt={nome} src={src} />}
      </div>
    </div>
  )
}
