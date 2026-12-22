# Relatório de implementação — 22/12/2026

Registro do fechamento dos gaps da performance da análise com IA. O modelo continua recebendo os mesmos PDFs de projeto e de norma. Prompts, lotes em série e fila de 1 job por usuário **não mudaram**.

Produto: https://base-infra.web.app  
Projeto Firebase: `rerond-c747b`  
Branch: `fix/cronograma-ux-consistencia`  
Commit de produto: `3270d0d`  
Spec: `docs/superpowers/specs/2026-12-22-performance-analise-ia-gaps-design.md`  
Entrega anterior: `docs/RELATORIO-IMPLEMENTACAO-2026-12-21.md`

---

## 1. O que a revisão de 22/12 encontrou

A entrega de 21/12 gravava fatias em Storage, mas o manifesto final saía com `slices: []`. A continuação baixava e fatiava de novo. Gravar `.../analiseJobs/{jobId}/prep/{n}.pdf` ainda disparava o preprocess, porque o parser aceitava PDF aninhado sob a solicitação.

| # | Sintoma | Causa |
|---|---------|--------|
| G1 | Continuação refazia split | `parsePrepManifest` exigia `tipoRelatorio`; o write final apagava as fatias |
| G2 | Fatia de prep virava índice | Path com mais de 3 segmentos era tratado como PDF da solicitação |
| G3 | Continuação pagava prep de novo | Recarregava normas, feedbacks, goldens, revisão e RAG; overlay voltava para download |
| G4 | Revisão anterior sem índice em produção | Deploy de 21/12 falhou no índice `analiseJobs` recusado pela API |
| G5 | Overlay compacto mudo | Chip e minimizado ignoravam `stage`; split/RAG não gravavam etapa própria |
| G6 | Plano de download errava recorte | PDF sem `volumeId` saía do volume; tamanho desconhecido ignorava prioridade |
| G7 | Índice documental desperdiçava trabalho | Preprocess não pulava `ready`; tipo `desconhecido` não era reparado |
| G8 | Memória, writes e lixo | Keepalive escrevia job e solicitação; `prep/` não era apagado no fim |
| G10 | Prep serial | Split e miss de RAG um PDF por vez; download esperava o write de progresso |
| G11 | Fingerprint instável | Hash incluía URL de outro volume e tamanho que só resolvia depois |
| G12 | Snapshot pesado no browser | `onSnapshot` no job reenviava `prepManifest` e `batchResults` |
| G13 | Probe órfão | `jobsAtivos` limitava 5 sem filtrar o usuário |
| G14 | Stale, watchdog, preprocess | Continuação media stale com `updatedAt`; preprocess em 512 MiB / 120 s |

Fora desta entrega, de propósito: texto no lugar do PDF, normas em texto, lotes OpenAI em paralelo, mais de um job por usuário.

---

## 2. O que entrou nesta entrega

### Manifesto, fatias e continuação

- O manifesto final preserva as fatias. Continuação com fingerprint igual carrega `.../prep/` e não fatia de novo o PDF grande.
- Só PDF com `partCount > 1` vai para `prep/`. Arquivo não fatiado continua no objeto original.
- Fingerprint usa só o plano de download (volume + teto). Tamanho resolvido fica persistido no job.
- Continuação com prep reusado reusa `feedbackBlock`, `goldenBlock`, revisão anterior e RAG já gravados. Overlay permanece em análise, com `Continuando a análise em nova etapa`.
- Job terminal apaga os objetos `.../prep/`.

### Preprocess, índice e download

- Preprocess indexa só `solicitacoes/{id}/{arquivo}.pdf`. Fatia de prep e PDF de relatório são ignorados.
- Preprocess pula PDF `ready` com o mesmo tamanho. Se só o meta mudou, atualiza `nome` e `tipoDocumento` sem baixar de novo.
- PDF sem `volumeId` entra no volume pedido. Sem tamanho, o candidato segue a prioridade e só baixa se couber no teto. `getMetadata` só depois do filtro de volume.
- Split e extração de miss usam pool de 2. O download começa sem esperar o write de progresso.

### Overlay, progresso e fila

- Overlay expandido, minimizado e chip mostram o `stage` humanizado (`Preparando PDFs grandes`, `Selecionando trechos dos documentos`).
- Progresso ao vivo fica em `analiseJobs/{jobId}/progress/live`. O listener do overlay deixa de receber `prepManifest` e `batchResults`.
- `jobsAtivos` filtra pelo usuário da sessão.
- Keepalive escreve só o job e o `progress/live`. Telemetria soma `stageMs` e downloads entre invocações.

### Índices, stale e preprocess grande

- Índice `solicitacoes`: `processoId` + `numeroRevisao`. Query vazia com índice publicado não varre o processo inteiro.
- Feedbacks e goldens no primeiro run consultam por `tipoAnaliseId`.
- Stale da continuação usa `heartbeatAt ?? updatedAt`. Watchdog pagina a segunda query.
- Preprocess sobe para 1 GiB e 300 s.

---

## 3. Testes e verificação

Rodado em 22/12/2026, antes do commit de produto:

- `npx tsc -b`: sem erro.
- `npm --prefix functions run build`: sem erro.
- `npm test`: **66 arquivos, 315 testes passando**.
- `npm run test:assertividade`: **6 arquivos, 30 testes passando**.

O site publicado exige login. Os 3 prints abaixo são conferência local com dados de exemplo, no mesmo critério dos relatórios de 19/12 e 21/12.

---

## 4. Três telas

Prints do Vite local, 22/12/2026, viewport 1440×900. Dados de exemplo (ECO101). Não são sessão real.

### 01 — Overlay no fatiamento

O detalhe deixa de ficar parado no último arquivo e mostra `Preparando PDFs grandes`.

![Overlay da análise preparando PDFs grandes](prints-2026-12-22/01-overlay-fatiando.png)

### 02 — Overlay minimizado com o stage

O chip minimizado usa o mesmo texto humanizado do detalhe: `58% · Selecionando trechos dos documentos`.

![Overlay minimizado selecionando trechos dos documentos](prints-2026-12-22/02-overlay-minimizado-rag.png)

### 03 — Continuação sem voltar para download

A retomada permanece em análise e mostra `Continuando a análise em nova etapa`.

![Overlay da continuação da análise em nova etapa](prints-2026-12-22/03-overlay-continuacao.png)

---

## 5. Arquivos

```
docs/superpowers/specs/2026-12-22-performance-analise-ia-gaps-design.md
functions/src/services/analiseJobProcessor.ts
functions/src/services/prepManifest.ts
functions/src/services/analisePrepReuse.ts
functions/src/services/pdfDownloadPlan.ts
functions/src/services/solicitacaoDocumentPreprocess.ts
functions/src/services/reindexSolicitacaoDocumentos.ts
functions/src/services/documentIndexService.ts
functions/src/services/providerCall.ts
functions/src/services/analysisJobFinalizers.ts
functions/src/services/pipeline/pdfSplit.ts
functions/src/services/pipeline/pdfTextExtractor.ts
functions/src/services/feedbackAprendizadoService.ts
functions/src/services/goldenCaseService.ts
functions/src/index.ts
functions/src/solicitacoesLista.ts
src/components/AnaliseProgressOverlay.tsx
src/utils/humanizeAnaliseJobStage.ts
src/services/solicitacao/analiseJobService.ts
firestore.indexes.json
firestore.rules
docs/prints-2026-12-22/
```

---

## 6. Publicação

| Ação | Detalhe |
|------|---------|
| Branch | `fix/cronograma-ux-consistencia` |
| Commit de produto | `3270d0d` |
| Push | `origin/fix/cronograma-ux-consistencia` |
| Firestore | `firebase deploy --only firestore:rules,firestore:indexes` — regras e índices publicados |
| Functions | `npm run firebase:deploy:functions` — 11 functions atualizadas |
| Hosting | `npm run firebase:deploy:hosting` — https://base-infra.web.app e https://rerond-c747b.web.app |

`main` não foi mergeado neste relatório. O hosting, as functions, as regras e os índices publicados são o build desta branch.

---

*Registro interno Borderless / Baseinfra — 22/12/2026.*
