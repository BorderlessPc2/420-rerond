# Relatório de implementação — 21/12/2026

Registro da auditoria e da melhoria de performance no processamento das solicitações com IA. O modelo continua recebendo os mesmos PDFs de projeto e de norma. Prompts, lotes em série e fila de 1 job por usuário **não mudaram**.

Produto: https://base-infra.web.app  
Projeto Firebase: `rerond-c747b`  
Branch: `fix/cronograma-ux-consistencia`  
Commit de produto: `82456af`  
Spec: `docs/superpowers/specs/2026-12-21-performance-analise-ia-design.md`

---

## 1. Auditoria (o que atrasava)

O job `processAnaliseJob` / `continueAnaliseJob` já baixava PDFs com 3 workers e reaproveitava o `documentIndex` no RAG. O tempo de parede ainda pagava prep repetido:

| # | Sintoma | Causa |
|---|---------|--------|
| 1 | Continuação lenta | Cada retomada baixava, fatiava, lia normas e refazia RAG antes do próximo lote |
| 2 | Download demais | Todos os PDFs da solicitação iam para a memória; volume e teto 18/35 MB vinham depois |
| 3 | Overlay mudo na extração | O job gravava `pdf 2/6: nome.pdf`, a UI mostrava só o rótulo genérico |
| 4 | Writes no caminho crítico | Cada arquivo atualizava job **e** solicitação |
| 5 | Índice e reindex em série | Um `get` por PDF; reindex baixava de novo arquivo já `ready` |
| 6 | Timeout OpenAI maior que a function | SDK default 10 min; function morre em 540 s; retries do SDK somavam com os 6 da aplicação |

Fora desta entrega, de propósito: texto no lugar do PDF, normas em texto, lotes OpenAI em paralelo, mais de um job por usuário.

---

## 2. O que entrou nesta entrega

### Prep e continuação

- Download só dos PDFs do volume e dos que passam no teto, usando `tamanhoBytes` do meta ou `getMetadata`.
- Manifesto `prepManifest` no job, com fingerprint de URLs + tamanhos + etapa + tipo.
- Continuação com fingerprint igual: não infere tipo de novo, reusa o bloco RAG e as fatias em `analiseJobs/{jobId}/prep/`.
- Fatias de PDF grande deixam de manter o buffer original depois do RAG.

### Índice, normas e writes

- `loadDocumentChunksFromIndex` usa `getAll`.
- Reindex pula PDF `ready` com o mesmo tamanho; pool de 2.
- Normas custom baixam com pool de 3; catálogo em disco fica em cache da instância.
- Espelho de progresso na solicitação no máximo a cada 2 s; o job continua atualizando a cada arquivo.
- Cliente OpenAI: timeout 8 min e `maxRetries: 0`. As 6 tentativas da aplicação permanecem.
- Revisão anterior tenta query `processoId` + `numeroRevisao`; se falhar ou vier vazia, cai no scan antigo.

### Overlay e telemetria

- Overlay mostra o `stage` do job (`Baixando 2 de 6 — memorial.pdf`).
- Attach pela fila não espera o documento completo quando `running.titulo` já existe.
- `analiseTelemetry` ganhou `stageMs`, `downloadCount`, `downloadSkippedByLimit`, `continuationCount` e `durationTotalMs`.

---

## 3. Testes e verificação

Rodado em 21/12/2026:

- `npx tsc -b`: sem erro.
- `npm --prefix functions run build`: sem erro.
- `npm test`: **64 arquivos, 305 testes passando**.
- `npm run test:assertividade`: **6 arquivos, 30 testes passando**.

O site publicado exige login. Os 3 prints abaixo são conferência local com dados de exemplo, no mesmo critério do relatório de 19/12.

---

## 4. Três telas

Prints do Vite local, 21/12/2026, viewport 1440×900. Dados de exemplo (ECO101). Não são sessão real.

### 01 — Overlay na extração com o nome do arquivo

O detalhe deixa de ser só “Extraindo documentos do projeto” e mostra o arquivo em download.

![Overlay da análise baixando 2 de 6 — memorial.pdf](prints-2026-12-21/01-overlay-download.png)

### 02 — Overlay no lote da IA

O `stage` do job aparece no detalhe enquanto o lote é analisado.

![Overlay analisando conformidade do lote a 74%](prints-2026-12-21/02-overlay-lote.png)

### 03 — Lista com job anexado pela fila

A lista mostra a análise em andamento e o próximo item na fila. O attach usa o título já presente na fila.

![Lista de solicitações com análise em andamento e item na fila](prints-2026-12-21/03-lista-fila.png)

---

## 5. Arquivos

```
docs/superpowers/specs/2026-12-21-performance-analise-ia-design.md
functions/src/services/analiseJobProcessor.ts
functions/src/services/pdfDownloadPlan.ts
functions/src/services/prepManifest.ts
functions/src/services/mapPool.ts
functions/src/services/documentIndexService.ts
functions/src/services/reindexSolicitacaoDocumentos.ts
functions/src/services/normasService.ts
functions/src/services/openaiService.ts
functions/src/services/pipeline/types.ts
src/components/AnaliseProgressOverlay.tsx
src/context/AnaliseJobProvider.tsx
src/utils/humanizeAnaliseJobStage.ts
firestore.indexes.json
docs/prints-2026-12-21/
```

---

## 6. Publicação

| Ação | Detalhe |
|------|---------|
| Branch | `fix/cronograma-ux-consistencia` |
| Commit de produto | `82456af` |
| Push | `origin/fix/cronograma-ux-consistencia` |
| Hosting | `npm run firebase:deploy:hosting` — https://base-infra.web.app e https://rerond-c747b.web.app |
| Functions | `firebase deploy --only functions` — 11 functions atualizadas |
| Índices | `firebase deploy --only firestore:indexes` falhou: o índice `analiseJobs` (`state` + `__name__`) já versionado no JSON é recusado pela API (`this index is not necessary`). A query nova de revisão anterior cai no scan antigo se o índice composto não existir. |

`main` não foi mergeado neste relatório. O hosting e as functions publicados são o build desta branch.

---

*Registro interno Borderless / Baseinfra — 21/12/2026.*
