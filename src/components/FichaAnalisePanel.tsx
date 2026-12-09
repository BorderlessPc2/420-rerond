import { useMemo, useState } from 'react'
import type { FichaAnalise, FichaIdentificacao } from '../models/Solicitacao'
import { fichaInicial, secaoDaFicha, substituirSecao, textoFicha } from '../utils/fichaAnalise'
import { updateSolicitacao } from '../services/solicitacao/solicitacaoService'
import { gerarPdfFicha } from '../services/relatorio/gerarPdfFicha'
import { useAuth } from '../auth/AuthProvider'

type Props = {
  solicitacaoId?: string
  titulo: string
  fichaSalva?: FichaAnalise | null
  checklist?: string | null
  identificacao: FichaIdentificacao
  somenteLeitura?: boolean
  onSalva?: (ficha: FichaAnalise) => void
}

const CAMPOS: Array<{ key: keyof FichaIdentificacao; label: string }> = [
  { key: 'concessionaria', label: 'Concessionária' },
  { key: 'tipoProjeto', label: 'Tipo de projeto' },
  { key: 'fase', label: 'Fase' },
  { key: 'interessado', label: 'Interessado' },
  { key: 'rodovia', label: 'Rodovia' },
  { key: 'kilometragem', label: 'Quilometragem' },
  { key: 'municipio', label: 'Município' },
  { key: 'uf', label: 'UF' },
  { key: 'numeroArt', label: 'ART' },
  { key: 'responsavelTecnico', label: 'Responsável técnico' },
]

export default function FichaAnalisePanel({
  solicitacaoId,
  titulo,
  fichaSalva,
  checklist,
  identificacao,
  somenteLeitura,
  onSalva,
}: Props) {
  const { user } = useAuth()
  const base = useMemo(
    () => fichaInicial({ salva: fichaSalva, checklist, identificacao }),
    [fichaSalva, checklist, identificacao],
  )
  const [ficha, setFicha] = useState<FichaAnalise>(base)
  const [secao, setSecao] = useState('apontamentos')
  const [salvando, setSalvando] = useState(false)
  const [erro, setErro] = useState<string | null>(null)
  const [aviso, setAviso] = useState<string | null>(null)

  const secoes = [
    { id: 'apontamentos', label: 'Apontamentos' },
    ...(ficha.volumes ?? []).map((volume) => ({ id: volume.volumeId, label: volume.nome })),
    ...(ficha.compatibilizacao ? [{ id: 'compatibilizacao', label: 'Compatibilização' }] : []),
  ]

  const salvar = async (proxima: FichaAnalise) => {
    if (!solicitacaoId || somenteLeitura) return
    setSalvando(true)
    setErro(null)
    try {
      const gravada: FichaAnalise = {
        ...proxima,
        editadoEm: new Date().toISOString(),
        editadoPor: user?.email ?? user?.uid ?? undefined,
      }
      await updateSolicitacao(solicitacaoId, { fichaAnalise: gravada })
      setFicha(gravada)
      onSalva?.(gravada)
      setAviso('Ficha salva.')
    } catch (err) {
      setErro(err instanceof Error ? err.message : 'Não foi possível salvar a ficha.')
    } finally {
      setSalvando(false)
    }
  }

  const exportar = async () => {
    const bytes = await gerarPdfFicha(ficha, titulo)
    const blob = new Blob([bytes.buffer as ArrayBuffer], { type: 'application/pdf' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = `${(titulo || 'ficha').replace(/[^\w\-]+/g, '_')}.pdf`
    link.click()
    URL.revokeObjectURL(url)
  }

  const gerarDeNovo = () => {
    const texto = secao === 'apontamentos'
      ? fichaInicial({ checklist, identificacao }).apontamentos
      : secaoDaFicha(fichaInicial({ checklist, identificacao }), secao)
    const nome = secoes.find((item) => item.id === secao)?.label ?? 'esta seção'
    if (!window.confirm(`Gerar de novo substitui o texto de ${nome}. Continuar?`)) return
    const proxima = substituirSecao(ficha, secao, texto)
    setFicha(proxima)
    void salvar(proxima)
  }

  return (
    <div className="ficha-analise">
      {ficha.parcial && <p className="ficha-analise-parcial">Parcial — ainda há volume sem análise.</p>}
      <div className="ficha-analise-grid">
        {CAMPOS.map((campo) => (
          <label key={campo.key}>
            {campo.label}
            <input
              value={ficha.identificacao[campo.key] ?? ''}
              disabled={somenteLeitura}
              onChange={(event) =>
                setFicha((atual) => ({
                  ...atual,
                  identificacao: { ...atual.identificacao, [campo.key]: event.target.value },
                }))
              }
            />
          </label>
        ))}
      </div>
      <div className="ficha-analise-secao">
        {secoes.length > 1 && (
          <label>
            Seção
            <select value={secao} onChange={(event) => setSecao(event.target.value)}>
              {secoes.map((item) => (
                <option key={item.id} value={item.id}>{item.label}</option>
              ))}
            </select>
          </label>
        )}
        <label>
          Apontamentos
          <textarea
            rows={14}
            value={secaoDaFicha(ficha, secao)}
            disabled={somenteLeitura}
            onChange={(event) => setFicha((atual) => substituirSecao(atual, secao, event.target.value))}
          />
        </label>
      </div>
      {erro && <p className="ficha-analise-erro" role="alert">{erro}</p>}
      {aviso && <p className="ficha-analise-aviso">{aviso}</p>}
      <div className="ficha-analise-acoes">
        {!somenteLeitura && (
          <button type="button" onClick={() => void salvar(ficha)} disabled={salvando || !solicitacaoId}>
            {salvando ? 'Salvando…' : 'Salvar'}
          </button>
        )}
        <button type="button" onClick={() => void exportar()}>Exportar PDF</button>
        {!somenteLeitura && (
          <button type="button" onClick={gerarDeNovo}>Gerar de novo</button>
        )}
      </div>
      <pre className="ficha-analise-preview">{textoFicha(ficha)}</pre>
    </div>
  )
}
