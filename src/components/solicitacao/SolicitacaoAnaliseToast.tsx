import './SolicitacaoAnaliseToast.css'

type Props = {
  titulo: string
  progresso: number
  encerrando?: boolean
  onContinuar: () => void
  onEncerrar: () => void
}

export default function SolicitacaoAnaliseToast({
  titulo,
  progresso,
  encerrando = false,
  onContinuar,
  onEncerrar,
}: Props) {
  const nome = titulo.trim() || 'esta solicitação'
  return (
    <div className="solicitacao-toast" role="status" aria-live="polite">
      <p className="solicitacao-toast-titulo">A análise parou de avançar</p>
      <p className="solicitacao-toast-texto">
        {nome} está em {progresso}% e não mudou. A lista segue disponível. A execução continua em segundo plano até você encerrar.
      </p>
      <div className="solicitacao-toast-acoes">
        <button type="button" className="solicitacao-toast-btn solicitacao-toast-btn-quiet" onClick={onContinuar}>
          Continuar na lista
        </button>
        <button type="button" className="solicitacao-toast-btn" onClick={onEncerrar} disabled={encerrando}>
          {encerrando ? 'Encerrando…' : 'Encerrar análise'}
        </button>
      </div>
    </div>
  )
}
