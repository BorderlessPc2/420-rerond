import './SplashLoading.css'

type Props = {
  label?: string
}

export default function SplashLoading({ label = 'Carregando' }: Props) {
  if (typeof document !== 'undefined') {
    document.getElementById('boot-splash')?.remove()
  }

  return (
    <div className="splash-loading" role="status" aria-live="polite" aria-busy="true">
      <img src="/logo420.png" alt="Baseinfra" className="splash-loading-logo" width={524} height={160} />
      <span className="splash-loading-bar" aria-hidden />
      <span className="splash-loading-label">{label}</span>
    </div>
  )
}
