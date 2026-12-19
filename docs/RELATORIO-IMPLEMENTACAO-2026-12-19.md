# Relatório de implementação — 19/12/2026

Registro da revisão e do ajuste de consistência do cronograma. A regra de negócio (níveis de importância, o que entra no panorama, quem lê Firestore, tipos de marco, fila por semana) **não mudou**. O que mudou é a tela bater com o dado que já existia.

Produto: https://base-infra.web.app  
Projeto Firebase: `rerond-c747b`  
Branch: `fix/cronograma-ux-consistencia`  
PR: https://github.com/BorderlessPc2/420-rerond/pull/15  
Commit de produto: `31a5906`  
Spec: `docs/superpowers/specs/2026-12-19-cronograma-ux-consistencia.md`

---

## 1. Revisão (o que estava bugado)

A entrega de 17/12 (avisos por importância) compilava e os testes do panorama passavam. Na revisão da tela, oito falhas de implementação — nenhuma era “o prazo crítico passou a ser outra coisa”:

| # | Sintoma | Causa |
|---|---------|--------|
| 1 | Evento de sábado/domingo some | A agenda monta 7 dias; a faixa e o recorte usavam só `diasUteis` |
| 2 | Link `?semana=` e voltar do browser não trocam a semana | O parâmetro só lia no `useState` inicial |
| 3 | Marco “Cobrar” no contrato ≠ dashboard | Contrato usava `/cobrar/i` no título; o panorama usa `tipo === 'cobrar_concessionaria'` |
| 4 | Filtro Alta na fila esconde protocolo com marco de cobrança | A fila olhava só `previsao` |
| 5 | Depois das 21h no Brasil o “hoje” vira amanhã | `toISOString().slice(0, 10)` é UTC; o card de atraso ainda chamava `classificarPrazo` sem o `hoje` da tela |
| 6 | Data de marco grava no meio da digitação | `InputDataGestao` dispara `onChange` assim que a máscara vira ISO; não havia Salvar |
| 7 | Clicar no dia apaga a data que a pessoa estava digitando | `useEffect` copiava `dataPadrao` sempre |
| 8 | Quatro colunas “Nada neste período” | Sem empty state; semanas vazias sempre renderizadas |

O que **não** estava errado: classificação crítica / alta / média / baixa; corte atraso vs semanas a partir de hoje; leitura por `contratoId`; PDF no navegador; fila persistida por segunda-feira.

---

## 2. O que entrou nesta entrega

### Data civil local

`dataLocalIso()` em `gestaoPrioridades.ts` usa ano/mês/dia do relógio da máquina, não UTC.

Passou a ser o default de `classificarPrazo`, `classificarImportanciaPorData`, `inicioSemana`, `resumoSemana`, e o `hoje` das telas `/gestao-contratos` e `/cronograma`. O PDF do panorama usa a mesma função em `geradoEm`.

### Semana do contrato

- Faixa compacta **Sáb / Dom** (classe que já existia, sem uso). Clicar seleciona o recorte.
- Recorte aceita fim de semana. PDF da semana inclui sáb/dom **se houver evento**.
- `useEffect` sincroniza `semana` da URL com o estado (deep link do panorama e histórico do browser).
- Evento de marco carrega `marcoTipo`. Urgente só se o tipo for `cobrar_concessionaria`.
- Fila: busca no título do protocolo **ou** do marco; filtro de importância combina previsão **ou** marcos (mesma regra do quadro).
- **Limpar filtros** quando tipo, importância ou busca estão ativos.
- Formulário de evento: se a data ainda é a do dia ativo anterior, segue o novo clique; se a pessoa mudou a data, não sobrescreve.
- Marco confirmado: rascunho local + **Salvar**, no mesmo padrão do previsto.

### Panorama (dashboard inicial)

- Empty state único quando o recorte filtrado está vazio.
- Sempre mostra **Esta semana**; as três seguintes só aparecem se tiverem item.

---

## 3. Testes e verificação

Rodado de novo em 19/12/2026:

- `npx vitest run` em prioridades, cronograma, panorama e PDF: **23 testes passando** (inclui `dataLocalIso` local vs UTC, `marcoTipo` na agenda, importância do cobrar pelo tipo, `resumoSemana` com `hoje` passado).
- `npx tsc -p tsconfig.app.json --noEmit`: sem erro.

Nada de regra Firestore nova. Functions não entram.

---

## 4. Três telas que mudaram

Prints do Vite local, 19/12/2026, viewport 1440×900. Dados de exemplo (ECO101 / PAX). O app exige login; estes prints não são sessão real.

### 01 — Fim de semana no recorte

Sábado selecionado, marco **Cobrar devolutiva** visível. Antes esse item existia na agenda e sumia da faixa.

![Faixa sáb/dom e recorte de sábado com marco Alta](prints-2026-12-19/01-fim-de-semana.png)

### 02 — Fila, filtro Alta e Salvar no marco

Filtro **Alta** + **Limpar filtros**. A data do marco tem **Salvar** (não grava no `onChange`).

![Fila com filtro Alta, Limpar filtros e Salvar no marco](prints-2026-12-19/02-fila-salvar-marco.png)

### 03 — Dashboard sem colunas vazias

Avisos crítica/alta. Só **Esta semana** quando as próximas estão vazias.

![Dashboard com avisos e somente a semana atual](prints-2026-12-19/03-dashboard-semanas.png)

---

## 5. Arquivos

```
docs/superpowers/specs/2026-12-19-cronograma-ux-consistencia.md
src/utils/gestaoPrioridades.ts
src/services/gestaoCronograma.ts
src/views/GestaoCronograma.tsx
src/components/gestao/GestaoCronogramaUniversal.tsx
src/views/GestaoContratos.tsx
src/views/GestaoContratos.css
docs/prints-2026-12-19/
```

---

## 6. Publicação

| Ação | Detalhe |
|------|---------|
| Branch | `fix/cronograma-ux-consistencia` |
| Commit de produto | `31a5906` |
| PR | [#15](https://github.com/BorderlessPc2/420-rerond/pull/15) |
| Hosting | `npm run firebase:deploy:hosting` desta branch |
| Regras / functions | sem mudança |

`main` não foi mergeado neste relatório. O hosting publicado é o build da branch.

---

*Registro interno Borderless / Baseinfra — 19/12/2026.*
