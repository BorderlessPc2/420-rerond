import { useRef, useState } from 'react'
import { classificarArquivo, presencaDoVolume } from '../utils/classificarArquivoSurod'
import type { VolumeAnalise } from '../config/volumesAnalise'
import type { FichaAnalise } from '../models/Solicitacao'
import { gerarPdfFicha } from '../services/relatorio/gerarPdfFicha'

type ArquivoVolume = { nome: string; volumeId?: string }

type Props = {
  volumes: VolumeAnalise[]
  arquivos: ArquivoVolume[]
  ficha?: FichaAnalise | null
  titulo: string
  somenteLeitura?: boolean
  ocupado?: boolean
  onEnviar: (volumeId: string, files: File[]) => Promise<void> | void
  onAnalisarVolume: (volume: VolumeAnalise) => Promise<void> | void
  onCompatibilizar: () => Promise<void> | void
}

export default function VolumesEtapaPanel({
  volumes,
  arquivos,
  ficha,
  titulo,
  somenteLeitura,
  ocupado,
  onEnviar,
  onAnalisarVolume,
  onCompatibilizar,
}: Props) {
  const inputRefs = useRef<Record<string, HTMLInputElement | null>>({})
  const [erro, setErro] = useState('')

  if (volumes.length === 0) return null

  const analisados = new Set((ficha?.volumes ?? []).map((item) => item.volumeId))
  const pendentes = volumes.filter((volume) => !analisados.has(volume.id))
  const todosAnalisados = pendentes.length === 0
  const podeParcial = !ficha?.compatibilizacao && (Boolean(ficha?.parcial) || pendentes.length > 0)

  const exportarParcial = async () => {
    const bytes = await gerarPdfFicha(
      {
        identificacao: ficha?.identificacao ?? {
          concessionaria: '',
          tipoProjeto: '',
          fase: '',
          interessado: '',
          rodovia: '',
        },
        apontamentos: ficha?.apontamentos ?? '',
        volumes: ficha?.volumes,
        compatibilizacao: ficha?.compatibilizacao,
        parcial: true,
      },
      titulo,
      { volumesPendentes: pendentes.map((volume) => volume.nome) },
    )
    const blob = new Blob([bytes.buffer as ArrayBuffer], { type: 'application/pdf' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = `${(titulo || 'ficha').replace(/[^\w\-]+/g, '_')}-parcial.pdf`
    link.click()
    URL.revokeObjectURL(url)
  }

  return (
    <div className="volumes-etapa">
      <h3>Volumes</h3>
      {erro && <p className="ficha-analise-erro" role="alert">{erro}</p>}
      {volumes.map((volume) => {
        const doVolume = arquivos.filter((arquivo) => arquivo.volumeId === volume.id)
        const presenca = presencaDoVolume(volume, doVolume, volumes)
        const analisado = analisados.has(volume.id)
        return (
          <section key={volume.id} className="volumes-etapa-bloco">
            <header>
              <strong>{volume.nome}</strong>
              {analisado ? <span>Analisado</span> : <span>Sem análise</span>}
            </header>
            <ul>
              {presenca.map((item) => (
                <li key={item.codigo}>
                  {item.apresentado ? 'Apresentado' : 'Ausente'}
                  {item.obrigatorio ? '' : ' (quando aplicável)'}
                  {' — '}
                  {item.nome}
                </li>
              ))}
            </ul>
            {doVolume.length > 0 && (
              <p className="volumes-etapa-arquivos">
                {doVolume.map((arquivo) => arquivo.nome).join(', ')}
              </p>
            )}
            {!somenteLeitura && (
              <div className="volumes-etapa-acoes">
                <button
                  type="button"
                  onClick={() => inputRefs.current[volume.id]?.click()}
                  disabled={ocupado}
                >
                  Enviar arquivos deste volume
                </button>
                <input
                  ref={(el) => {
                    inputRefs.current[volume.id] = el
                  }}
                  type="file"
                  multiple
                  accept=".pdf,.jpg,.jpeg,.png,.xlsx"
                  hidden
                  onChange={(event) => {
                    const files = Array.from(event.target.files ?? [])
                    event.target.value = ''
                    if (!files.length) return
                    const recusados = files.filter((file) => {
                      const classe = classificarArquivo(file.name, volumes, volume.id)
                      return classe.status === 'outro_volume'
                    })
                    if (recusados.length) {
                      setErro(
                        recusados
                          .map((file) => {
                            const classe = classificarArquivo(file.name, volumes, volume.id)
                            return classe.status === 'outro_volume'
                              ? `${file.name} é ${classe.nome} e pertence a ${classe.volumeNome}.`
                              : file.name
                          })
                          .join(' '),
                      )
                    }
                    const aceitos = files.filter((file) => {
                      const classe = classificarArquivo(file.name, volumes, volume.id)
                      return classe.status !== 'outro_volume'
                    })
                    if (aceitos.length) void onEnviar(volume.id, aceitos)
                  }}
                />
                <button
                  type="button"
                  onClick={() => void onAnalisarVolume(volume)}
                  disabled={ocupado}
                >
                  Analisar este volume
                </button>
              </div>
            )}
          </section>
        )
      })}
      {!somenteLeitura && (
        <div className="volumes-etapa-acoes">
          {podeParcial && (
            <button type="button" onClick={() => void exportarParcial()}>
              Gerar ficha parcial
            </button>
          )}
          {todosAnalisados && !ficha?.compatibilizacao && (
            <button type="button" onClick={() => void onCompatibilizar()} disabled={ocupado}>
              Compatibilizar
            </button>
          )}
        </div>
      )}
    </div>
  )
}
