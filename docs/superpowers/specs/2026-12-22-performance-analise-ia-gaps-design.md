# Gaps de performance da análise com IA

**Data:** 22/12/2026  
**Alvo:** `runAnaliseJob`, continuação, `documentIndex`, preprocess, overlay, índices  
**Continua:** `docs/superpowers/specs/2026-12-21-performance-analise-ia-design.md`  
**Evidência:** código em `fix/cronograma-ux-consistencia` após `82456af`. Sem medição de produção nesta revisão.  
**Escopo:** conservador. O modelo continua recebendo os mesmos PDFs de projeto e de norma.

## Objetivo

Fechar os furos da entrega de 21/12 e cortar o prep que a continuação ainda paga, sem mudar prompts, lotes em série, fila de 1 job por usuário nem o payload enviado à OpenAI.

## O que a revisão encontrou

A spec de 21/12 pediu prep reutilizável. O código grava fatias em Storage, mas o manifesto final sai com `slices: []`. A continuação então baixa e fatia os PDFs de projeto de novo. O relatório de 21/12 afirmou reuso de fatias; o runtime não faz isso.

Há um efeito colateral novo: gravar `solicitacoes/{id}/analiseJobs/{jobId}/prep/{n}.pdf` dispara `preprocessSolicitacaoDocument`, porque o parser aceita qualquer PDF aninhado sob a solicitação. Cada fatia vira download, extração e escrita em `documentIndex`.

O restante do prep da continuação também se repete: plano de tamanho de todos os PDFs, normas custom, feedbacks, golden cases e contexto da revisão anterior. Normas de catálogo voltam a ser lidas do disco. O overlay da continuação volta para `extracting` / `pdfs`.

## Fora desta spec

- Trocar PDF do projeto por texto, mesmo com índice `ready`.
- Enviar normas como texto extraído.
- Lotes OpenAI em paralelo.
- Mais de um job simultâneo por usuário.
- Mudar prompts, checklists, modelo (`gpt-4.1`) ou tetos de assertividade.
- `minInstances` ou memória da function acima de 1 GiB.
- OpenAI Files API / `file_id`.
- Esperar `documentIndexSummary` antes de iniciar a análise.
- Auto-retry de job `stale` a partir do último lote.
- Helpers mortos ainda presentes em `functions/src/index.ts` (cold start pequeno).
- Dashboard e métricas paginando a coleção inteira.
- Base64 just-in-time por lote; as normas continuam em `sharedParts` a invocação inteira.
- Compatibilização sem fallback de extração quando o índice falta: isso é qualidade da ficha, não o job principal.

## Decisões fechadas

1. O modelo continua recebendo os mesmos PDFs de projeto e de norma, na mesma ordem de `sharedParts`.
2. Lotes continuam em série. Continuação continua só entre lotes, com o mesmo budget de 8 min.
3. Fila continua com 1 job `running` por usuário.
4. O manifesto final **preserva** as fatias gravadas. Continuação com fingerprint igual carrega `.../prep/` para PDF fatiado e não fatia de novo.
5. Só PDFs com `partCount > 1` entram em `prep/`. Arquivo que não foi fatiado continua no objeto original; a continuação baixa só esses originais, sem novo split.
6. `parseSolicitacaoStoragePath` indexa apenas `solicitacoes/{id}/{arquivo}.pdf`. Paths com `analiseJobs/`, `relatorios/` ou qualquer pasta extra são ignorados.
7. Fingerprint usa só os PDFs do plano de download (volume + teto), não a lista inteira de URLs da solicitação. Tamanho desconhecido no primeiro run e resolvido depois **não** pode mudar o fingerprint: persistir o tamanho resolvido no job e reusar esse valor na continuação.
8. Continuação com prep reusado não recarrega feedbacks nem golden cases: reusa os blocos já gravados no job. Normas custom com a mesma URL+tamanho podem vir de cache da instância ou do Storage; o PDF anexado ao modelo permanece o mesmo.
9. Overlay da continuação com prep reusado permanece em análise, sem voltar o detalhe para download.
10. Índice `processoId` + `numeroRevisao` precisa existir em produção. Query vazia **não** cai no scan do processo inteiro. Query sem índice continua no fallback atual, com log.
11. Testes de assertividade e do pipeline continuam passando. Nenhuma mudança de prompt.

## Gaps

### G1. Manifesto final apaga as fatias — P0

**O que o código faz**

Depois do split, o job grava um manifesto parcial **sem** `tipoRelatorio`:

```966:974:functions/src/services/analiseJobProcessor.ts
        await jobRef.update(sanitizeForFirestore({
          prepManifest: {
            ...(existingManifest && reusedPrep ? existingManifest : {}),
            fingerprint,
            slices: sliceRefs,
            pdfsOmitidos,
            splitNotices,
          },
```

`parsePrepManifest` exige `tipoRelatorio`. No primeiro run o parse falha, `slicesSalvas` fica `[]`, e o manifesto completo sobrescreve as fatias:

```1319:1327:functions/src/services/analiseJobProcessor.ts
      slices: existingManifest?.slices ?? [],
    };
    try {
      const jobAfterPrep = await jobRef.get();
      const slicesSalvas = parsePrepManifest(jobAfterPrep.data()?.prepManifest)?.slices ?? [];
      manifestoPrep.slices = slicesSalvas.length > 0 ? slicesSalvas : manifestoPrep.slices;
      await jobRef.update(sanitizeForFirestore({
        prepManifest: manifestoPrep,
```

`loadPrepSlices([])` devolve `null`. A continuação entra no download completo.

**Decisão**

Ler `slices` do documento mesmo quando o manifesto ainda não tem `tipoRelatorio`. O write final copia `sliceRefs` da memória do run, ou as fatias já gravadas. Teste de processador: primeiro run deixa `prepManifest.slices.length > 0`; continuação com o mesmo fingerprint não chama o download dos originais fatiados.

### G2. Fatias de prep disparam indexação — P0

**O que o código faz**

```13:22:functions/src/services/solicitacaoDocumentPreprocess.ts
export function parseSolicitacaoStoragePath(storagePath: string) {
  if (!storagePath.startsWith(SOLICITACOES_PREFIX)) return null;
  const segments = storagePath.split("/").filter(Boolean);
  if (segments.length < 3) return null;
```

`solicitacoes/{id}/analiseJobs/{jobId}/prep/0.pdf` passa nesse filtro. O preprocess baixa o PDF, extrai texto e grava `documentIndex`. `bumpSolicitacaoIndexSummary` faz duas queries por arquivo.

**Decisão**

Indexar só objeto direto da solicitação: exatamente 3 segmentos e extensão `.pdf`. Qualquer path mais fundo retorna `skipped`. Teste unitário cobre upload normal, fatia de prep e PDF de relatório.

### G3. Continuação ainda refaz prep barato que não é barato — P1

Mesmo com fatias, cada invocação:

- resolve tamanho de **todos** os PDFs, inclusive de outro volume (`analiseJobProcessor.ts` ~808–818);
- recarrega normas de catálogo e baixa de novo as normas custom (~1030–1067);
- relê revisão anterior, feedbacks e golden cases (~1181–1373);
- recomeça o job em `extracting` / `pdfs` (~803).

Feedbacks: `status == aprovado` + `limit(80)`, filtro de `tipoAnaliseId` em memória. Goldens: `limit(80)` sem filtro de status.

**Decisão**

- Filtrar volume **antes** de `getMetadata`.
- Na continuação com fingerprint igual: pular feedbacks, goldens, revisão anterior e RAG; reusar os blocos já gravados no job. As normas continuam sendo anexadas como PDF em `sharedParts`. Catálogo em disco e normas custom podem ser relidos; não há nova inferência de tipo.
- Gravar `feedbackBlock`, `goldenBlock` e o contexto da revisão anterior no job na primeira invocação.
- Overlay da continuação: `state` permanece o da análise em curso; `stage` descreve a retomada, sem `pdf N/M`.

### G4. Índice de revisão anterior não está em produção — P1

A query composta existe. O deploy de 21/12 de `firestore:indexes` falhou porque a API recusou o índice `analiseJobs` (`state` + `__name__`) como desnecessário. Resultado vazio da query composta ainda varre o processo:

```534:538:functions/src/services/analiseJobProcessor.ts
    if (snap.empty) {
      snap = await db
        .collection("solicitacoes")
        .where("processoId", "==", processoId)
        .get();
    }
```

**Decisão**

Publicar o índice `solicitacoes`: `processoId` ASC + `numeroRevisao` ASC, sem reenviar o índice `analiseJobs` recusado se ele já existir no projeto. Com o índice no ar, resultado vazio significa “não há revisão anterior”; o scan do processo fica só no `catch` de índice ausente.

### G5. Overlay e progresso ainda mentem em parte do job — P1

O detalhe expandido usa `humanizeAnaliseJobStage(stage)`. Chip oculto e overlay minimizado ainda mostram `JOB_STATE_LABELS`. Entre o último `pdf N/M` e o stage `normas` não há write: split, inferência de tipo e RAG deixam o detalhe parado no último arquivo.

A lista vertical do overlay segue `jobState`, e a ordem visual é prep → normas → pdfs, enquanto o job faz pdfs e depois normas.

**Decisão**

Chip e overlay minimizado usam o mesmo texto humanizado do detalhe. Durante split, inferência e RAG o job grava `stage` próprio (`fatiando`, `tipo`, `rag`). A lista vertical continua ligada a `jobState`; só o detalhe acompanha `stage`.

### G6. Plano de download ainda erra recorte — P1

- PDF sem `volumeId` é tratado como outro volume (`pdfDownloadPlan.ts` ~53–56). Upload novo costuma gravar `volumeId`; meta antiga pode não ter.
- Arquivo sem tamanho conhecido entra por ordem original, sem prioridade (~68–72). O teto é reaplicado depois do download, então um PDF de baixa prioridade pode ser baixado e omitido em seguida.
- `getMetadata` corre para URL de outro volume, porque o tamanho é resolvido antes do filtro.

**Decisão**

Sem `volumeId`, o PDF entra no volume pedido. Sem tamanho, o candidato segue a mesma prioridade dos demais e só baixa se couber no teto. `getMetadata` só para URL que passou no filtro de volume e não tem `tamanhoBytes`.

### G7. Índice documental ainda desperdiça trabalho — P2

- Preprocess não pula PDF já `ready` com o mesmo tamanho.
- Preprocess pode rodar antes de `arquivosMeta` e gravar `tipoDocumento: "desconhecido"`. O reindex pula `ready` e não corrige o tipo.
- `isDocumentIndexReady` trata tamanho ausente como ok. Reindex sem `tamanhoBytes` pode pular arquivo substituído.

**Decisão**

Preprocess pula se o índice está `ready` e o tamanho bate. Se o índice está `ready` e só o meta mudou, atualiza `nome` e `tipoDocumento` sem baixar de novo. Reindex sem tamanho no meta chama `getMetadata` antes de pular.

### G8. Memória, writes e lixo de prep — P2

- `releaseSplitSourceBuffers` zera só originais fatiados, e só depois do RAG. Originais não fatiados seguem vivos até o fim.
- `savePrepSlices` sobe também arquivos que não foram fatiados.
- `buildFileInput` materializa base64 de cada PDF; as strings das normas ficam em `sharedParts` a invocação inteira.
- Keepalive de 45 s escreve job **e** solicitação. `onSolicitacaoArquivosMetaUpdated` acorda em todo update da solicitação e sai depois de comparar `arquivosMeta`.
- `continueAnaliseJob` acorda em todo update do job.
- `finalizeAnalysisJob` não apaga `.../prep/`.
- Watchdog da segunda varredura usa `limit(50)` sem paginar.
- `stageMs` da telemetria final é só da última invocação. Tempo de feedback/golden fica fora dos buckets.
- `lastMirrorMs` do download é compartilhado pelos 3 workers sem trava.

**Decisão**

- Gravar em `prep/` só fatias com `partCount > 1`.
- Depois do RAG, soltar também o buffer original não fatiado quando `pdfBuffers` já guarda os mesmos bytes para o lote.
- Base64 das normas pode continuar em `sharedParts` nesta entrega; o ganho obrigatório é não duplicar originais e fatias.
- Keepalive escreve só o job. Espelho na solicitação permanece nas mudanças de estado e no throttle de 2 s do download, com trava entre workers.
- Ao concluir, falhar, cancelar ou marcar `stale`, apagar os objetos `.../analiseJobs/{jobId}/prep/`.
- Watchdog pagina a segunda query como a primeira.
- Telemetria soma `stageMs` e contadores de download no job a cada invocação e grava o total no fim. Feedback/golden entram em `stageMs.rag` ou num campo `stageMs.context`.

### G9. Testes não cobrem o contrato da continuação — P2

`prepManifest.test.ts` cobre parse e fingerprint. `analiseJobProcessor.test.ts` cobre rótulo gráfico. O furo G1 não quebra o CI.

**Decisão**

Teste do ciclo: write parcial → write final → parse → `slices` intactas. Teste do preprocess: path de prep é `skipped`. Teste do plano: PDF sem `volumeId` não é descartado; PDF de outro volume não chama metadata. Teste do fingerprint: URL de outro volume fora do plano não entra no hash.

### G10. Prep ainda é serial e o progresso atrasa o download — P1

**O que o código faz**

- `expandPdfsForContext` fatia um PDF por vez (`pdfSplit.ts` ~173).
- `extractPdfTextChunks` extrai miss de RAG um PDF por vez (`pdfTextExtractor.ts` ~96).
- Cada worker de download espera `updateJob` **antes** de `downloadStorageFile` (`analiseJobProcessor.ts` ~897–907).
- `getConcessionariaPerfilFromFirestore` (~790) e `getTipoAnaliseFromFirestore` (~1023) são seriais. Feedbacks (~1338) e goldens (~1357) também.
- Normas de catálogo são lidas em `for` síncrono (~1033–1045).

Nada disso muda o PDF enviado ao modelo.

**Decisão**

Split e extração de miss usam pool de 2. O write de progresso do download sai do caminho crítico: o download começa sem esperar o Firestore; o job ainda recebe `stage`/`heartbeatAt` por arquivo. Leituras independentes do prep correm em paralelo: perfil com tipo de análise; feedbacks com goldens. Catálogo em disco pode continuar síncrono nesta entrega; o cache da instância já existe.

### G11. Fingerprint inclui PDF que a análise não usa — P1

```825:830:functions/src/services/analiseJobProcessor.ts
    const fingerprint = buildPrepFingerprint({
      urls: candidates.map((item) => ({ url: item.url, sizeBytes: item.sizeBytes })),
      etapaTipo: etapa?.tipo ?? null,
      etapaVolumeId: etapa?.volumeId ?? null,
      tipoRelatorio: typeof data.tipoRelatorio === "string" ? data.tipoRelatorio : null,
    });
```

`candidates` é a lista inteira, inclusive outro volume. Tamanho que só resolve na continuação muda o hash e derruba o reuso, mesmo com os PDFs do volume iguais.

**Decisão**

O fingerprint usa só `downloadPlan.toDownload` (URL + tamanho). Persistido no job junto com os tamanhos resolvidos.

### G12. Snapshot do job reenvia o manifesto ao browser — P2

`subscribeAnaliseJob` faz `onSnapshot` no documento inteiro (`analiseJobService.ts` ~133–137). O cliente lê `state`/`progress`/`stage`/`heartbeatAt`. O documento também guarda `prepManifest.documentRagBlock` e `batchResults` com checklist. Cada heartbeat de 45 s reenvia esse payload. O job pode crescer perto do teto de 1 MiB do Firestore.

**Decisão**

Progresso ao vivo fica num documento curto `analiseJobs/{jobId}/progress/live` com `state`, `progress`, `stage`, `heartbeatAt`. O `onSnapshot` do overlay escuta esse documento. `prepManifest` e `batchResults` permanecem no job, fora do listener. Writes de heartbeat atualizam o job e o `progress/live`.

### G13. Attach órfão pode perder o job do usuário — P2

```95:101:functions/src/solicitacoesLista.ts
  if (action === "jobsAtivos") {
    const snap = await db
      .collection(COLLECTION)
      .where("activeAnaliseJobId", "!=", null)
      .select(...CAMPOS_JOB_ATIVO)
      .limit(5)
      .get();
```

A query não filtra `createdBy` / usuário. Com mais de 5 solicitações ativas no projeto, o probe em `AnaliseJobProvider` pode não ver o job da sessão. A fila `onSnapshot` continua sendo o caminho principal.

**Decisão**

`jobsAtivos` filtra pelo usuário autenticado e pagina se ainda precisar de teto. Sem campo de usuário na solicitação, o probe usa a fila e o `activeAnaliseJobId` das solicitações da lista já carregada.

### G14. Continuação, watchdog e preprocess ainda têm furo operacional — P2

- `continueAnaliseJob` mede stale com `updatedAt` (`index.ts` ~727). O watchdog usa `heartbeatAt ?? updatedAt` (`index.ts` ~657).
- O deploy de 21/12 falhou no índice `analiseJobs` `state` + `__name__`. A spec G4 cobre só o índice de revisão. Sem confirmar o collection-group em produção, o watchdog pode falhar a query.
- Preprocess: 512 MiB e 120 s (`index.ts` ~1072–1077). PDF grande pode falhar; a análise extrai de novo no miss de RAG.
- Feedbacks e goldens no **primeiro** run ainda leem 80 documentos e filtram `tipoAnaliseId` em memória. G3 só evita a releitura na continuação.
- Depois de G1, `downloadCount` na reuso de fatias conta partes, não PDFs de origem (`analiseJobProcessor.ts` ~880).

**Decisão**

- Stale da continuação usa `heartbeatAt ?? updatedAt`.
- Confirmar no projeto se o collection-group do watchdog já existe; se a API recusar de novo como desnecessário, registrar isso e não bloquear o índice de revisão.
- Preprocess de PDF acima de um teto (ex.: 20 MB) sobe memória/timeout, ou marca o índice `failed` sem derrubar o upload. A análise segue com extração local no miss.
- Primeiro run consulta feedbacks e goldens por `tipoAnaliseId` (e `status` nos goldens), com índice versionado no mesmo commit.
- `downloadCount` conta PDFs de origem baixados ou reusados, não o número de fatias.

## Frentes

### A. Manifesto e fatias

Corrigir G1 e a parte de persistência de G8. Continuação carrega fatias. Só PDF grande vai para `prep/`. Limpeza no `finalizeAnalysisJob`.

### B. Preprocess e índice

Corrigir G2 e G7. Parser estrito. Skip `ready`. Reparo de tipo sem novo download.

### C. Continuação enxuta

Corrigir G3 e G11. Reusar blocos de contexto. Overlay não volta para download. Fingerprint só com o plano de download e tamanho estável.

### D. Download, split e overlay

Corrigir G5, G6 e G10. Filtro de volume antes de metadata. Overlay compacto com `stage`. Stages intermediários. Split e miss de RAG em pool de 2. Download sem esperar o write de progresso.

### E. Índice Firestore, watchdog e preprocess

Corrigir G4, G7 e G14. Deploy do índice de revisão. Confirmar o collection-group do watchdog. Stale da continuação com `heartbeatAt`.

### F. Cliente, telemetria e testes

Corrigir G8 (somas), G9, G12 e G13. Listener curto de progresso. `jobsAtivos` do usuário da sessão.

## Aceite

- Continuação com fingerprint igual e fatias gravadas não baixa de novo os PDFs de projeto que foram fatiados, não chama `inferTipoRelatorio` e não reextrai RAG. PDF não fatiado pode ser baixado de novo do objeto original.
- `prepManifest.slices` no job concluído da primeira invocação tem o mesmo comprimento das fatias enviadas ao Storage.
- Upload de `.../analiseJobs/{jobId}/prep/0.pdf` não cria documento em `documentIndex`.
- PDF de outro volume não gera `getMetadata`, não entra em `downloadCount` e não entra no fingerprint.
- PDF sem `volumeId` numa análise de volume entra no plano.
- Overlay expandido, minimizado e chip mostram o `stage` humanizado durante o download.
- Overlay escuta `progress/live`, não o documento do job com `prepManifest`.
- Query de revisão anterior com índice publicado e resultado vazio não lê o processo inteiro.
- Probe de job órfão encontra o job ativo do usuário da sessão mesmo com outras análises no projeto.
- Job terminal não deixa objetos em `.../prep/`.
- `analiseTelemetry.stageMs` de job com continuação soma as invocações.
- Job, fila, stale, retry e ficha de compatibilização seguem o lifecycle atual.
- Testes de assertividade e pipeline passam.

## Ordem sugerida

1. G1 + G2, porque a continuação e a indexação hoje se anulam.
2. G4 + G14 (índice do watchdog e stale da continuação), operacional, sem mudança de payload.
3. G3 + G11 + G6 + G5 + G10.
4. G7 + G8 + G12 + G13 + G9.

## Arquivos previstos

```
functions/src/services/analiseJobProcessor.ts
functions/src/services/prepManifest.ts
functions/src/services/pdfDownloadPlan.ts
functions/src/services/solicitacaoDocumentPreprocess.ts
functions/src/services/reindexSolicitacaoDocumentos.ts
functions/src/services/documentIndexService.ts
functions/src/services/providerCall.ts
functions/src/services/analysisJobFinalizers.ts
functions/src/index.ts
functions/src/solicitacoesLista.ts
functions/src/services/pipeline/pdfSplit.ts
functions/src/services/pipeline/pdfTextExtractor.ts
functions/src/services/feedbackAprendizadoService.ts
functions/src/services/goldenCaseService.ts
firestore.indexes.json
src/components/AnaliseProgressOverlay.tsx
src/utils/humanizeAnaliseJobStage.ts
src/services/solicitacao/analiseJobService.ts
src/context/AnaliseJobProvider.tsx
```
