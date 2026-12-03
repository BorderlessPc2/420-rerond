import { useEffect, useId, useRef, useState, type InputHTMLAttributes } from 'react'
import {
  dataBrCompleta,
  dataBrParaIso,
  isoParaDataBr,
  mascaraEntradaDataBr,
} from '../../utils/dataInputBr'

type Props = Omit<InputHTMLAttributes<HTMLInputElement>, 'type' | 'value' | 'defaultValue' | 'onChange'> & {
  /** Valor ISO AAAA-MM-DD (controlado). */
  value?: string
  /** Valor ISO inicial (não controlado). */
  defaultValue?: string
  onChange?: (iso: string) => void
}

export default function InputDataGestao({
  value,
  defaultValue,
  onChange,
  name,
  required,
  className,
  id,
  disabled,
  ...rest
}: Props) {
  const autoId = useId()
  const inputId = id ?? autoId
  const inputRef = useRef<HTMLInputElement>(null)
  const controlado = value !== undefined
  const [texto, setTexto] = useState(() => isoParaDataBr(controlado ? value : defaultValue))

  useEffect(() => {
    if (!controlado) return
    setTexto(isoParaDataBr(value))
  }, [controlado, value])

  const iso = dataBrParaIso(texto) ?? ''

  const atualizar = (bruto: string) => {
    const mascarado = mascaraEntradaDataBr(bruto)
    setTexto(mascarado)
    const convertido = dataBrParaIso(mascarado)
    if (convertido !== null) onChange?.(convertido)
    else if (mascarado === '') onChange?.('')
    inputRef.current?.setCustomValidity('')
  }

  const validar = () => {
    const el = inputRef.current
    if (!el) return
    if (texto && !iso) {
      if (controlado && value) setTexto(isoParaDataBr(value))
      else {
        setTexto('')
        onChange?.('')
      }
    }
    if (!required) {
      el.setCustomValidity('')
      return
    }
    if (!texto.trim()) {
      el.setCustomValidity('Informe a data.')
      return
    }
    if (!dataBrCompleta(texto)) {
      el.setCustomValidity('Informe uma data válida (DD/MM/AAAA).')
      return
    }
    el.setCustomValidity('')
  }

  return (
    <>
      <input
        {...rest}
        ref={inputRef}
        id={inputId}
        type="text"
        inputMode="numeric"
        autoComplete="off"
        placeholder="DD/MM/AAAA"
        maxLength={10}
        className={['gestao-input-data', className].filter(Boolean).join(' ')}
        value={texto}
        disabled={disabled}
        required={required}
        onChange={(event) => atualizar(event.target.value)}
        onBlur={validar}
        onPaste={(event) => {
          const colado = event.clipboardData.getData('text')
          if (/^\d{4}-\d{2}-\d{2}$/.test(colado.trim())) {
            event.preventDefault()
            atualizar(isoParaDataBr(colado.trim()))
            return
          }
          if (/^\d{2}\/\d{2}\/\d{4}$/.test(colado.trim())) {
            event.preventDefault()
            atualizar(colado.trim())
          }
        }}
      />
      {name ? <input type="hidden" name={name} value={iso} disabled={disabled} /> : null}
    </>
  )
}