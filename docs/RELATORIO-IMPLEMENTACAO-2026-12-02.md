# Relatório de implementação — Cronograma semanal e fila de análise IA

**Data:** 02/12/2026  
**Projeto:** 420-rerond  
**Branch:** `main` (commit `e39e4d4`, push OK — conta GitHub LorenzoIrigoite)  
**Aplicação:** https://rerond-c747b.web.app  
**Firebase project:** `rerond-c747b`  
**Referências:** Camada B em `docs/contexto/CONTEXTO-FEEDBACK-CLIENTE-2026-11-30.md`; spec `docs/superpowers/specs/2026-12-02-cronograma-semanal.md`

## Resumo

Entrega da **Camada B — cronograma semanal** no detalhe do contrato (fila PAX por semana, grade seg–sex a partir de `previsao`, marcos híbridos sugeridos/confirmados, edição de previsto compartilhada com Planejamento) e correção da **análise IA travada** no overlay (~76% ao reabrir o app), com liberação de jobs stale no cliente e na function de fila.

## Documentação

- **Spec fechada no dia:** `docs/superpowers/specs/2026-12-02-cronograma-semanal.md` (decisões: unidade = protocolo, fonte híbrida, fila + previsto, aba só no contrato).
- Este relatório.

## Gestão — Cronograma (Camada B)

### Navegação e UI

- Nova aba **Cronograma** em `GestaoContratoDetalhe` e rota `…/cronograma` em `App.tsx`.
- View **`GestaoCronograma.tsx`:** navegação de semanas, resumo (fila, entregas na semana, atrasados), faixa **seg–sex** com chips por `previsao`, lista da **fila da semana** com ↑↓.
- Estilos em `GestaoContratos.css`; skeleton `cronograma` em `GestaoLoadingSkeleton.tsx`.

### Dados e serviços

| Peça | Descrição |
|------|-----------|
| `gestaoCronograma.ts` | Segunda-feira como início de semana, merge da fila salva + default por `classificarPrazo`, persistência em subcoleção `cronogramaSemanas`. |
| `gestaoCronogramaMarcos.ts` | Tipos de marco, sugestão por etapa/`PRAZO_ETAPA_REF`, alerta de cobrança; coleção `gestaoCronogramaMarcos`. |
| `gestaoContratos.ts` | `listMovimentosContrato` para alertas de concessionária na grade. |
| `firestore.rules` | Leitura/escrita autenticada em `gestaoContratos/{id}/cronogramaSemanas/*` e `gestaoCronogramaMarcos/*`. |

### Comportamento alinhado à spec

- **Previsto** continua único em `protocolo.previsao` (`atualizarPlanejamento`); Planejamento e Cronograma refletem o mesmo valor.
- **Fila** gravada por contrato e por semana (`semanaInicio` = segunda `YYYY-MM-DD`).
- **Marcos:** sugestão em memória até **Confirmar**; adição manual (+ Marco).
- Protocolos concluídos ficam fora da fila default; alertas de atraso e “Cobrar concessionária” (30 dias úteis) na linha.

### Testes

- `gestaoCronograma.test.ts` — semana, merge de fila, grade por dia.
- `gestaoCronogramaMarcos.test.ts` — sugestão e deduplicação após confirmar.

### Robustez v1.1

Detalhamento completo no relatório **`docs/RELATORIO-IMPLEMENTACAO-2026-12-03.md`**. Resumo:

Melhorias de uso contínuo na aba Cronograma, sem mudar o contrato de dados da spec MVP:

| Área | Mudança |
|------|---------|
| URL | Query `?semana=YYYY-MM-DD` (segunda da semana) para compartilhar/bookmark. |
| Tempo real | `onSnapshot` na fila (`cronogramaSemanas`) e nos marcos (`gestaoCronogramaMarcos`). |
| Fila | Toggle “Mostrar concluídos nesta semana”; copiar fila da semana anterior; ordenar por prazo sugerido; sanitização de IDs órfãos ao salvar; fila otimista com rollback. |
| Grade seg–sex | Chips **Previsto** (`previsao`) e **Marco** (confirmado/manual) via `agendaSemanaPorDia`. |
| Marcos | Confirmar sugestão com data editável; editar data / remover marco confirmado (`atualizarMarcoCronograma`, `excluirMarcoCronograma`). |
| Alerta PAX | Sugestão `cobrar_concessionaria` também em `fase_1` (`gestaoAlertaConcessionaria` + marcos). |
| UI/CSS | Toolbar, toggle, chips e linha de marco confirmado em `GestaoContratos.css`. |

## Análise IA — overlay travado

Sintoma: job ativo no Firestore reabria o overlay “Analisando conformidade” em ~76% a cada visita.

| Área | Mudança |
|------|---------|
| `src/utils/analiseJobStale.ts` (+ testes) | Detecção de job sem heartbeat recente. |
| `AnaliseJobProvider.tsx` | Cancelar/fechar overlay; `pararAnaliseEmAndamento` sem reabrir “tentar novamente”. |
| `AnaliseProgressOverlay.tsx` + CSS | Ação **“Parar esta análise”**. |
| `analiseQueueClient.ts` | `liberarAnaliseTravada` com opção `force`. |
| `functions/src/index.ts` (+ `lib`) | `gerenciarFilaAnalise` libera stale; `analisarSolicitacao` usa heartbeat do subdoc `analiseJobs` ao reutilizar job. |

**Deploy pendente no ambiente:** após o push, publicar **Firestore rules** (cronograma), **hosting** e **functions** (`gerenciarFilaAnalise` / `analisarSolicitacao`) no projeto `rerond-c747b`.

## Fora do commit (local apenas)

- `erros-importacao-contratos.xlsx`
- `functions/.env.rerond-c747b`

## Checklist pós-merge

1. `npm run firebase:deploy:rules`
2. `npm run firebase:deploy:hosting`
3. `npm run firebase:deploy:functions` (se a fila IA ainda travar em produção)
4. Validar com cliente: layout da fila e marcos até chegar a planilha prometida (spec prevê delta de colunas).