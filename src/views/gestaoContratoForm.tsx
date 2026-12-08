import InputDataGestao from '../components/gestao/InputDataGestao'
import { nomeGestao } from './gestaoUi'
import type { ContratoInput, SituacaoContrato } from '../services/gestaoContratos'
import SelectDropdown from '../components/ui/selectDropdown'

type ContratoFormFieldsProps = {
  value: ContratoInput
  onChange: (next: ContratoInput) => void
  idPrefix: string
}

const situacoes: SituacaoContrato[] = ['ativo', 'suspenso', 'encerrado']

export function ContratoFormFields({ value, onChange, idPrefix }: ContratoFormFieldsProps) {
  const set = <K extends keyof ContratoInput>(key: K, field: ContratoInput[K]) => onChange({ ...value, [key]: field })
  return <>
    <label htmlFor={`${idPrefix}-nome`}>Nome do contrato<input id={`${idPrefix}-nome`} name="nome" required value={value.nome} onChange={(event) => set('nome', event.target.value)} /></label>
    <label htmlFor={`${idPrefix}-numero`}>Número<input id={`${idPrefix}-numero`} name="numero" value={value.numero ?? ''} onChange={(event) => set('numero', event.target.value)} /></label>
    <label htmlFor={`${idPrefix}-objeto`}>Objeto<textarea id={`${idPrefix}-objeto`} name="objeto" rows={3} value={value.objeto ?? ''} onChange={(event) => set('objeto', event.target.value)} /></label>
    <label htmlFor={`${idPrefix}-vigencia-inicio`}>Vigência inicial<InputDataGestao id={`${idPrefix}-vigencia-inicio`} name="vigenciaInicio" value={value.vigenciaInicio ?? ''} onChange={(iso) => set('vigenciaInicio', iso)} /></label>
    <label htmlFor={`${idPrefix}-vigencia-fim`}>Vigência final<InputDataGestao id={`${idPrefix}-vigencia-fim`} name="vigenciaFim" value={value.vigenciaFim ?? ''} onChange={(iso) => set('vigenciaFim', iso)} /></label>
    <SelectDropdown
      id={`${idPrefix}-situacao`}
      label="Situação"
      value={value.situacao ?? 'ativo'}
      onChange={(next) => set('situacao', next as SituacaoContrato)}
      options={situacoes.map((item) => ({ value: item, label: nomeGestao(item) }))}
    />
    <label htmlFor={`${idPrefix}-observacoes`}>Observações<textarea id={`${idPrefix}-observacoes`} name="observacoes" rows={2} value={value.observacoes ?? ''} onChange={(event) => set('observacoes', event.target.value)} /></label>
  </>
}
