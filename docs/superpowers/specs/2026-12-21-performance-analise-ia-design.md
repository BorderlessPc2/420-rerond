# Performance do processamento de solicitações com IA

**Data:** 21/12/2026  
**Alvo:** `runAnaliseJob`, índice documental, reindex, overlay de progresso  
**Continua:** specs de 07/12 (lista leve) e 13/12 (download em 3 workers, RAG com `documentIndex`)  
**Escopo escolhido:** conservador. O modelo continua recebendo os mesmos PDFs de projeto e de norma.

## Objetivo

Reduzir o tempo de prep e de continuação, o pico de memória e o silêncio do overlay, sem mudar prompts, lotes em série, fila de 1 job por usuário nem o payload enviado à OpenAI.

## Fora desta spec

- Trocar PDF do projeto por texto, mesmo com índice `ready`.
- Enviar normas como texto extraído.
- Lotes OpenAI em paralelo.
- Mais de um job simultâneo por usuário.
- Mudar prompts, checklists, modelo (`gpt-4.1`) ou tetos de assertividade.
- `minInstances`.

## Decisões fechadas

1. O modelo continua recebendo os mesmos PDFs de projeto e de norma, na mesma ordem de `sharedParts`.
2. Lotes continuam em série. Continuação continua só entre lotes, com o mesmo budget de 8 min.
3. Fila continua com 1 job `running` por usuário.
4. Download só do que a análise vai usar: filtrar volume e aplicar limite antes do Storage, usando `arquivosMeta.tamanhoBytes` (ou `sizeBytes`) quando existir; senão `getMetadata` do objeto. Sem tamanho, o arquivo ainda é baixado.
5. Continuação reusa um manifesto de prep no job se o fingerprint dos arquivos não mudou. Fingerprint = URLs + tamanhos + `analiseEtapa` + tipo. Se divergir, refaz o prep.
6. Fatias de PDF grandes podem ser gravadas no Storage sob `solicitacoes/{id}/analiseJobs/{jobId}/prep/` só para a continuação daquele job.
7. Progresso: gravar `stage`/`progress`/`heartbeatAt` no job a cada arquivo; espelhar na solicitação no máximo a cada 2 s, e sempre na mudança de estado.
8. Overlay mostra `job.stage` quando existir. Sem stage, mantém o texto atual.
9. Telemetria ganha `stageMs`, `downloadCount`, `downloadSkippedByLimit`, `continuationCount` e `durationTotalMs`. `durationMs` da invocação permanece.
10. Testes de assertividade e do pipeline precisam continuar passando. Nenhuma mudança de prompt.

## Frentes

### A. Telemetria por estágio

`stageMs`: `{ download, split, normas, rag, analyze, consolidate }`.

### B. Download seletivo e memória

Filtrar volume e limites antes do download. Depois do split, soltar buffers originais que o RAG e a inferência de tipo já usaram, antes do loop de lotes.

### C. Prep reutilizável na continuação

Gravar `prepManifest` no job. Na continuação com fingerprint igual: não inferir tipo de novo; reusar bloco RAG do manifesto; baixar PDFs de novo; reusar fatias do path de prep quando existirem.

### D. Índice, reindex e normas

`getAll` no índice. Reindex pula PDF `ready` com o mesmo tamanho. Normas custom em pool de 3. Cache em memória do catálogo em disco.

### E. Writes, timeout e revisão anterior

Throttle de 2 s no espelho da solicitação durante o download. Cliente OpenAI com timeout de 8 min e `maxRetries: 0` (o retry da aplicação permanece com 6 tentativas). Query `processoId` + `numeroRevisao` com fallback para o scan atual.

### F. Overlay e attach do job

Overlay mostra o `stage` do job. Attach pela fila não espera o documento completo quando `running.titulo` já existe.

## Aceite

- Análise nova com os mesmos PDFs produz o mesmo tipo de payload ao modelo (arquivos de projeto + normas anexadas).
- Continuação com fingerprint igual não chama `inferTipoRelatorio` de novo e não reextrai RAG se o manifesto estiver íntegro.
- PDF de outro volume não entra em `downloadCount`.
- Overlay em extração mostra o `stage` do job.
- `analiseTelemetry.stageMs` preenchido em job concluído.
- Job, fila, stale, retry e ficha de compatibilização seguem o lifecycle atual.
- Testes de assertividade e pipeline passam.
