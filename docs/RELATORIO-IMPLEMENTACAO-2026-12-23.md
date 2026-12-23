# Relatório de implementação — 23/12/2026

Registro da UX do andamento da análise com IA. O cliente passa a ver etapas curtas, no mesmo espírito de um prompt: a tela diz o que está acontecendo agora, sem o detalhe interno. O modelo continua recebendo os mesmos PDFs de projeto e de norma. Prompts, lotes em série e fila de 1 job por usuário **não mudaram**.

Produto: https://base-infra.web.app  
Projeto Firebase: `rerond-c747b`  
Branch: `fix/cronograma-ux-consistencia`  
Commit de produto: `95b1e56`  
Spec: `docs/superpowers/specs/2026-12-23-ux-andamento-analise-ia-design.md`  
Entrega anterior: `docs/RELATORIO-IMPLEMENTACAO-2026-12-22.md`

---

## 1. O que a revisão de 23/12 encontrou

O overlay já tinha percentual, barra e lista vertical. A lista não seguia o job. O título do modal ficava em “Gerando relatório técnico” do início ao fim. O detalhe mostrava nome de arquivo, RAG e lote técnico. O card da lista só dizia “Análise em andamento”.

| # | Sintoma | Causa |
|---|---------|--------|
| U1 | Lista com normas antes dos PDFs | Ordem visual diferente da ordem real do job |
| U2 | Título fixo “Gerando relatório técnico” | Overlay não lia a etapa atual |
| U3 | `Baixando 2 de 6 — memorial.pdf` | Token interno ia direto para a UI |
| U4 | `Selecionando trechos dos documentos` | RAG interno visível ao cliente |
| U5 | Card só com percentual | Lista ignorava `stage` |
| U6 | Compatibilização sem etapa | `runCompatibilizacao` só gravava o fim |
| U7 | Overlay mudo no começo | Tamanho dos PDFs rodava antes do primeiro `stage` |
| U8 | Barra parada no lote | Percentual só mudava no fim do lote |
| U9 | Painel “Parar esta análise” sempre aberto | Competia com a etapa atual |
| P1 | Continuação resolvia tamanho de novo | `getMetadata` mesmo com `prepResolvedSizes` completo |
| P2 | Continuação baixava normas custom de novo | PDF de norma não era reusado do Storage |

Fora desta entrega, de propósito: texto no lugar do PDF, normas em texto, lotes OpenAI em paralelo, mais de um job por usuário, mudança de prompt, checklist, modelo ou teto de assertividade.

---

## 2. O que entrou nesta entrega

### Etapas de cliente

O job continua gravando os tokens internos (`pdfs`, `fatiando`, `rag`, `checklist`, `pdf 2/6: …`). A UI traduz esses tokens para seis etapas:

1. Preparando a análise
2. Revisando os arquivos do projeto
3. Consultando as normas
4. Analisando a conformidade
5. Montando o parecer
6. Finalizando

Compatibilização usa “Compatibilizando os volumes”. Continuação com prep reusado usa “Retomando a análise”. Nome de arquivo, contagem `2 de 6`, “RAG”, “lote” e “fatia” não aparecem no overlay, no chip, no card nem no toast.

### Overlay, chip e card

- Overlay expandido, minimizado, chip e card da lista usam a mesma frase de etapa.
- A etapa atual pulsa. Etapa concluída fica marcada. Etapa futura fica apagada.
- O painel de parada fica atrás de “A análise está demorando?”.
- `progress/live` ganha `loteAtual` e `loteTotal`. Com mais de um lote, o apoio vira “Comparando o projeto com as normas · parte 2 de 3”.
- A solicitação espelha `analiseJobStage`, para o card mostrar a etapa mesmo fora do overlay em acompanhamento.

### Tokens e continuação

- Tokens novos de progresso: `tamanhos`, `contexto`, `compatibilizacao`.
- A fila grava `analiseJobStage: "prep"` no início.
- Continuação com `prepResolvedSizes` completo pula `getMetadata`.
- Continuação com a mesma URL e o mesmo tamanho relê o PDF de norma custom no Storage.
- A revisão antes do commit achou um recuo: no começo da continuação o job gravava `extracting` / `tamanhos` / 18% e o overlay voltava para preparação. A continuação agora permanece em `analyzing` / `continuation`, com o progresso já existente.

---

## 3. Testes e verificação

Rodado em 23/12/2026, antes do commit de produto:

- `npx tsc -b`: sem erro.
- `npm --prefix functions run build`: sem erro.
- `npm test`: **67 arquivos, 327 testes passando**.
- `npm run test:assertividade`: **6 arquivos, 30 testes passando**.

A revisão depois da implementação confirmou o recuo da continuação e o corrigiu antes do commit. Em produção, com sessão real em https://base-infra.web.app/solicitacoes, o overlay, o card e o chip mostraram as etapas de cliente e não mostraram nome de arquivo.

Um hard refresh foi necessário nesta sessão porque o HTML em cache ainda apontava para o bundle anterior. O `firebase.json` aplica `no-cache` só em `**/*.html`; as rotas da SPA (`/solicitacoes`) saem com `max-age=3600`. Isso já existia antes desta entrega. Recarregar a página busca o `index.html` novo.

---

## 4. Três telas

Prints de produção, 23/12/2026, sessão autenticada em https://base-infra.web.app. Análise ao vivo da solicitação Construtora Ápia (PAC executivo, Volume I). Não são preview HTML.

### 01 — Overlay revisando os arquivos

O modal deixa de mostrar o nome do PDF e diz `Revisando os arquivos do projeto`. A lista já marca `Preparando a análise` como concluída.

![Overlay de produção revisando os arquivos do projeto](prints-2026-12-23/01-overlay-arquivos.png)

### 02 — Overlay consultando as normas

A etapa seguinte é `Consultando as normas`, com o apoio `Separando as normas e o histórico desta análise`. Arquivos já aparecem concluídos.

![Overlay de produção consultando as normas](prints-2026-12-23/02-overlay-normas.png)

### 03 — Card e overlay minimizado

O card da Construtora Ápia mostra `Analisando a conformidade` e `68%`. O chip minimizado repete `68% · Analisando a conformidade`.

![Card e overlay minimizado em produção com a etapa de conformidade](prints-2026-12-23/03-card-minimizado.png)

---

## 5. Arquivos

```
docs/superpowers/specs/2026-12-23-ux-andamento-analise-ia-design.md
src/utils/analiseClienteEtapa.ts
src/utils/analiseClienteEtapa.test.ts
src/components/AnaliseProgressOverlay.tsx
src/components/AnaliseProgressOverlay.css
src/context/AnaliseJobProvider.tsx
src/views/Solicitacoes.tsx
src/views/Solicitacoes.css
src/models/AnaliseJob.ts
src/models/Solicitacao.ts
src/services/solicitacao/analiseJobService.ts
src/services/solicitacao/solicitacaoLista.ts
src/services/solicitacao/solicitacaoService.ts
functions/src/services/analiseJobProcessor.ts
functions/src/services/analisePrepReuse.ts
functions/src/services/analiseQueueService.ts
functions/src/services/fichaAnalise.ts
functions/src/services/analysisJobFinalizers.ts
functions/src/solicitacoesLista.ts
docs/prints-2026-12-23/
```

---

## 6. Publicação

| Ação | Detalhe |
|------|---------|
| Branch | `fix/cronograma-ux-consistencia` |
| Commit de produto | `95b1e56` |
| Push | `origin/fix/cronograma-ux-consistencia` |
| Functions | `npm run firebase:deploy:functions` — 11 functions atualizadas |
| Hosting | `npm run firebase:deploy:hosting` — https://base-infra.web.app e https://rerond-c747b.web.app |

`main` não foi mergeado neste relatório. O hosting e as functions publicados são o build desta branch.

---

*Registro interno Borderless / Baseinfra — 23/12/2026.*
