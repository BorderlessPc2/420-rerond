# Relatório de implementação — Cronograma robusto, datas BR e Firestore

**Data:** 03/12/2026  
**Projeto:** 420-rerond  
**Branch:** `main` (commit `3328160`, push OK)  
**Aplicação:** https://rerond-c747b.web.app  
**Firebase project:** `rerond-c747b`  
**Referências:** spec `docs/superpowers/specs/2026-12-02-cronograma-semanal.md`; relatório MVP `docs/RELATORIO-IMPLEMENTACAO-2026-12-02.md`

## Resumo

Entrega da **robustez v1.1** da aba Cronograma (tempo real, URL da semana, fila enriquecida, grade previsto+marco, CRUD de marcos confirmados), **máscara de data DD/MM/AAAA** em toda a gestão (persistência ISO), **alerta de cobrança em `fase_1`**, testes unitários ampliados e **revisão das Firestore rules** (fila semanal e marcos). Validado localmente com `npm test` e `npm run build`.

## Cronograma — robustez v1.1

### Serviços

| Arquivo | Entrega |
|---------|---------|
| `gestaoCronograma.ts` | `protocoloConcluidoNaSemana`, `ordenacaoSugeridaFila`, `sanitizarIdsFila`, `mesclarFilaSemana` com `incluirConcluidosNaSemana`, `inicioSemanaAnterior`, `agendaSemanaPorDia` (previsto + marco). |
| `gestaoCronogramaMarcos.ts` | `atualizarMarcoCronograma`, `excluirMarcoCronograma`; sugestão `cobrar_concessionaria` em `fase_1`. |
| `gestaoAlertaConcessionaria.ts` | `deveCobrarConcessionaria` considera `aguardando_concessionaria` e `fase_1`. |

### UI (`GestaoCronograma.tsx` + CSS)

- Query **`?semana=YYYY-MM-DD`** (segunda da semana).
- **`onSnapshot`** em `cronogramaSemanas` e `gestaoCronogramaMarcos`.
- Toolbar: copiar fila da semana anterior, ordenar por prazo, toggle concluídos na semana.
- Grade seg–sex com chips **Previsto** e **Marco**; fila com save otimista e rollback.
- Confirmar/editar/remover marcos; componente `CronogramaFilaRow`.

### Testes

- `gestaoCronograma.test.ts` — semana anterior, concluídos, agenda, sanitizar fila.
- `gestaoCronogramaMarcos.test.ts` — cobrança em `fase_1`.

## Datas em formato brasileiro na gestão

### Novos artefatos

- `src/utils/dataInputBr.ts` — máscara, validação e ISO ↔ `DD/MM/AAAA`.
- `src/components/gestao/InputDataGestao.tsx` — campo com placeholder `DD/MM/AAAA`, hidden ISO para `FormData`, colar ISO ou BR.

### Onde foi aplicado

Planejamento, protocolos/movimentações, vigência do contrato, dashboard (filtro de previsão), cronograma, painel do ponto (`PontoPainelModal`, `gestaoContratoForm`, etc.).

**Fora do escopo deste commit:** `NovaSolicitacao.tsx` (`dataRecebimento`) permanece com `type="date"` nativo.

### Testes

- `dataInputBr.test.ts` — máscara, round-trip e datas inválidas.

## Firestore rules

Revisão e endurecimento alinhados ao cronograma robusto:

| Regra | Mudança |
|-------|---------|
| `cronogramaSemanas/{semanaId}` | `semanaInicio` do documento deve ser ISO e **igual** ao ID do doc. |
| `gestaoCronogramaMarcos` update | Impede trocar `contratoId`/`protocoloId`; `affectedKeys` limitado a campos editáveis (data, título, origem, etc.). |
| Marcos create | `criadoEm`/`atualizadoEm` validados como `timestamp` quando presentes. |

**Deploy pendente:** `npm run firebase:deploy:rules` (e hosting para ver UI em produção).

## Validação local

| Comando | Resultado |
|---------|-----------|
| `npm run test` (cronograma, marcos, dataInputBr) | OK |
| `npm run build` | OK |
| `firebase deploy --only firestore:rules --dry-run` | 403 neste ambiente (sem permissão na API); compilar no projeto autenticado antes do deploy. |

## Fora do commit

- `erros-importacao-contratos.xlsx`
- `functions/.env.rerond-c747b`

## Checklist pós-push

1. `npm run firebase:deploy:rules`
2. `npm run firebase:deploy:hosting`
3. Smoke test: `?semana=`, copiar fila, marcos na grade, input `30/12/2026`, editar movimentação com autor legado.