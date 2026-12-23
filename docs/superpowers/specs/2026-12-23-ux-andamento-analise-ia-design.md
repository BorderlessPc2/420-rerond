# UX do andamento da análise com IA

**Data:** 23/12/2026  
**Alvo:** overlay, chip, card da lista, textos de etapa, silêncio do job durante prep e lote  
**Continua:** `docs/superpowers/specs/2026-12-22-performance-analise-ia-gaps-design.md`  
**Contexto do repositório:** o job monta o pedido ao modelo com PDFs do projeto, PDFs de norma, RAG do `documentIndex`, feedbacks aprovados, golden cases e memória da revisão anterior. A UI hoje mostra pedaços técnicos desse caminho (`pdf 2/6: memorial.pdf`, `Selecionando trechos dos documentos`) e, em vários momentos, uma etapa que não é a que está rodando.

## Objetivo

O cliente acompanha a análise como acompanha um prompt: poucas frases claras, na ordem em que o trabalho acontece, sem o detalhe interno. A tela diz o que está sendo feito agora. Não inventa etapa que o job ainda não começou e não mostra nome de arquivo, RAG, lote técnico nem fatia de PDF.

O payload do modelo, os prompts, os lotes em série e a fila de 1 job por usuário permanecem iguais.

## O que a revisão encontrou

O overlay já tem percentual, barra e lista vertical. A lista não segue o job.

Ordem real do job: fila → tamanho dos PDFs → download → fatiar PDF grande → tipo de relatório → normas → RAG → feedback/golden/revisão → análise dos documentos → parecer.

Ordem da lista no overlay: Preparando análise → Carregando normas → Extraindo documentos → Analisando conformidade → Gerando relatório → Finalizando.

`mapJobStateToOverlayStage` pula `normas` e manda `extracting` para “Extraindo documentos” e `analyzing` para “Analisando conformidade”. Enquanto o job carrega normas ou monta o RAG, o título da etapa diz “Analisando conformidade com IA” e o detalhe diz “Carregando normas de referência”. O título do modal permanece “Gerando relatório técnico” do início ao fim.

Outros furos de leitura:

| # | O que a pessoa vê | O que o job faz |
|---|-------------------|-----------------|
| U1 | Lista com normas antes dos PDFs | PDFs primeiro, normas depois |
| U2 | Título fixo “Gerando relatório técnico” | Prep, normas e análise ainda não geraram relatório |
| U3 | `Baixando 2 de 6 — memorial.pdf` | Detalhe interno; o cliente precisa saber que os arquivos estão sendo revistos |
| U4 | `Selecionando trechos dos documentos` | RAG interno |
| U5 | Card da lista só “Análise em andamento” + % | O overlay já tem `stage`; o card ignora |
| U6 | Compatibilização sem etapa no job | `runCompatibilizacao` chama o modelo e só grava o fim |
| U7 | Overlay mudo no começo | Tamanho dos PDFs e leitura de perfil/tipo rodam antes do primeiro `stage` `pdfs` |
| U8 | Barra parada vários minutos no lote | O percentual só muda quando o lote termina; o texto continua “Analisando conformidade do lote” |
| U9 | Painel “Parar esta análise” sempre aberto | Compete com a etapa atual; o encerramento já existe no toast quando a análise para |

## Fora desta spec

- Trocar PDF do projeto por texto.
- Enviar normas como texto extraído.
- Lotes OpenAI em paralelo.
- Mais de um job simultâneo por usuário.
- Mudar prompts, checklists, modelo (`gpt-4.1`) ou tetos de assertividade.
- Mostrar o raciocínio do modelo, tokens, checklist parcial ou nome de arquivo no overlay.
- Simular etapas no cliente quando o job ainda não gravou `stage`. O progresso antigo por tempo (`simulatedPercent`) só vale se não houver `jobState`.
- Redesign da ficha, do relatório ou do modal de reanálise, além do texto do botão enquanto a análise corre.

## Decisões fechadas

1. A UI fala em etapas de cliente. O job continua gravando os tokens internos (`pdfs`, `fatiando`, `rag`, `checklist`, `pdf 2/6: …`). A tradução fica no cliente.
2. A lista vertical usa a mesma etapa de cliente que o título. A etapa atual pulsa. Etapa concluída fica marcada. Etapa futura fica apagada.
3. Nome de arquivo, contagem `2 de 6`, “RAG”, “lote” e “fatia” não aparecem no overlay, no chip, no card nem no toast.
4. O percentual continua sendo o `progress` do job. A barra não avança sozinha durante a chamada ao modelo. O pulso da etapa atual é o sinal de que o trabalho segue.
5. Card da lista, overlay expandido, overlay minimizado e chip oculto usam a mesma frase de etapa.
6. Continuação com prep reusado usa o título “Retomando a análise” e a frase “Seguindo a comparação do projeto com as normas”. A lista marca “Analisando a conformidade”. Não volta para revisão de arquivos.
7. Compatibilização grava `stage` próprio e usa a etapa de cliente “Compatibilizando os volumes”.
8. Performance desta entrega só corta trabalho repetido que a continuação ainda paga e que não muda o PDF enviado ao modelo.
9. Testes de assertividade e do pipeline continuam passando.

## Etapas de cliente

Seis etapas, nesta ordem. Cada uma cobre vários tokens internos.

| Etapa de cliente | Título | Frase de apoio | Tokens internos |
|------------------|--------|----------------|-----------------|
| `preparando` | Preparando a análise | Conferindo a solicitação e os documentos enviados | `prep`, `queued`, `uploaded`, `tamanhos` |
| `arquivos` | Revisando os arquivos do projeto | Lendo os PDFs que entram nesta análise | `pdfs`, `pdf N/M: …`, `fatiando`, `tipo` |
| `normas` | Consultando as normas | Separando as normas e o histórico desta análise | `normas`, `rag`, `contexto` |
| `analisando` | Analisando a conformidade | Comparando o projeto com as normas | `checklist`, `continuation`, `retry_waiting`, `continuation_waiting` |
| `parecer` | Montando o parecer | Organizando o relatório técnico | `parecer`, `generating_report` |
| `finalizando` | Finalizando | Gravando o resultado da análise | `completed` no instante em que o overlay ainda está aberto |

Compatibilização usa uma sétima leitura, fora da lista de seis: título “Compatibilizando os volumes”, apoio “Cruzando os apontamentos de cada volume”.

Frases de apoio são estáveis. Não rotacionam texto inventado a cada segundo. O pulso e a troca de etapa bastam.

Quando o job está em `checklist` e `progress` já passou de 68, a frase de apoio pode acrescentar o avanço real dos lotes só se o job gravar `loteAtual` e `loteTotal` no `progress/live`. Texto: “Comparando o projeto com as normas · parte 2 de 3”. Sem esses campos, fica a frase estável. “Parte” é o único número extra permitido, e só quando há mais de um lote.

## Comportamento da UI

### Overlay expandido

- Título do modal: a etapa de cliente atual. Continuação usa “Retomando a análise”. Compatibilização usa “Compatibilizando os volumes”. O título deixa de ser sempre “Gerando relatório técnico”.
- Subtítulo: continua com o nome da solicitação e a concessionária.
- Bloco atual: ícone da etapa, título da etapa, frase de apoio.
- Lista: as seis etapas de cliente, na ordem da tabela.
- A etapa atual tem ponto pulsante. `prefers-reduced-motion: reduce` desliga o pulso e mantém o destaque de cor.
- O painel “Parar esta análise” sai do fluxo normal. Fica atrás de um texto “A análise está demorando?” que abre o mesmo botão. Em `semAvanco`, o painel continua visível como hoje, salvo quando o toast da lista já cobre o aviso.
- Falha, bloqueio, stale e cancelamento mantêm o título e as ações atuais.

### Overlay minimizado, chip e card

- Minimizado e chip: `{percentual}% · {título da etapa de cliente}`.
- Card da lista, quando a análise daquele card está ativa: a linha de progresso mostra o título da etapa de cliente no lugar de “Análise em andamento”. O percentual permanece à direita.
- O card só tem `analiseJobStatus` e `analiseJobProgress` espelhados na solicitação. Para a frase da etapa, o card da solicitação em acompanhamento usa `activeJob.stage`. Os outros cards em andamento continuam com “Análise em andamento” até existir `analiseJobStage` no espelho da solicitação. Esta entrega grava `analiseJobStage` junto com `analiseJobStatus` no espelho já existente, no máximo a cada 2 s e em toda mudança de estado.

### Fila

Sem job em execução, o overlay de fila permanece como está.

## Contrato do job

Tokens novos, só de progresso:

| Token | Quando grava | Estado | Progresso sugerido |
|-------|----------------|--------|--------------------|
| `tamanhos` | Antes de resolver tamanho dos PDFs | `extracting` | 18 |
| `contexto` | Antes de feedback, golden e revisão anterior, se não houver reuso | `analyzing` | 62 |
| `compatibilizacao` | No início de `runCompatibilizacao` | `analyzing` | 40 |
| `checklist` | Igual a hoje, e também no início de cada lote | `analyzing` | 68–84 |

`progress/live` ganha `loteAtual` e `loteTotal` quando `plannedBatches.length > 1`. O listener do overlay já lê esse documento; passa a ler esses dois campos.

O espelho da solicitação ganha `analiseJobStage` com o token interno. A lista não precisa ouvir `progress/live` de cada card.

Heartbeat durante a chamada ao modelo continua. O aviso de “sem avanço” continua baseado em silêncio de `state`/`progress`/`stage`/`heartbeatAt`.

## Performance ainda aberta

A entrega de 22/12 fechou o reuso de fatias, o preprocess das fatias e o listener curto. A continuação ainda paga trabalho que não muda o pedido ao modelo:

| # | Sintoma | Decisão |
|---|---------|---------|
| P1 | Continuação com fingerprint igual ainda resolve tamanho de todos os PDFs do volume | Se `prepResolvedSizes` cobre todas as URLs do plano, pular `getMetadata`. Tamanho que faltar continua resolvendo só esse arquivo |
| P2 | Continuação baixa de novo as normas custom | Guardar no job as URLs e tamanhos das normas custom já usadas. Na continuação com o mesmo fingerprint, reler o PDF do Storage; se a URL ou o tamanho mudou, baixar de novo. O arquivo anexado ao modelo permanece o mesmo |
| P3 | Normas de catálogo são relidas do disco em toda invocação | Manter o cache da instância. Sem mudança de payload. Fora do caminho crítico desta spec se o cache já acertar |
| P4 | `runCompatibilizacao` não atualiza `stage` nem `progress/live` até o fim | Coberto por U6: gravar `compatibilizacao` no início e heartbeat durante a chamada, que `providerCall` já faz |

P1 e P2 entram nesta entrega porque a continuação ainda parece lenta e o overlay, com a UX nova, ficaria em “Retomando a análise” enquanto o job refaz prep invisível.

Fora: download paralelo acima de 3, split acima de pool 2, Base64 just-in-time, `minInstances`.

## Aceite

- Com `stage = "pdf 2/6: memorial.pdf"`, overlay, chip e card mostram “Revisando os arquivos do projeto” e não mostram `memorial.pdf`.
- Com `stage = "normas"` ou `"rag"` ou `"contexto"`, a lista marca “Consultando as normas”. O título do modal é essa etapa.
- Com `stage = "checklist"`, a lista marca “Analisando a conformidade”. A etapa “Consultando as normas” aparece concluída.
- A lista vertical nunca mostra normas antes dos arquivos.
- Continuação com prep reusado mostra o título “Retomando a análise”, marca “Analisando a conformidade” na lista e não mostra “Revisando os arquivos do projeto”.
- Compatibilização mostra “Compatibilizando os volumes” enquanto o modelo responde.
- Card em acompanhamento mostra a etapa de cliente. Card de outra análise em andamento mostra a etapa se `analiseJobStage` existir.
- `prefers-reduced-motion` remove o pulso.
- Continuação com `prepResolvedSizes` completo não chama `getMetadata`.
- Continuação com as mesmas normas custom não baixa de novo o PDF se URL e tamanho batem.
- Prompts, ordem de `sharedParts`, lotes em série e 1 job por usuário não mudam.
- `npm test` e `npm run test:assertividade` passam.

## Arquivos previstos

```
src/utils/analiseClienteEtapa.ts
src/utils/analiseClienteEtapa.test.ts
src/utils/humanizeAnaliseJobStage.ts
src/components/AnaliseProgressOverlay.tsx
src/components/AnaliseProgressOverlay.css
src/context/AnaliseJobProvider.tsx
src/views/Solicitacoes.tsx
src/models/AnaliseJob.ts
src/services/solicitacao/analiseJobService.ts
functions/src/services/analiseJobProcessor.ts
functions/src/services/fichaAnalise.ts
functions/src/services/analysisJobFinalizers.ts
```

`humanizeAnaliseJobStage` deixa de ser a frase principal da UI. Pode permanecer para log e teste de token, ou ser absorvido por `analiseClienteEtapa`. A spec de implementação usa um único mapeamento de token interno → etapa de cliente.

## Ordem sugerida

1. Mapeamento de etapas e testes de copy, sem mudar o job.
2. Overlay, chip e card.
3. Tokens `tamanhos`, `contexto`, `compatibilizacao`, `loteAtual`/`loteTotal` e espelho `analiseJobStage`.
4. P1 e P2 na continuação.
