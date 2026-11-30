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
import type { Cliente } from '../models/Cliente'
import { getClienteDisplayName } from '../models/Cliente'
import { listClientes } from '../services/cliente/clienteService'
import {
  buildTiposDocumentoOptions,
  getFileKey,
  resolveTipoDocumentoSelection,
} from '../config/tiposDocumento'
import type { TipoDocumentoAnexo } from '../models/Solicitacao'
import SolicitacaoLoadingSkeleton from '../components/solicitacao/SolicitacaoLoadingSkeleton'
import './NovaSolicitacao.css'
import '../components/ConcessionariaPerfilResumo.css'

const CLIENTE_OUTRO_VALUE = '__outro__'

const TIPOS_PROJETO_NORMATIVO = [
  { value: '', label: 'Não informado (a IA infere automaticamente)' },
  { value: 'pit', label: 'PIT — Projeto de Interesse de Terceiros' },
  { value: 'obra_per', label: 'Obra prevista no PER' },
  { value: 'obra_nao_per', label: 'Obra não prevista no PER' },
] as const

const CLASSIFICACOES = [
  { value: 'tipo_01_acesso', label: 'Tipo 01 - ACESSO' },
  { value: 'tipo_02_ocupacao', label: 'Tipo 02 - OCUPAÇÃO' },
  { value: 'tipo_03_publicidade', label: 'Tipo 03 - PUBLICIDADE' },
] as const

const PORTES_POR_CLASSIFICACAO: Record<string, string[]> = {
  tipo_01_acesso: ['VMD < 10', '10 < VMD < 200', 'VMD > 200'],
  tipo_02_ocupacao: [
    '0 - 100 m²',
    '101 - 1.000 m²',
    '1.001 - 10.000 m²',
    'Acima de 10.001 m²',
  ],
  tipo_03_publicidade: ['Simples', 'Energizado', 'Pórtico e Semi-Pórtico'],
}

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
  const classificacao =
    CLASSIFICACOES.find((item) => item.value === data.ocupacao)?.label ?? data.ocupacao

  const tituloPartes = [data.cliente, data.rodovia, data.nomeConcessionaria].filter(Boolean)
  const titulo =
    tituloPartes.length > 0 ? tituloPartes.join(' - ') : 'Nova solicitação'

  const localizacaoPartes = [data.rodovia, data.kilometragem, data.municipioEstado].filter(Boolean)
  const localizacao =
    localizacaoPartes.length > 0 ? localizacaoPartes.join(' | ') : 'Não informado'

  const descricaoInformada = data.descricao.trim()
  const descricaoPartes = [
    data.cliente && `Cliente: ${data.cliente}`,
    data.rodovia && `Rodovia: ${data.rodovia}`,
    data.kilometragem && `Kilometragem: ${data.kilometragem}`,
    classificacao && `Classificação: ${classificacao}`,
    data.ocupacaoArea && `Porte: ${data.ocupacaoArea}`,
    data.nomeConcessionaria && `Concessionária: ${data.nomeConcessionaria}`,
    data.faseProjeto && `Fase: ${data.faseProjeto}`,
    data.numeroRevisao && `Revisão: ${data.numeroRevisao}`,
  ].filter(Boolean)
  const descricaoDerivada =
    descricaoPartes.length > 0
      ? descricaoPartes.join('\n')
      : 'Solicitação registrada a partir do overview do cliente.'

  return {
    titulo,
    tipoObra: data.ocupacao || 'nao_informado',
    localizacao,
    descricao: descricaoInformada || descricaoDerivada,
  }
}

export default function NovaSolicitacao() {
  const navigate = useNavigate()
  const location = useLocation()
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
  const [clientes, setClientes] = useState<Cliente[]>([])
  const [tiposAnalise, setTiposAnalise] = useState<TipoAnalise[]>([])
  const [fileDocumentLabels, setFileDocumentLabels] = useState<Record<string, string>>({})
  const [concessionariaOptions, setConcessionariaOptions] = useState<ConcessionariaOption[]>(() =>
    buildConcessionariaOptions(),
  )
  const [selectedPerfil, setSelectedPerfil] = useState<ConcessionariaPerfil | null>(null)
  const [showCadastroModal, setShowCadastroModal] = useState(false)
  const [loadingPerfil, setLoadingPerfil] = useState(false)
  const [files, setFiles] = useState<File[]>([])
  const [fileDocumentTypes, setFileDocumentTypes] = useState<Record<string, TipoDocumentoAnexo>>({})
  /** Valor do <select> (pode ser id custom_* do perfil). */
  const [fileDocumentSelectValues, setFileDocumentSelectValues] = useState<Record<string, string>>({})
  const tiposDocumentoOptions = useMemo(
    () => buildTiposDocumentoOptions(selectedPerfil?.documentosCustom),
    [selectedPerfil],
  )
  const [isDragging, setIsDragging] = useState(false)
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const portesDisponiveis = PORTES_POR_CLASSIFICACAO[formData.ocupacao] ?? []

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
    const loadClientesCadastrados = async () => {
      try {
        const data = await listClientes()
        if (!cancelled) setClientes(data)
      } catch (err) {
        console.error('Erro ao carregar clientes:', err)
      }
    }
    void loadClientesCadastrados()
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

  const handleClienteSelect = (clienteId: string) => {
    if (!clienteId) {
      setFormData((prev) => ({ ...prev, clienteId: '', cliente: '' }))
      return
    }
    if (clienteId === CLIENTE_OUTRO_VALUE) {
      setFormData((prev) => ({ ...prev, clienteId: CLIENTE_OUTRO_VALUE, cliente: '' }))
      return
    }
    const found = clientes.find((item) => item.id === clienteId)
    if (!found) return
    setFormData((prev) => ({
      ...prev,
      clienteId: found.id,
      cliente: getClienteDisplayName(found),
    }))
  }

  const clienteSelectValue =
    formData.clienteId === CLIENTE_OUTRO_VALUE
      ? CLIENTE_OUTRO_VALUE
      : formData.clienteId && clientes.some((item) => item.id === formData.clienteId)
        ? formData.clienteId
        : formData.cliente && !formData.clienteId
          ? CLIENTE_OUTRO_VALUE
          : formData.clienteId || ''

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

  const handleFileSelect = (selectedFiles: FileList | null) => {
    if (!selectedFiles) return

    const validFiles = Array.from(selectedFiles).filter(file => {
      const maxSize = 50 * 1024 * 1024 // 50MB
      const validTypes = ['application/pdf', 'image/jpeg', 'image/jpg', 'image/png', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet']
      
      if (file.size > maxSize) {
        alert(`O arquivo ${file.name} excede o tamanho máximo de 50MB`)
        return false
      }
      
      if (!validTypes.includes(file.type)) {
        alert(`O arquivo ${file.name} não é um tipo válido (PDF, JPG, PNG, XLSX)`)
        return false
      }
      
      return true
    })

    setFiles(prev => [...prev, ...validFiles])
    validFiles.forEach((file) => {
      const key = getFileKey(file)
      setFileDocumentTypes((prev) => ({ ...prev, [key]: prev[key] ?? 'desconhecido' }))
    })
  }

  const handleFileInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    handleFileSelect(e.target.files)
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
      }
      return prev.filter((_, i) => i !== index)
    })
  }

  const resolveClienteIdPersistido = () => {
    if (!formData.clienteId || formData.clienteId === CLIENTE_OUTRO_VALUE) return null
    return formData.clienteId
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError(null)

    if (clienteSelectValue === CLIENTE_OUTRO_VALUE && !formData.cliente.trim()) {
      setError('Informe o nome do cliente em Outro, ou selecione um cliente cadastrado.')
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
      if (fileDocumentTypes[key] === 'outro' && !fileDocumentLabels[key]?.trim()) {
        setError(`Informe o nome do tipo de documento para "${file.name}" (Outro).`)
        return
      }
    }

    setIsSubmitting(true)

    try {
      const obra = montarDadosObra(formData)
      const clienteIdPersistido = resolveClienteIdPersistido()
      const id = await createSolicitacao(
        {
          titulo: obra.titulo,
          tipoObra: obra.tipoObra,
          localizacao: obra.localizacao,
          descricao: obra.descricao,
          status: 'pendente',
          concessionariaId: formData.concessionariaId || null,
          clienteId: clienteIdPersistido,
          processoId: formData.processoId || null,
          tipoAnaliseId: formData.tipoAnaliseId || null,
          tipoAnaliseDescricao: formData.tipoAnaliseDescricao || null,
          cliente: formData.cliente || undefined,
          interessado: formData.interessado || formData.cliente || undefined,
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
          tipoRelatorio: (formData.tipoRelatorio || undefined) as any,
        },
        files,
        fileDocumentTypes,
        fileDocumentLabels,
      )

      if (formData.processoId) {
        try {
          await updateProcesso(formData.processoId, {
            revisaoAtual: formData.numeroRevisao || 'R00',
            ultimaSolicitacaoId: id,
            status: 'em_analise',
            clienteId: clienteIdPersistido,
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

  return (
    <div className="nova-solicitacao-container">
      <ConcessionariaCadastroModal
        open={showCadastroModal}
        onClose={() => setShowCadastroModal(false)}
        onConfirm={confirmCadastroConcessionaria}
      />
      <form onSubmit={handleSubmit} className="nova-solicitacao-form">
        {formData.processoId ? (
          <div className="form-section" style={{ borderLeft: '3px solid var(--primary, #1a5f4a)', paddingLeft: '1rem' }}>
            <p style={{ margin: 0, fontSize: '0.95rem' }}>
              Vinculado ao processo · revisão <strong>{formData.numeroRevisao || 'R00'}</strong>
            </p>
          </div>
        ) : null}
        {/* Seção Overview Dados do cliente */}
        <div className="form-section">
          <h2 className="section-title">Overview Dados do cliente</h2>
          
          <div className="form-row">
            <div className="form-group">
              <label htmlFor="clienteSelect">Cliente</label>
              <select
                id="clienteSelect"
                value={clienteSelectValue}
                onChange={(e) => handleClienteSelect(e.target.value)}
              >
                <option value="">Selecione um cliente...</option>
                {clientes.map((item) => (
                  <option key={item.id} value={item.id}>
                    {getClienteDisplayName(item)}
                    {item.cnpj ? ` — ${item.cnpj}` : ''}
                  </option>
                ))}
                <option value={CLIENTE_OUTRO_VALUE}>Outro...</option>
              </select>
              {clienteSelectValue === CLIENTE_OUTRO_VALUE ? (
                <input
                  type="text"
                  id="cliente"
                  name="cliente"
                  value={formData.cliente}
                  onChange={handleInputChange}
                  placeholder="Informe o nome do cliente"
                  style={{ marginTop: '0.5rem' }}
                />
              ) : null}
              <p className="add-concessionaria-hint">
                Não encontrou?{' '}
                <button
                  type="button"
                  className="link-button"
                  onClick={() => navigate('/clientes')}
                >
                  Cadastrar cliente
                </button>
                {' '}ou use Outro para casos pontuais.
              </p>
            </div>
            <div className="form-group">
              <label htmlFor="interessado">Interessado</label>
              <input
                type="text"
                id="interessado"
                name="interessado"
                value={formData.interessado}
                onChange={handleInputChange}
                placeholder="Ex: EDP Espírito Santo Distribuição de Energia S.A."
              />
            </div>
          </div>

          <div className="form-row">
            <div className="form-group">
              <label htmlFor="kilometragem">Kilometragem</label>
              <input
                type="text"
                id="kilometragem"
                name="kilometragem"
                value={formData.kilometragem}
                onChange={handleInputChange}
                placeholder="Ex: km 123+424"
              />
            </div>
            <div className="form-group">
              <label htmlFor="extensao">Extensão</label>
              <input
                type="text"
                id="extensao"
                name="extensao"
                value={formData.extensao}
                onChange={handleInputChange}
                placeholder="Ex: 145,25 m"
              />
            </div>
          </div>

          <div className="form-row">
            <div className="form-group">
              <label htmlFor="rodovia">Rodovia</label>
              <input
                type="text"
                id="rodovia"
                name="rodovia"
                value={formData.rodovia}
                onChange={handleInputChange}
                placeholder="Ex: BR-277"
              />
            </div>
            <div className="form-group">
              <label htmlFor="numeroRevisao">Número da Revisão</label>
              <input
                type="text"
                id="numeroRevisao"
                name="numeroRevisao"
                value={formData.numeroRevisao}
                onChange={handleInputChange}
                placeholder="Ex: R00"
              />
            </div>
          </div>

          <div className="form-row">
            <div className="form-group">
              <label htmlFor="concessionariaSelect">Concessionária</label>
              <select
                id="concessionariaSelect"
                name="concessionariaSelect"
                value={formData.concessionariaSelect}
                onChange={handleInputChange}
              >
                <option value="">Selecione...</option>
                {CONCESSIONARIAS.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.nome}
                  </option>
                ))}
                {concessionariaOptions
                  .filter((item) => item.source === 'firestore')
                  .map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.nome}
                      {item.perfilCompleto ? '' : ' (perfil incompleto)'}
                    </option>
                  ))}
              </select>

              <button
                type="button"
                className="conc-cadastrar-btn"
                onClick={openCadastroConcessionaria}
              >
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
                      state: {
                        returnTo: NOVA_SOLICITACAO_RETURN,
                        returnLabel: 'Nova Solicitação',
                      },
                    })
                  }
                />
              )}
            </div>
            <div className="form-group">
              <label htmlFor="sentido">Sentido</label>
              <input
                type="text"
                id="sentido"
                name="sentido"
                value={formData.sentido}
                onChange={handleInputChange}
                placeholder="Ex: C/D"
              />
            </div>
          </div>

          <div className="form-row">
            <div className="form-group">
              <label htmlFor="ocupacao">Classificação</label>
              <select
                id="ocupacao"
                name="ocupacao"
                value={formData.ocupacao}
                onChange={handleInputChange}
              >
                <option value="">Selecione...</option>
                {CLASSIFICACOES.map((classificacao) => (
                  <option key={classificacao.value} value={classificacao.value}>
                    {classificacao.label}
                  </option>
                ))}
              </select>
            </div>
            <div className="form-group">
              <label htmlFor="ocupacaoArea">Porte</label>
              <select
                id="ocupacaoArea"
                name="ocupacaoArea"
                value={formData.ocupacaoArea}
                onChange={handleInputChange}
                disabled={!formData.ocupacao}
              >
                <option value="">
                  {formData.ocupacao ? 'Selecione...' : 'Selecione a classificação primeiro'}
                </option>
                {portesDisponiveis.map((porte) => (
                  <option key={porte} value={porte}>
                    {porte}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="form-row">
            <div className="form-group">
              <label htmlFor="municipioEstado">Município - Estado</label>
              <input
                type="text"
                id="municipioEstado"
                name="municipioEstado"
                value={formData.municipioEstado}
                onChange={handleInputChange}
                placeholder="Ex: Sooretama - ES"
              />
            </div>
            <div className="form-group">
              <label htmlFor="uf">UF</label>
              <input
                type="text"
                id="uf"
                name="uf"
                value={formData.uf}
                onChange={handleInputChange}
                placeholder="Ex: ES"
                maxLength={2}
              />
            </div>
          </div>

          <div className="form-row">
            <div className="form-group">
              <label htmlFor="tipoIntervencaoDetalhado">Tipo de intervenção detalhado</label>
              <input
                type="text"
                id="tipoIntervencaoDetalhado"
                name="tipoIntervencaoDetalhado"
                value={formData.tipoIntervencaoDetalhado}
                onChange={handleInputChange}
                placeholder="Ex: ocupação de faixa e travessia aérea..."
              />
            </div>
            <div className="form-group">
              <label htmlFor="numeroArt">Número da ART</label>
              <input
                type="text"
                id="numeroArt"
                name="numeroArt"
                value={formData.numeroArt}
                onChange={handleInputChange}
                placeholder="Ex: ART-123456"
              />
            </div>
          </div>

          <div className="form-row">
            <div className="form-group">
              <label htmlFor="responsavelTecnico">Responsável Técnico</label>
              <input
                type="text"
                id="responsavelTecnico"
                name="responsavelTecnico"
                value={formData.responsavelTecnico}
                onChange={handleInputChange}
                placeholder="Ex: Rerond Goulart Carvalho"
              />
            </div>
            <div className="form-group" />
          </div>

          <div className="form-row">
            <div className="form-group">
              <label htmlFor="faseProjeto">Fase do Projeto</label>
              <select
                id="faseProjeto"
                name="faseProjeto"
                value={formData.faseProjeto}
                onChange={handleInputChange}
              >
                <option value="">Selecione...</option>
                <option value="Executivo">Executivo</option>
                <option value="Viabilidade">Viabilidade</option>
              </select>
            </div>
            <div className="form-group">
              <label htmlFor="analistaResponsavel">Analista Responsável</label>
              <input
                type="text"
                id="analistaResponsavel"
                name="analistaResponsavel"
                value={formData.analistaResponsavel}
                onChange={handleInputChange}
                placeholder="Ex: andreia_admin"
              />
            </div>
          </div>

          <div className="form-row">
            <div className="form-group">
              <label htmlFor="tipoAnaliseId">Tipo de análise *</label>
              <select
                id="tipoAnaliseId"
                name="tipoAnaliseId"
                value={formData.tipoAnaliseId}
                onChange={handleInputChange}
              >
                <option value="">Selecione...</option>
                {tiposAnalise.map((tipo) => (
                  <option key={tipo.id} value={tipo.id}>
                    {tipo.nome}
                  </option>
                ))}
              </select>
              {(formData.tipoAnaliseId === 'outro' ||
                tiposAnalise.find((t) => t.id === formData.tipoAnaliseId)?.categoria ===
                  'outro') && (
                <input
                  style={{ marginTop: 8 }}
                  name="tipoAnaliseDescricao"
                  value={formData.tipoAnaliseDescricao}
                  onChange={handleInputChange}
                  placeholder="Descreva o tipo (obrigatório para Outro)"
                />
              )}
            </div>
            <div className="form-group">
              <label htmlFor="tipoRelatorio">Tipo de Projeto Normativo</label>
              <select
                id="tipoRelatorio"
                name="tipoRelatorio"
                value={formData.tipoRelatorio}
                onChange={handleInputChange}
              >
                {TIPOS_PROJETO_NORMATIVO.map((tipo) => (
                  <option key={tipo.value} value={tipo.value}>
                    {tipo.label}
                  </option>
                ))}
              </select>
            </div>
            <div className="form-group">
              <label htmlFor="nroProcessoErp">Nro Processo ERP</label>
              <input
                type="text"
                id="nroProcessoErp"
                name="nroProcessoErp"
                value={formData.nroProcessoErp}
                onChange={handleInputChange}
                placeholder="Ex: ERP-2025-001"
              />
            </div>
          </div>

          <div className="form-row">
            <div className="form-group">
              <label htmlFor="memorial">Memorial</label>
              <select
                id="memorial"
                name="memorial"
                value={formData.memorial}
                onChange={handleInputChange}
              >
                <option value="">Selecione...</option>
                <option value="sim">Sim</option>
                <option value="nao">Não</option>
              </select>
            </div>
            <div className="form-group">
              <label htmlFor="dataRecebimento">Data de Recebimento</label>
              <input
                type="date"
                id="dataRecebimento"
                name="dataRecebimento"
                value={formData.dataRecebimento}
                onChange={handleInputChange}
              />
            </div>
          </div>
        </div>

        {/* Seção Documentos e Imagens */}
        <div className="form-section">
          <h2 className="section-title">Documentos e Imagens</h2>
          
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

          {files.length > 0 && (
            <div className="files-list">
              {files.map((file, index) => {
                const fileKey = getFileKey(file)
                return (
                  <div key={fileKey} className="file-item">
                    <span className="file-name">{file.name}</span>
                    <select
                      className="file-type-select"
                      value={
                        fileDocumentSelectValues[fileKey] ??
                        fileDocumentTypes[fileKey] ??
                        'desconhecido'
                      }
                      onChange={(e) => handleFileDocumentTypeChange(file, e.target.value)}
                    >
                      {tiposDocumentoOptions.map((opt) => (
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
        </div>

        <div className="form-section">
          <div className="form-group">
            <label htmlFor="descricao">Descrição</label>
            <textarea
              id="descricao"
              name="descricao"
              value={formData.descricao}
              onChange={handleInputChange}
              placeholder="Descreva o escopo da obra e os principais elementos do projeto..."
              rows={5}
            />
          </div>
        </div>

        {error && (
          <div className="form-error" role="alert">
            {error}
          </div>
        )}

        {/* Botões de Ação */}
        <div className="form-actions">
          <button
            type="button"
            className="btn-cancelar"
            onClick={handleCancel}
          >
            Cancelar
          </button>
          <button
            type="submit"
            className="btn-criar"
            disabled={isSubmitting}
          >
            {isSubmitting ? 'Salvando...' : 'Criar Solicitação'}
          </button>
        </div>
      </form>
    </div>
  )
}
