# Relatório de implementação — Fila de análises IA, performance e UX

**Data:** 30/11/2026  
**Projeto:** 420-rerond  
**Branch:** `main`  
**Aplicação:** https://rerond-c747b.web.app  
**Firebase project:** `rerond-c747b`

## Resumo

Sessão focada em não interromper análises em andamento ao disparar outra (fila por usuário), melhorar limites e resiliência do pipeline de IA, skeletons nas telas de solicitações, polimento do modal de relatório PDF e ajustes no overlay de progresso. Deploy de Firestore rules, Cloud Functions e hosting no fim do dia.

## Fila de análises por usuário

- **Comportamento:** enquanto houver análise ativa para o usuário, novas reanálises entram na fila (`analiseFila/{userId}`) em vez de substituir o job em curso.
- **Promoção automática:** ao o job terminar (sucesso ou falha tratada pelo finalizer), o backend limpa `running` e chama `promoteNextInQueue`, que cria o próximo `analiseJobs` e dispara o trigger `processAnaliseJob`.
- **Callable `analisarSolicitacao`:** resposta `queued` com `position` e `queueItemId`, ou `started` com `jobId` quando não há fila ocupada.
- **Callable `gerenciarFilaAnalise`:** ações `remove` e `reorder` (validação de lista completa no reorder).
- **Frontend:** painel lateral `AnaliseFilaPanel` (reordenar ↑↓, remover); `AnaliseJobProvider` escuta a fila e chama `beginJob` quando `running` muda; em Solicitações, reanálise enfileirada exibe aviso sem abrir overlay da solicitação que ainda aguarda.
- **Firestore:** regra de leitura `analiseFila/{userId}` apenas para o próprio `auth.uid`; escrita somente Admin SDK.

## Performance e política de análise (Cloud Functions)

- **`analysisLimits.ts`:** lotes ampliados (tokens, tamanho de payload, PDFs por lote) e limites de saída ajustados.
- **`analysisPolicy.ts`:** prazos e contadores mais tolerantes (análise prolongada, deadline absoluto, continuações e chamadas ao provider).
- **`providerCall.ts`:** heartbeat periódico durante chamadas OpenAI para reduzir jobs marcados como stale.
- **`OPENAI_MODEL`:** parâmetro `defineString` + `.env.rerond-c747b` (não versionado) apontando para modelo atualizado (ex.: `gpt-4.1`).

## UX — overlay, relatório e carregamento

- **`AnaliseProgressOverlay`:** removidos botões duplicados de minimizar/ocultar do cabeçalho (mantidos no rodapé).
- **`RelatorioViewer` / `RelatorioConformidadeView`:** layout compacto no modal, scroll único, detalhes em `<details>`; removido `sticky` problemático na barra de ações; modo `compactLayout` no parecer.
- **Skeletons:** `SolicitacaoLoadingSkeleton` integrado em Solicitações, Nova/Editar solicitação, Métricas IA, modal de reanálise e viewer de relatório.

## Validação e deploy

- `functions`: `npm run build` — OK.
- App: `npm run build` — OK.
- `firebase deploy --only firestore:rules,functions,hosting` — concluído (inclui criação de `gerenciarFilaAnalise`).

## Arquivos principais

### Backend

- `functions/src/services/analiseQueueService.ts`
- `functions/src/services/analysisJobFinalizers.ts`
- `functions/src/index.ts` (`analisarSolicitacao`, `gerenciarFilaAnalise`)
- `functions/src/config/analysisLimits.ts`
- `functions/src/services/analysisPolicy.ts`
- `functions/src/services/providerCall.ts`
- `firestore.rules`

### Frontend

- `src/components/AnaliseFilaPanel.tsx` / `.css`
- `src/services/solicitacao/analiseQueueClient.ts`
- `src/services/solicitacao/analiseJobService.ts`
- `src/context/AnaliseJobProvider.tsx`
- `src/views/Solicitacoes.tsx`
- `src/components/solicitacao/SolicitacaoLoadingSkeleton.tsx` / `.css`
- `src/components/RelatorioViewer.tsx` / `.css`
- `src/components/RelatorioConformidadeView.tsx` / `.css`
- `src/components/AnaliseProgressOverlay.tsx`

## Fora deste commit

- `erros-importacao-contratos.xlsx` (artefato local).
- `functions/.env.rerond-c747b` (credenciais/parâmetros de ambiente Firebase).