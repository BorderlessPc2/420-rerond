import { useRef, useState } from 'react'
import { classificarArquivo, presencaDoVolume, rotearArquivo } from '../utils/classificarArquivoSurod'
import type { VolumeAnalise } from '../config/volumesAnalise'
import type { FichaAnalise, TipoDocumentoAnexo } from '../models/Solicitacao'
import { getFileKey } from '../config/tiposDocumento'
import { gerarPdfFicha } from '../services/relatorio/gerarPdfFicha'
import './solicitacao/SolicitacaoFluxo.css'

type ArquivoVolume = {
  nome: string
  volumeId?: string
  url?: string
  tipoDocumento?: TipoDocumentoAnexo
  organizacaoInconsistente?: boolean
}

type Props = {
  volumes: VolumeAnalise[]
  arquivos: ArquivoVolume[]
  ficha?: FichaAnalise | null
  titulo: string
  somenteLeitura?: boolean
  ocupado?: boolean
  volumeFoco?: string | null
  onEnviar: (
    volumeId: string,
    files: File[],
    extras?: {
      types: Record<string, TipoDocumentoAnexo>
      volumeIds: Record<string, string>
      flags: Record<string, { volumeRecebidoId?: string; organizacaoInconsistente?: boolean }>
    },
  ) => Promise<void> | void
  onAnalisarVolume: (volume: VolumeAnalise) => Promise<void> | void
  onCompatibilizar: () => Promise<void> | void
  onMoverArquivo?: (arquivo: ArquivoVolume, volumeId: string) => Promise<void> | void
}

export default function VolumesEtapaPanel({
  volumes,
  arquivos,
  ficha,
  titulo,
  somenteLeitura,
  ocupado,
  volumeFoco,
  onEnviar,
  onAnalisarVolume,
  onCompatibilizar,
  onMoverArquivo,
}: Props) {
  const inputRefs = useRef<Record<string, HTMLInputElement | null>>({})
  const [erro, setErro] = useState('')
  const [autoRoute, setAutoRoute] = useState(true)
  const [dragging, setDragging] = useState<string | null>(null)

  if (volumes.length === 0) return null

  const analisados = new Set((ficha?.volumes ?? []).map((item) => item.volumeId))
  const pendentes = volumes.filter((volume) => !analisados.has(volume.id))
  const todosAnalisados = pendentes.length === 0
  const podeParcial = !ficha?.compatibilizacao && (Boolean(ficha?.parcial) || pendentes.length > 0)
  const visiveis = volumeFoco ? volumes.filter((volume) => volume.id === volumeFoco) : volumes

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

  const ingest = (volumeId: string, list: File[]) => {
    if (!list.length) return
    const types: Record<string, TipoDocumentoAnexo> = {}
    const volumeIds: Record<string, string> = {}
    const flags: Record<string, { volumeRecebidoId?: string; organizacaoInconsistente?: boolean }> = {}
    const avisos: string[] = []
    for (const file of list) {
      const key = getFileKey(file)
      const rota = rotearArquivo(file.name, volumes, volumeId, autoRoute)
      volumeIds[key] = rota.volumeId || volumeId
      types[key] = rota.tipoDocumento
      flags[key] = {
        volumeRecebidoId: rota.volumeRecebidoId,
        organizacaoInconsistente: rota.inconsistente,
      }
      if (rota.inconsistente && rota.volumeSugeridoNome) {
        avisos.push(
          autoRoute
            ? `${file.name} parece ${rota.volumeSugeridoNome} e foi redistribuído. A entrega original continua inconsistente.`
            : `${file.name} parece ${rota.volumeSugeridoNome}, mas ficou neste volume.`,
        )
      }
    }
    setErro(avisos.join(' '))
    const porDestino = new Map<string, File[]>()
    for (const file of list) {
      const dest = volumeIds[getFileKey(file)] || volumeId
      porDestino.set(dest, [...(porDestino.get(dest) ?? []), file])
    }
    for (const [dest, destFiles] of porDestino) {
      void onEnviar(dest, destFiles, { types, volumeIds, flags })
    }
  }

  return (
    <div className="volumes-etapa">
      {!somenteLeitura && (
        <label className="fluxo-checklist" style={{ border: 0, paddingTop: 0 }}>
          <span>Distribuir automaticamente pelo volume correspondente</span>
          <input
            type="checkbox"
            checked={autoRoute}
            onChange={(event) => setAutoRoute(event.target.checked)}
          />
        </label>
      )}
      {erro && <p className="ficha-analise-erro" role="alert">{erro}</p>}
      {visiveis.map((volume) => {
        const doVolume = arquivos.filter((arquivo) => arquivo.volumeId === volume.id)
        const presenca = presencaDoVolume(volume, arquivos, volumes)
        const analisado = analisados.has(volume.id)
        const apontamentos = ficha?.volumes?.find((item) => item.volumeId === volume.id)?.apontamentos
        return (
          <div key={volume.id} className={volumeFoco ? 'fluxo-two-pane' : undefined}>
            <section className="volumes-etapa-bloco card">
              <header>
                <strong>{volume.nome}</strong>
                {analisado ? <span className="fluxo-badge is-ok">Analisado</span> : <span className="fluxo-badge">Sem análise</span>}
              </header>
              {!somenteLeitura && (
                <div
                  className={`fluxo-dropzone${dragging === volume.id ? ' is-dragging' : ''}`}
                  onClick={() => inputRefs.current[volume.id]?.click()}
                  onDragOver={(event) => {
                    event.preventDefault()
                    setDragging(volume.id)
                  }}
                  onDragLeave={() => setDragging(null)}
                  onDrop={(event) => {
                    event.preventDefault()
                    setDragging(null)
                    ingest(volume.id, Array.from(event.dataTransfer.files ?? []))
                  }}
                >
                  <strong>Arraste arquivos aqui ou clique para selecionar</strong>
                  <small>PDF, JPG, PNG, XLSX · o tipo errado de volume não é recusado</small>
                </div>
              )}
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
                  ingest(volume.id, files)
                }}
              />
              {doVolume.length > 0 ? (
                <table className="fluxo-filetable">
                  <thead>
                    <tr>
                      <th>Arquivo</th>
                      <th>Organização</th>
                      {onMoverArquivo && !somenteLeitura ? <th>Mover</th> : null}
                    </tr>
                  </thead>
                  <tbody>
                    {doVolume.map((arquivo) => {
                      const classe = classificarArquivo(arquivo.nome, volumes, volume.id)
                      const inconsistente =
                        arquivo.organizacaoInconsistente || classe.status === 'outro_volume'
                      return (
                        <tr key={arquivo.url || arquivo.nome}>
                          <td>
                            <div>{arquivo.nome}</div>
                            {inconsistente && classe.status === 'outro_volume' && (
                              <small className="fluxo-badge is-warn">
                                Reconhecido como {classe.nome} ({classe.volumeNome})
                              </small>
                            )}
                          </td>
                          <td>
                            {inconsistente ? (
                              <span className="fluxo-badge is-warn">Volume divergente</span>
                            ) : (
                              <span className="fluxo-badge is-ok">Neste volume</span>
                            )}
                          </td>
                          {onMoverArquivo && !somenteLeitura ? (
                            <td>
                              <select
                                className="select-mini"
                                value={volume.id}
                                disabled={ocupado}
                                onChange={(event) => {
                                  const dest = event.target.value
                                  if (dest !== volume.id) void onMoverArquivo(arquivo, dest)
                                }}
                              >
                                {volumes.map((item) => (
                                  <option key={item.id} value={item.id}>
                                    {item.nome}
                                  </option>
                                ))}
                              </select>
                            </td>
                          ) : null}
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              ) : (
                <p className="volumes-etapa-arquivos">Nenhum arquivo neste volume.</p>
              )}
              {!somenteLeitura && (
                <div className="volumes-etapa-acoes">
                  <button type="button" onClick={() => void onAnalisarVolume(volume)} disabled={ocupado}>
                    Analisar este volume
                  </button>
                </div>
              )}
            </section>
            <section className="volumes-etapa-bloco">
              <h3>Checklist de identificação</h3>
              {presenca.map((item) => (
                <div key={item.codigo} className="fluxo-checklist">
                  <span>
                    {item.nome}
                    {item.obrigatorio ? '' : ' (quando aplicável)'}
                  </span>
                  <span className={`fluxo-badge${item.apresentado ? ' is-ok' : ''}`}>
                    {item.apresentado ? 'Identificado' : 'Não identificado'}
                  </span>
                </div>
              ))}
              <p className="volumes-etapa-arquivos">
                A ausência neste carregamento não prova ausência no processo. Documento no volume
                errado continua apresentado.
              </p>
              {apontamentos ? (
                <div className="fluxo-info">{apontamentos}</div>
              ) : (
                <div className="fluxo-info">Execute a análise desta etapa para ver os apontamentos.</div>
              )}
            </section>
          </div>
        )
      })}
      {!somenteLeitura && !volumeFoco && (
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
