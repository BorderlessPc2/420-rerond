import { useEffect, useMemo, useRef, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { Building2, Upload } from 'lucide-react'
import { createSolicitacao } from '../services/solicitacao/solicitacaoService'
import {
  CONCESSIONARIAS,
  getConcessionariaById,
} from '../config/concessionarias'
import {
  getConcessionariaPerfilById,
  listConcessionariasPerfil,
} from '../services/concessionaria/concessionariaService'
import {
  buildConcessionariaOptions,
  findConcessionariaOption,
  type ConcessionariaOption,
} from '../utils/concessionariasOptions'
import {
  NOVA_SOLICITACAO_RETURN,
  type ConcessionariaReturnPayload,
} from '../utils/concessionariaNavigation'
import { updateProcesso } from '../services/processo/processoService'
import ConcessionariaCadastroModal from '../components/ConcessionariaCadastroModal'
import ConcessionariaPerfilResumo from '../components/ConcessionariaPerfilResumo'
import type { ConcessionariaPerfil } from '../models/ConcessionariaPerfil'
import { listTiposAnalise } from '../services/tipoAnalise/tipoAnaliseService'
import type { TipoAnalise } from '../models/TipoAnalise'
import { volumesDoTipo } from '../config/volumesAnalise'
import { classificarArquivo, presencaDoVolume, rotearArquivo, tipoDocumentoDoCodigo } from '../utils/classificarArquivoSurod'
import SolicitacaoFluxoStepper from '../components/solicitacao/SolicitacaoFluxoStepper'
import '../components/solicitacao/SolicitacaoFluxo.css'
import { usePlatformMember } from '../auth/PlatformMemberProvider'
import { podeEscrever } from '../config/platformAcesso'
import {
  buildTiposDocumentoOptions,
  getFileKey,
  resolveTipoDocumentoSelection,
} from '../config/tiposDocumento'
import type { TipoDocumentoAnexo } from '../models/Solicitacao'
import SolicitacaoLoadingSkeleton from '../components/solicitacao/SolicitacaoLoadingSkeleton'
import './NovaSolicitacao.css'
import '../components/ConcessionariaPerfilResumo.css'

type FormData = {
  cliente: string
  clienteId: string
  processoId: string
  interessado: string
  kilometragem: string
  nroProcessoErp: string
  rodovia: string
  nomeConcessionaria: string
  concessionariaId: string
  concessionariaSelect: string
  sentido: string
  ocupacao: string
  municipioEstado: string
  uf: string
  ocupacaoArea: string
  responsavelTecnico: string
  extensao: string
  numeroArt: string
  tipoIntervencaoDetalhado: string
  faseProjeto: string
  analistaResponsavel: string
  memorial: string
  dataRecebimento: string
  numeroRevisao: string
  descricao: string
  tipoRelatorio: string
  tipoAnaliseId: string
  tipoAnaliseDescricao: string
}

const montarDadosObra = (data: FormData) => {
  const tituloPartes = [data.interessado, data.rodovia, data.nomeConcessionaria].filter(Boolean)
  const titulo = tituloPartes.length > 0 ? tituloPartes.join(' - ') : 'Nova solicitação'
  const localizacao = data.rodovia || 'Não informado'
  const descricaoInformada = data.descricao.trim()
  const descricaoDerivada = [
    data.interessado && `Interessado: ${data.interessado}`,
    data.rodovia && `Rodovia: ${data.rodovia}`,
    data.nomeConcessionaria && `Concessionária: ${data.nomeConcessionaria}`,
    data.faseProjeto && `Fase: ${data.faseProjeto}`,
  ].filter(Boolean).join('\n')
  return {
    titulo,
    tipoObra: 'nao_informado',
    localizacao,
    descricao: descricaoInformada || descricaoDerivada || 'Solicitação registrada.',
  }
}

export default function NovaSolicitacao() {
  const navigate = useNavigate()
  const location = useLocation()
  const { membro, legadoSemPerfil } = usePlatformMember()
  const escreve = legadoSemPerfil || podeEscrever(membro)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const [formData, setFormData] = useState<FormData>({
    cliente: '',
    clienteId: '',
    processoId: '',
    interessado: '',
    kilometragem: '',
    nroProcessoErp: '',
    rodovia: '',
    nomeConcessionaria: '',
    concessionariaId: '',
    concessionariaSelect: '',
    sentido: '',
    ocupacao: '',
    municipioEstado: '',
    uf: '',
    ocupacaoArea: '',
    responsavelTecnico: '',
    extensao: '',
    numeroArt: '',
    tipoIntervencaoDetalhado: '',
    faseProjeto: '',
    analistaResponsavel: '',
    memorial: '',
    dataRecebimento: '',
    numeroRevisao: '',
    descricao: '',
    tipoRelatorio: '',
    tipoAnaliseId: '',
    tipoAnaliseDescricao: '',
  })
  const [tiposAnalise, setTiposAnalise] = useState<TipoAnalise[]>([])
  const [fileDocumentLabels, setFileDocumentLabels] = useState<Record<string, string>>({})
  const [concessionariaOptions, setConcessionariaOptions] = useState<ConcessionariaOption[]>(() =>
    buildConcessionariaOptions(),
  )
  const [selectedPerfil, setSelectedPerfil] = useState<ConcessionariaPerfil | null>(null)
  const [showCadastroModal, setShowCadastroModal] = useState(false)
  const [loadingPerfil, setLoadingPerfil] = useState(false)
  const [files, setFiles] = useState<File[]>([])
  const [fileVolumeIds, setFileVolumeIds] = useState<Record<string, string>>({})
  const [fileDocumentTypes, setFileDocumentTypes] = useState<Record<string, TipoDocumentoAnexo>>({})
  /** Valor do <select> (pode ser id custom_* do perfil). */
  const [fileDocumentSelectValues, setFileDocumentSelectValues] = useState<Record<string, string>>({})
  const [fileCodigoEscolhido, setFileCodigoEscolhido] = useState<Record<string, string>>({})
  const tiposDocumentoOptions = useMemo(
    () => buildTiposDocumentoOptions(selectedPerfil?.documentosCustom),
    [selectedPerfil],
  )
  const [isDragging, setIsDragging] = useState(false)
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [passo, setPasso] = useState<'dados' | 'docs' | 'conferir'>('dados')
  const [autoRoute, setAutoRoute] = useState(true)
  const [fileFlags, setFileFlags] = useState<
    Record<string, { volumeRecebidoId?: string; organizacaoInconsistente?: boolean }>
  >({})
  const volumes = useMemo(
    () => volumesDoTipo(
      formData.tipoAnaliseId,
      tiposAnalise.find((tipo) => tipo.id === formData.tipoAnaliseId),
    ),
    [formData.tipoAnaliseId, tiposAnalise],
  )

  const applyPerfilToForm = (perfil: ConcessionariaPerfil) => {
    setSelectedPerfil(perfil)
    setFormData((prev) => ({
      ...prev,
      concessionariaSelect: perfil.id,
      concessionariaId: perfil.id,
      nomeConcessionaria: perfil.nome,
      tipoRelatorio: perfil.tipoProjetoPadrao || prev.tipoRelatorio || 'pit',
      rodovia: prev.rodovia || perfil.rodovia || '',
    }))
    setConcessionariaOptions((prev) => {
      const exists = prev.some((item) => item.id === perfil.id)
      if (exists) return prev
      return [
        ...prev,
        {
          id: perfil.id,
          nome: perfil.nome,
          source: 'firestore',
          perfilCompleto: perfil.perfilCompleto,
          logoUrl: perfil.logoUrl,
          logoDataUrl: perfil.logoDataUrl,
        },
      ]
    })
  }

  const loadPerfilById = async (id: string) => {
    setLoadingPerfil(true)
    try {
      const perfil = await getConcessionariaPerfilById(id)
      if (perfil) applyPerfilToForm(perfil)
    } catch (err) {
      console.error('Erro ao carregar perfil da concessionária:', err)
    } finally {
      setLoadingPerfil(false)
    }
  }

  useEffect(() => {
    let cancelled = false
    const loadProfiles = async () => {
      try {
        const profiles = await listConcessionariasPerfil()
        if (!cancelled) {
          setConcessionariaOptions(buildConcessionariaOptions(profiles))
        }
      } catch (err) {
        console.error('Erro ao carregar concessionárias do Firestore:', err)
      }
    }
    void loadProfiles()
    return () => {
      cancelled = true
    }
  }, [])

  useEffect(() => {
    let cancelled = false
    ;(async () => {
      try {
        const data = await listTiposAnalise()
        if (!cancelled) setTiposAnalise(data)
      } catch (err) {
        console.error('Erro ao carregar tipos de análise:', err)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [])

  useEffect(() => {
    const state = location.state as
      | (ConcessionariaReturnPayload & {
          processoId?: string
          numeroRevisao?: string
          clienteId?: string
          clienteNome?: string
          rodovia?: string
          concessionariaId?: string
          nomeConcessionaria?: string
          tituloProcesso?: string
        })
      | null
    if (!state) return

    if (state.concessionariaId && !state.processoId) {
      void loadPerfilById(state.concessionariaId)
      navigate(location.pathname, { replace: true, state: null })
      return
    }

    if (state.processoId) {
      setFormData((prev) => ({
        ...prev,
        processoId: state.processoId || '',
        numeroRevisao: state.numeroRevisao || prev.numeroRevisao || 'R00',
        clienteId: state.clienteId || prev.clienteId,
        cliente: state.clienteNome || prev.cliente,
        rodovia: state.rodovia || prev.rodovia,
        concessionariaId: state.concessionariaId || prev.concessionariaId,
        concessionariaSelect: state.concessionariaId || prev.concessionariaSelect,
        nomeConcessionaria: state.nomeConcessionaria || prev.nomeConcessionaria,
      }))
      navigate(location.pathname, { replace: true, state: null })
    }
  }, [location.pathname, location.state, navigate])

  const handleInputChange = async (
    e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>,
  ) => {
    const { name, value } = e.target

    if (name === 'concessionariaSelect') {
      const configurada = getConcessionariaById(value)
      if (configurada) {
        setSelectedPerfil(null)
        setFormData((prev) => ({
          ...prev,
          concessionariaSelect: value,
          concessionariaId: configurada.id,
          nomeConcessionaria: configurada.nome,
          tipoRelatorio: prev.tipoRelatorio || 'pit',
        }))
        return
      }

      const perfilFirestore = findConcessionariaOption(concessionariaOptions, value)
      if (perfilFirestore?.source === 'firestore') {
        await loadPerfilById(perfilFirestore.id)
        return
      }

      setSelectedPerfil(null)
      setFormData((prev) => ({
        ...prev,
        concessionariaSelect: value,
        concessionariaId: 'outra',
        nomeConcessionaria: value,
      }))
      return
    }

    if (name === 'tipoAnaliseId' && files.length > 0) {
      const atuais = volumesDoTipo(
        formData.tipoAnaliseId,
        tiposAnalise.find((tipo) => tipo.id === formData.tipoAnaliseId),
      )
      const proximos = volumesDoTipo(
        value,
        tiposAnalise.find((tipo) => tipo.id === value),
      )
      if (atuais.length > 0 || proximos.length > 0) {
        if (!window.confirm('Trocar o tipo reconstrói os volumes. Os arquivos já enviados saem da lista para não misturar volumes. Continuar?')) {
          return
        }
        setFiles([])
        setFileVolumeIds({})
        setFileDocumentTypes({})
        setFileDocumentSelectValues({})
        setFileDocumentLabels({})
      }
    }

    setFormData(prev => {
      if (name === 'ocupacao') {
        return {
          ...prev,
          ocupacao: value,
          ocupacaoArea: '',
        }
      }

      return {
        ...prev,
        [name]: value
      }
    })
  }

  const handleFileDocumentTypeChange = (file: File, value: string) => {
    const key = getFileKey(file)
    const resolved = resolveTipoDocumentoSelection(value, selectedPerfil?.documentosCustom)
    setFileDocumentSelectValues((prev) => ({ ...prev, [key]: value }))
    setFileDocumentTypes((prev) => ({ ...prev, [key]: resolved.tipoDocumento }))
    if (resolved.tipoDocumentoLabel) {
      setFileDocumentLabels((prev) => ({ ...prev, [key]: resolved.tipoDocumentoLabel! }))
    } else if (resolved.tipoDocumento !== 'outro') {
      setFileDocumentLabels((prev) => {
        const next = { ...prev }
        delete next[key]
        return next
      })
    }
  }

  const handleFileSelect = (selectedFiles: FileList | null, volumeId?: string) => {
    if (!selectedFiles) return

    const validFiles = Array.from(selectedFiles).filter(file => {
      const maxSize = 50 * 1024 * 1024
      const validTypes = ['application/pdf', 'image/jpeg', 'image/jpg', 'image/png', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet']
      if (file.size > maxSize) {
        alert(`O arquivo ${file.name} excede o tamanho máximo de 50MB`)
        return false
      }
      if (!validTypes.includes(file.type) && !file.name.toLowerCase().endsWith('.pdf')) {
        alert(`O arquivo ${file.name} não é um tipo válido (PDF, JPG, PNG, XLSX)`)
        return false
      }
      return true
    })

    const aceitos: File[] = []
    const avisos: string[] = []
    for (const file of validFiles) {
      const key = getFileKey(file)
      if (volumes.length > 0) {
        const rota = rotearArquivo(file.name, volumes, volumeId, autoRoute)
        if (rota.volumeId) {
          setFileVolumeIds((prev) => ({ ...prev, [key]: rota.volumeId! }))
        }
        setFileDocumentTypes((prev) => ({ ...prev, [key]: rota.tipoDocumento }))
        if (rota.tipoDocumento !== 'desconhecido') {
          setFileDocumentSelectValues((prev) => ({ ...prev, [key]: rota.tipoDocumento }))
        }
        setFileFlags((prev) => ({
          ...prev,
          [key]: {
            volumeRecebidoId: rota.volumeRecebidoId,
            organizacaoInconsistente: rota.inconsistente,
          },
        }))
        if (rota.inconsistente && rota.volumeSugeridoNome) {
          avisos.push(
            autoRoute
              ? `${file.name} parece ${rota.volumeSugeridoNome} e foi redistribuído.`
              : `${file.name} parece ${rota.volumeSugeridoNome}, mas ficou neste volume.`,
          )
        }
      } else {
        setFileDocumentTypes((prev) => ({ ...prev, [key]: prev[key] ?? 'desconhecido' }))
      }
      aceitos.push(file)
    }
    if (avisos.length) setError(avisos.join(' '))
    setFiles((prev) => [...prev, ...aceitos])
  }

  const handleFileInputChange = (e: React.ChangeEvent<HTMLInputElement>, volumeId?: string) => {
    handleFileSelect(e.target.files, volumeId)
    e.target.value = ''
  }

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault()
    setIsDragging(true)
  }

  const handleDragLeave = (e: React.DragEvent) => {
    e.preventDefault()
    setIsDragging(false)
  }

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault()
    setIsDragging(false)
    handleFileSelect(e.dataTransfer.files)
  }

  const handleRemoveFile = (index: number) => {
    setFiles(prev => {
      const removed = prev[index]
      if (removed) {
        const key = getFileKey(removed)
        setFileDocumentTypes((types) => {
          const next = { ...types }
          delete next[key]
          return next
        })
        setFileFlags((flags) => {
          const next = { ...flags }
          delete next[key]
          return next
        })
      }
      return prev.filter((_, i) => i !== index)
    })
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError(null)

    if (!formData.concessionariaSelect.trim()) {
      setError('Selecione a concessionária.')
      return
    }
    if (!formData.faseProjeto.trim()) {
      setError('Selecione a fase do projeto.')
      return
    }
    if (!formData.interessado.trim()) {
      setError('Informe o interessado.')
      return
    }
    if (!formData.rodovia.trim()) {
      setError('Informe a rodovia.')
      return
    }
    if (!formData.tipoAnaliseId.trim()) {
      setError('Selecione o tipo de análise (ocupação, acesso, PAC ou Outro).')
      return
    }
    if (
      (formData.tipoAnaliseId === 'outro' ||
        tiposAnalise.find((t) => t.id === formData.tipoAnaliseId)?.categoria === 'outro') &&
      !formData.tipoAnaliseDescricao.trim()
    ) {
      setError('Descreva o tipo de análise quando usar Outro.')
      return
    }
    for (const file of files) {
      const key = getFileKey(file)
      const volumeId = fileVolumeIds[key]
      const classe = volumeId ? classificarArquivo(file.name, volumes, volumeId) : null
      if (classe?.status === 'ambiguo' && !fileCodigoEscolhido[key]) {
        setError(`Escolha o documento de "${file.name}". O nome combina com mais de um item.`)
        return
      }
      if (fileDocumentTypes[key] === 'outro' && !fileDocumentLabels[key]?.trim()) {
        setError(`Informe o nome do tipo de documento para "${file.name}" (Outro).`)
        return
      }
    }

    setIsSubmitting(true)

    try {
      const obra = montarDadosObra(formData)
      const tipoSelecionado = tiposAnalise.find((tipo) => tipo.id === formData.tipoAnaliseId)
      const id = await createSolicitacao(
        {
          titulo: obra.titulo,
          tipoObra: obra.tipoObra,
          localizacao: obra.localizacao,
          descricao: obra.descricao,
          status: 'pendente',
          concessionariaId: formData.concessionariaId || null,
          clienteId: null,
          processoId: formData.processoId || null,
          tipoAnaliseId: formData.tipoAnaliseId || null,
          tipoAnaliseDescricao: formData.tipoAnaliseDescricao || null,
          cliente: formData.cliente || undefined,
          interessado: formData.interessado || undefined,
          kilometragem: formData.kilometragem || undefined,
          nroProcessoErp: formData.nroProcessoErp || undefined,
          rodovia: formData.rodovia || undefined,
          nomeConcessionaria: formData.nomeConcessionaria || undefined,
          sentido: formData.sentido || undefined,
          ocupacao: formData.ocupacao || undefined,
          municipioEstado: formData.municipioEstado || undefined,
          uf: formData.uf || undefined,
          ocupacaoArea: formData.ocupacaoArea || undefined,
          responsavelTecnico: formData.responsavelTecnico || undefined,
          extensao: formData.extensao || undefined,
          numeroArt: formData.numeroArt || undefined,
          tipoIntervencaoDetalhado: formData.tipoIntervencaoDetalhado || undefined,
          faseProjeto: formData.faseProjeto || undefined,
          analistaResponsavel: formData.analistaResponsavel || undefined,
          memorial: formData.memorial || undefined,
          dataRecebimento: formData.dataRecebimento || undefined,
          numeroRevisao: formData.numeroRevisao || undefined,
          tipoRelatorio: tipoSelecionado?.tipoRelatorioPadrao,
        },
        files,
        fileDocumentTypes,
        fileDocumentLabels,
        fileVolumeIds,
        fileFlags,
      )

      if (formData.processoId) {
        try {
          await updateProcesso(formData.processoId, {
            revisaoAtual: formData.numeroRevisao || 'R00',
            ultimaSolicitacaoId: id,
            status: 'em_analise',
            clienteId: null,
            clienteNome: formData.cliente || null,
            concessionariaId: formData.concessionariaId || null,
            nomeConcessionaria: formData.nomeConcessionaria || null,
            rodovia: formData.rodovia || null,
          })
        } catch (procErr) {
          console.error('Solicitação criada, mas falhou ao atualizar processo:', procErr)
        }
      }

      navigate('/solicitacao-registrada', {
        state: { solicitacaoId: id, titulo: obra.titulo, processoId: formData.processoId || null },
      })
    } catch (err: any) {
      console.error('Erro ao criar solicitação:', err)
      setError(err.message || 'Erro ao criar solicitação. Tente novamente.')
    } finally {
      setIsSubmitting(false)
    }
  }

  const handleCancel = () => {
    navigate('/solicitacoes')
  }

  const validarDados = () => {
    if (!formData.concessionariaSelect.trim()) return 'Selecione a concessionária.'
    if (!formData.faseProjeto.trim()) return 'Selecione a fase do projeto.'
    if (!formData.interessado.trim()) return 'Informe o interessado.'
    if (!formData.rodovia.trim()) return 'Informe a rodovia.'
    if (!formData.tipoAnaliseId.trim()) return 'Selecione o tipo de análise (ocupação, acesso, PAC ou Outro).'
    if (
      (formData.tipoAnaliseId === 'outro' ||
        tiposAnalise.find((t) => t.id === formData.tipoAnaliseId)?.categoria === 'outro') &&
      !formData.tipoAnaliseDescricao.trim()
    ) {
      return 'Descreva o tipo de análise quando usar Outro.'
    }
    return null
  }

  const irParaDocs = () => {
    const falha = validarDados()
    if (falha) {
      setError(falha)
      return
    }
    setError(null)
    setPasso('docs')
  }

  const openCadastroConcessionaria = () => {
    setShowCadastroModal(true)
  }

  const confirmCadastroConcessionaria = () => {
    setShowCadastroModal(false)
    navigate('/concessionarias/nova', {
      state: {
        returnTo: NOVA_SOLICITACAO_RETURN,
        returnLabel: 'Nova Solicitação',
      },
    })
  }

  if (!escreve) {
    return (
      <div className="nova-solicitacao-container">
        <p>Este acesso é somente leitura.</p>
      </div>
    )
  }

  return (
    <div className="nova-solicitacao-container">
      <ConcessionariaCadastroModal
        open={showCadastroModal}
        onClose={() => setShowCadastroModal(false)}
        onConfirm={confirmCadastroConcessionaria}
      />
      <form onSubmit={handleSubmit} className="nova-solicitacao-form">
        <SolicitacaoFluxoStepper
          steps={[
            { id: 'dados', label: 'Dados gerais' },
            { id: 'docs', label: 'Documentos' },
            { id: 'conferir', label: 'Conferir' },
          ]}
          currentId={passo}
          onSelect={(id) => {
            if (id !== 'dados') {
              const falha = validarDados()
              if (falha) {
                setError(falha)
                return
              }
            }
            setError(null)
            setPasso(id as typeof passo)
          }}
        />
        {passo === 'dados' && formData.processoId ? (
          <div className="form-section" style={{ borderLeft: '3px solid var(--primary, #1a5f4a)', paddingLeft: '1rem' }}>
            <p style={{ margin: 0, fontSize: '0.95rem' }}>
              Vinculado ao processo · revisão <strong>{formData.numeroRevisao || 'R00'}</strong>
            </p>
          </div>
        ) : null}
        {passo === 'dados' && <div className="form-section">
          <h2 className="section-title">Capa da análise</h2>
          <div className="form-row">
            <div className="form-group">
              <label htmlFor="concessionariaSelect">Concessionária</label>
              <select id="concessionariaSelect" name="concessionariaSelect" value={formData.concessionariaSelect} onChange={handleInputChange}>
                <option value="">Selecione...</option>
                {CONCESSIONARIAS.map((item) => (
                  <option key={item.id} value={item.id}>{item.nome}</option>
                ))}
                {concessionariaOptions.filter((item) => item.source === 'firestore').map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.nome}
                    {item.perfilCompleto ? '' : ' (perfil incompleto)'}
                  </option>
                ))}
              </select>
              <button type="button" className="conc-cadastrar-btn" onClick={openCadastroConcessionaria}>
                <Building2 size={18} />
                Cadastrar nova concessionária
              </button>
              {loadingPerfil && (
                <SolicitacaoLoadingSkeleton variant="perfil" label="Carregando perfil da concessionária" />
              )}
              {selectedPerfil && (
                <ConcessionariaPerfilResumo
                  perfil={selectedPerfil}
                  onUpdated={(updated) => {
                    applyPerfilToForm(updated)
                    void listConcessionariasPerfil().then((profiles) => {
                      setConcessionariaOptions(buildConcessionariaOptions(profiles))
                    })
                  }}
                  onEditCompleto={() =>
                    navigate('/concessionarias/nova', {
                      state: { returnTo: NOVA_SOLICITACAO_RETURN, returnLabel: 'Nova Solicitação' },
                    })
                  }
                />
              )}
            </div>
            <div className="form-group">
              <label htmlFor="tipoAnaliseId">Tipo de análise</label>
              <select id="tipoAnaliseId" name="tipoAnaliseId" value={formData.tipoAnaliseId} onChange={handleInputChange}>
                <option value="">Selecione...</option>
                {tiposAnalise.map((tipo) => (
                  <option key={tipo.id} value={tipo.id}>{tipo.nome}</option>
                ))}
              </select>
              {(formData.tipoAnaliseId === 'outro' || tiposAnalise.find((t) => t.id === formData.tipoAnaliseId)?.categoria === 'outro') && (
                <input
                  style={{ marginTop: 8 }}
                  name="tipoAnaliseDescricao"
                  value={formData.tipoAnaliseDescricao}
                  onChange={handleInputChange}
                  placeholder="Descreva o tipo (obrigatório para Outro)"
                />
              )}
            </div>
          </div>
          <div className="form-row">
            <div className="form-group">
              <label htmlFor="faseProjeto">Fase do projeto</label>
              <select id="faseProjeto" name="faseProjeto" value={formData.faseProjeto} onChange={handleInputChange}>
                <option value="">Selecione...</option>
                <option value="Viabilidade">Viabilidade</option>
                <option value="Executivo">Executivo</option>
                <option value="Regularização">Regularização</option>
                <option value="Anuência">Anuência</option>
                <option value="Implantação">Implantação</option>
                <option value="Adequação">Adequação</option>
              </select>
            </div>
            <div className="form-group">
              <label htmlFor="interessado">Interessado</label>
              <input id="interessado" name="interessado" value={formData.interessado} onChange={handleInputChange} placeholder="Nome que vai na capa" />
            </div>
          </div>
          <div className="form-row">
            <div className="form-group">
              <label htmlFor="rodovia">Rodovia</label>
              <input id="rodovia" name="rodovia" value={formData.rodovia} onChange={handleInputChange} placeholder="Ex: BR-101" />
            </div>
            <div className="form-group">
              <label htmlFor="kilometragem">Quilometragem</label>
              <input id="kilometragem" name="kilometragem" value={formData.kilometragem} onChange={handleInputChange} placeholder="Ex: 057+700" />
            </div>
          </div>
          <div className="form-group">
            <label htmlFor="descricao">Observações iniciais (opcional)</label>
            <textarea
              id="descricao"
              name="descricao"
              value={formData.descricao}
              onChange={handleInputChange}
              placeholder="Objeto, localização, peculiaridades da entrega..."
              rows={2}
            />
          </div>
        </div>}

        {passo === 'docs' && <div className="form-section">
          <h2 className="section-title">{volumes.length > 0 ? 'Documentos da entrega' : 'Documentos'}</h2>
          {volumes.length > 0 && (
            <>
              <label className="fluxo-checklist" style={{ border: 0 }}>
                <span>Distribuir automaticamente pelo volume correspondente</span>
                <input type="checkbox" checked={autoRoute} onChange={(e) => setAutoRoute(e.target.checked)} />
              </label>
              <div
                className={`fluxo-dropzone ${isDragging ? 'is-dragging' : ''}`}
                onDragOver={handleDragOver}
                onDragLeave={handleDragLeave}
                onDrop={handleDrop}
                onClick={() => fileInputRef.current?.click()}
              >
                <Upload size={32} />
                <strong>Entrega sem pastas — arraste todos os arquivos aqui</strong>
                <small>A classificação sugere o volume. A desorganização original fica registrada.</small>
              </div>
              <input
                ref={fileInputRef}
                type="file"
                multiple
                accept=".pdf,.jpg,.jpeg,.png,.xlsx"
                onChange={handleFileInputChange}
                style={{ display: 'none' }}
              />
            </>
          )}
          {volumes.length > 0 && volumes.map((volume) => {
            const doVolume = files.filter((file) => fileVolumeIds[getFileKey(file)] === volume.id)
            const presenca = presencaDoVolume(volume, files.map((file) => ({ nome: file.name })), volumes)
            return (
              <div key={volume.id} style={{ marginBottom: 16 }}>
                <h3>{volume.nome} <small>({doVolume.length} arquivo(s))</small></h3>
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
                <button
                  type="button"
                  className="select-files-button"
                  onClick={() => document.getElementById(`arquivos-${volume.id}`)?.click()}
                >
                  Enviar arquivos deste volume
                </button>
                <input
                  id={`arquivos-${volume.id}`}
                  type="file"
                  multiple
                  accept=".pdf,.jpg,.jpeg,.png,.xlsx"
                  style={{ display: 'none' }}
                  onChange={(event) => handleFileInputChange(event, volume.id)}
                />
              </div>
            )
          })}
          {volumes.length === 0 && (
          <div
            className={`upload-area ${isDragging ? 'dragging' : ''}`}
            onDragOver={handleDragOver}
            onDragLeave={handleDragLeave}
            onDrop={handleDrop}
            onClick={() => fileInputRef.current?.click()}
          >
            <Upload size={32} className="upload-icon" />
            <p className="upload-text">Arraste arquivos aqui ou clique para selecionar</p>
            <p className="upload-info">PDF, JPG, PNG, XLSX (máx. 50MB por arquivo)</p>
            <button
              type="button"
              className="select-files-button"
              onClick={(e) => {
                e.stopPropagation()
                fileInputRef.current?.click()
              }}
            >
              Selecionar Arquivos
            </button>
            <input
              ref={fileInputRef}
              type="file"
              multiple
              accept=".pdf,.jpg,.jpeg,.png,.xlsx"
              onChange={handleFileInputChange}
              style={{ display: 'none' }}
            />
          </div>
          )}

          {files.length > 0 && (
            <div className="files-list">
              {files.map((file, index) => {
                const fileKey = getFileKey(file)
                const classeArquivo = fileVolumeIds[fileKey]
                  ? classificarArquivo(file.name, volumes, fileVolumeIds[fileKey])
                  : null
                const ambiguo = classeArquivo?.status === 'ambiguo' && !fileCodigoEscolhido[fileKey]
                return (
                  <div key={fileKey} className="file-item">
                    <span className="file-name">{file.name}</span>
                    {ambiguo && classeArquivo?.status === 'ambiguo' && (
                      <div className="file-ambiguo" role="group" aria-label={`Documento de ${file.name}`}>
                        <span>Este nome combina com mais de um documento. Escolha:</span>
                        {classeArquivo.opcoes.map((opcao) => (
                          <button
                            key={opcao.codigo}
                            type="button"
                            onClick={() => {
                              setFileCodigoEscolhido((prev) => ({ ...prev, [fileKey]: opcao.codigo }))
                              const tipo = tipoDocumentoDoCodigo(opcao.codigo)
                              setFileDocumentTypes((prev) => ({ ...prev, [fileKey]: tipo }))
                              setFileDocumentSelectValues((prev) => ({ ...prev, [fileKey]: tipo }))
                            }}
                          >
                            {opcao.nome}
                          </button>
                        ))}
                      </div>
                    )}
                    {!ambiguo && !(classeArquivo?.status === 'unico' || fileCodigoEscolhido[fileKey]) && (
                      <>
                        <select
                          className="file-type-select"
                          value={
                            fileDocumentSelectValues[fileKey] ??
                            fileDocumentTypes[fileKey] ??
                            'desconhecido'
                          }
                          onChange={(e) => handleFileDocumentTypeChange(file, e.target.value)}
                        >
                          <option value="desconhecido">A IA classifica</option>
                          {tiposDocumentoOptions.filter((opt) => opt.value !== 'desconhecido').map((opt) => (
                            <option key={opt.value} value={opt.value}>
                              {opt.fromPerfil ? `${opt.label} (perfil)` : opt.label}
                            </option>
                          ))}
                        </select>
                        {fileDocumentTypes[fileKey] === 'outro' &&
                          !(selectedPerfil?.documentosCustom ?? []).some(
                            (d) => d.id === fileDocumentSelectValues[fileKey],
                          ) && (
                          <input
                            className="file-type-select"
                            placeholder="Nome do documento"
                            value={fileDocumentLabels[fileKey] || ''}
                            onChange={(e) =>
                              setFileDocumentLabels((prev) => ({
                                ...prev,
                                [fileKey]: e.target.value,
                              }))
                            }
                          />
                        )}
                      </>
                    )}
                    <span className="file-size">
                      {(file.size / (1024 * 1024)).toFixed(2)} MB
                    </span>
                    <button
                      type="button"
                      className="remove-file-button"
                      onClick={() => handleRemoveFile(index)}
                    >
                      ×
                    </button>
                  </div>
                )
              })}
            </div>
          )}
        </div>}

        {passo === 'conferir' && (
          <div className="form-section">
            <h2 className="section-title">Conferir antes de criar</h2>
            <p className="fluxo-info">
              {formData.interessado} · {formData.nomeConcessionaria || formData.concessionariaSelect} · {formData.rodovia}
              {formData.kilometragem ? ` · km ${formData.kilometragem}` : ''} · {formData.faseProjeto}
            </p>
            {volumes.map((volume) => {
              const doVolume = files.filter((file) => fileVolumeIds[getFileKey(file)] === volume.id)
              return (
                <p key={volume.id}>
                  <strong>{volume.nome}:</strong>{' '}
                  {doVolume.length ? doVolume.map((file) => file.name).join(', ') : 'nenhum arquivo'}
                </p>
              )
            })}
            {volumes.length === 0 && <p>{files.length} arquivo(s) na entrega.</p>}
          </div>
        )}

        {error && (
          <div className="form-error" role="alert">
            {error}
          </div>
        )}

        <div className="form-actions">
          <button
            type="button"
            className="btn-cancelar"
            onClick={passo === 'dados' ? handleCancel : () => setPasso(passo === 'conferir' ? 'docs' : 'dados')}
          >
            {passo === 'dados' ? 'Cancelar' : 'Etapa anterior'}
          </button>
          {passo !== 'conferir' ? (
            <button
              type="button"
              className="btn-criar"
              onClick={() => (passo === 'dados' ? irParaDocs() : setPasso('conferir'))}
            >
              Próxima etapa
            </button>
          ) : (
            <button
              type="submit"
              className="btn-criar"
              disabled={isSubmitting}
            >
              {isSubmitting ? 'Salvando...' : 'Criar processo e Análise 01'}
            </button>
          )}
        </div>
      </form>
    </div>
  )
}
