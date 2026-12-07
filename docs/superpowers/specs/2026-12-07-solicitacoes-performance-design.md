# Performance da área de Solicitações

**Data:** 07/12/2026  
**Alvo:** lista `/solicitacoes`, `AnaliseJobProvider`, `RelatorioViewer` / versões, overlay de progresso, confirmação das functions de fila/stale  
**Contexto:** auditoria de lentidão e travamento (lista full-doc, re-render por heartbeat, relatório pesado no complete)

## Objetivo

A lista de solicitações carrega só o necessário para o card, pagina com cursor, e o progresso da análise atualiza no máximo o card em tracking (com throttle). O relatório e as versões só entram sob demanda. O overlay deixa de disparar `setState` a 5 Hz. Jobs “congelados” em porcentagem passam por um checklist de deploy/confirmação das functions de fila e stale — não só por otimização de UI.

## Fora desta spec

- Reescrever o pipeline de IA (tokens, lotes, prompts).
- Virtualizar a grade de cards com windowing (react-window etc.). Paginação por página já reduz o DOM.
- Contadores agregados no servidor para o Dashboard (pode continuar com a lista leve nesta entrega).
- Mudar o modelo Firestore para separar `relatorioIA` em subcoleção (opcional futuro; esta spec usa `select` + fetch sob demanda).
- Alterar o fluxo de criação em `/nova-solicitacao` além de não passar a depender de `getAllSolicitacoes`.

## Decisões fechadas

1. Nova API de lista: `getSolicitacoesLista`. `getAllSolicitacoes` deixa de ser usada pela UI de lista/dashboard/métricas/provider. Pode permanecer só para scripts ou ser marcada deprecated e redirecionar para lista completa paginada internamente se ainda houver caller.
2. Projeção no **Admin SDK** via callable `listSolicitacoesLeve` (o cliente Firebase JS v12 não exporta `select`). Página padrão: **30** itens. Cursor: `cursorId` do último doc. Ordenação: `createdAt` desc.
3. O Provider **não** chama mais `getAllSolicitacoes` no mount. Job ativo vem de `analiseFila/{uid}.running` (já inscrito) ou, na ausência de `running`, de uma query pontual `where('activeAnaliseJobId', '!=', null)` **limit 1** com `select` dos campos de job — nunca da coleção completa.
4. Updates de progresso na lista: patch do item por `id` + **throttle de 1000 ms**. Snapshots do job continuam alimentando o overlay sem throttle (estado do job no provider).
5. Conclusão do job: atualiza o card (status, flags) e **não** abre `RelatorioViewer`. Banner/status opcional: “Análise concluída.” O botão “Ver relatório” carrega o detalhe.
6. Overlay simulado: intervalo **≥ 500 ms**. Preferência: manter o timer a 500 ms; se o progresso for só visual, CSS `transition` no width da barra.
7. Item 5 da auditoria é **confirmação operacional** (deploy + smoke), não feature de produto. Entra como critério de aceite e checklist no plano.

## 1. Lista leve

### Tipo `SolicitacaoListaItem`

Campos mínimos do card e do tracking de job (nomes alinhados ao modelo atual):

```ts
{
  id: string
  titulo: string
  tipoObra: string
  localizacao: string
  status: Solicitacao['status']
  createdAt?: Date
  updatedAt?: Date
  analisadoPorIA?: boolean
  analisadoEm?: Date
  nomeConcessionaria?: string | null
  concessionariaId?: string | null
  tipoAnaliseId?: string | null
  tipoAnaliseNomeUsado?: string | null
  tipoAnaliseDescricao?: string | null
  tipoRelatorio?: TipoRelatorio | null
  analiseVersaoAtual?: number | null
  analiseJobStatus?: AnaliseJobState | null
  analiseJobProgress?: number | null
  activeAnaliseJobId?: string | null
  analiseErroMensagem?: string | null
  analiseRetryBlockedUntil?: Date | null
  /** Há texto de relatório/parecer/checklist — sem trazer o conteúdo. */
  temRelatorio: boolean
}
```

`temRelatorio` é derivado no map: verdadeiro se qualquer um de `relatorioIA`, `parecerTecnico` ou `checklistConformidade` veio não vazio **no documento projetado**. Para isso o `select` **inclui** esses três campos **só** para o booleano — **não**. Em vez disso: gravar no documento um campo booleano `temRelatorio` atualizado pelo backend ao finalizar análise, **ou** incluir no `select` apenas flags já existentes (`analisadoPorIA`) e tratar “Ver relatório” habilitado quando `analisadoPorIA === true` ou `status === 'em_analise'` com versão.

**Decisão:** não projetar os textos grandes. O botão “Ver relatório” fica habilitado quando `analisadoPorIA === true` **ou** `analiseVersaoAtual != null` **ou** status ∈ `{aprovada, rejeitada, em_analise}` com `analiseJobStatus === 'completed'` no card. Se o detalhe vier vazio, o viewer mostra estado vazio (já existe caminho). Assim o `select` **nunca** pede `relatorioIA`, `parecerTecnico`, `checklistConformidade`, `complementosChecklist`, `conferenciaInputs`, `analiseTelemetry`, `evidenceVerification`, `documentRagChunkIds`, `historicoEdicoes`.

### Callable `listSolicitacoesLeve`

Ações: `lista` | `jobsAtivos` | `versoesMeta`. Campos de lista no Admin `.select(...)` (sem `relatorioIA` / parecer / checklist). `lista` usa `pageSize + 1` para `hasMore` e devolve `cursorId`.

### API cliente

```ts
getSolicitacoesLista(options?: {
  pageSize?: number // default 30, max 50
  cursorId?: string | null
  includeMetricasFields?: boolean
}): Promise<{
  items: SolicitacaoListaItem[]
  cursorId: string | null
  hasMore: boolean
}>
```

### Callers

| Caller | Mudança |
| --- | --- |
| `Solicitacoes.tsx` | Usa `getSolicitacoesLista`; botão “Carregar mais” quando `hasMore`; estado guarda `cursor`. |
| `Dashboard.tsx` | Usa lista leve (pode pedir `pageSize: 50` uma vez para cards/resumo, ou paginar se necessário). Não chama `getAllSolicitacoes`. |
| `MetricasIA.tsx` | Idem: lista leve ou páginas sucessivas só com campos de métrica se já estiverem no select; telemetria pesada fora desta entrega — se a tela precisar de `analiseTelemetry`, adicionar esse campo ao select **só** nessa chamada (função irmã ou option `includeTelemetry`), nunca na lista de Solicitações. |
| `AnaliseJobProvider` | Remove `getAllSolicitacoes` do mount. |

### Detalhe completo

`getSolicitacaoById` permanece full-document para edição, viewer e pós-análise pontual.

Índice: `createdAt` desc já usado hoje. Query com `activeAnaliseJobId != null` (provider fallback) precisa de índice Firestore; se o console pedir, versionar em `firestore.indexes.json`.

## 2. Sync do job ativo no Provider (sem coleção inteira)

Ordem no mount / login:

1. Se `subscribeAnaliseFila` já entregou `running.solicitacaoId` + `running.jobId` → `beginJob` / `attachActiveJob` como o effect de `fila.running` já faz. **Não** buscar a coleção.
2. Se a fila existe e `running` é null → nada a anexar (itens só na fila aguardam).
3. Fallback raro (fila ausente, job órfão no doc): uma query

```ts
query(
  collection(db, 'solicitacoes'),
  where('activeAnaliseJobId', '!=', null),
  limit(5),
  select('titulo', 'nomeConcessionaria', 'concessionariaId', 'analiseJobStatus', 'analiseJobProgress', 'activeAnaliseJobId', 'analiseRetryBlockedUntil'),
)
```

Filtrar no cliente com `isActiveJobState(analiseJobStatus)` e anexar o **primeiro**. Não paginar o resto. Se a query exigir índice composto e falhar, logar e seguir só com a fila — não voltar para `getAllSolicitacoes`.

Remover o `useEffect` que chama `getAllSolicitacoes` + `syncedOnMountRef` baseado nisso.

## 3. Throttling do update da lista

### Contrato do callback

`registerOnJobUpdate` continua existindo. Em `Solicitacoes.tsx`:

- Manter `solicitacoes` como array para render.
- Guardar `Map` ou atualizar por id:

```ts
setSolicitacoes((prev) => {
  const i = prev.findIndex((s) => s.id === solicitacaoId)
  if (i < 0) return prev
  const atual = prev[i]
  // se campos relevantes iguais, return prev (evitar re-render)
  const next = { ...atual, analiseJobStatus, analiseJobProgress, activeAnaliseJobId, ... }
  if (mesmoConteudoRelevante(atual, next)) return prev
  const copy = prev.slice()
  copy[i] = next
  return copy
})
```

- **Throttle 1000 ms:** o handler registrado no provider recebe todos os snapshots; a view acumula o último job em `ref` e só aplica o `setSolicitacoes` no máximo a cada 1 s. No estado terminal (`completed` | `failed` | `blocked` | `stale` | `cancelled`), **flush imediato** (sem esperar o timer).

O overlay / `setActiveJob` no provider **não** usa esse throttle.

### Provider

Opcional nesta entrega: o provider pode expor `registerOnJobUpdate` já com flush terminal; a view é responsável pelo throttle. Não remapear `prev.map` em todos os itens — só o índice encontrado.

## 4. Relatório sob demanda

### Conclusão do job

Em `Solicitacoes.tsx`, `registerOnJobCompleted`:

1. `getSolicitacaoById(solicitacaoId)` **ou**, preferível, merge só dos campos de card a partir do job + patch local (`analisadoPorIA: true`, limpar `activeAnaliseJobId`, progress 100 / status).
2. Atualizar o item na lista.
3. **Não** chamar `setRelatorioAberto`.
4. Opcional: `setNotice('Análise concluída. Abra Ver relatório para ler o resultado.')`.

O provider no `completed` continua podendo chamar o handler e depois `dismissOverlay` conforme a fila.

### Abrir relatório

`handleVerRelatorio`:

1. Se já houver cache em memória para aquele id (opcional), reutilizar.
2. Senão `setRelatorioLoading(true)`, `getSolicitacaoById(id)`, montar `buildRelatorioAberto`, abrir viewer.
3. Erro: banner na lista, não abrir modal vazio.

O card usa `SolicitacaoListaItem`; o viewer recebe o detalhe completo só após o fetch.

### Versões — só metadados na lista

Nova função:

```ts
listAnaliseVersoesMeta(solicitacaoId: string): Promise<Array<{
  id: string
  versao: number
  createdAt?: Date
  jobId?: string | null
}>>
```

Query com `select('versao', 'createdAt', 'jobId')` + `orderBy('versao', 'desc')`.

`listAnaliseVersoes` full (com parecer/checklist/relatorio) **só** quando o usuário escolhe uma versão histórica no select — aí `getAnaliseVersao(solicitacaoId, versao)` com `getDoc` do doc `vN`.

`RelatorioViewer` no mount:

- chama `listAnaliseVersoesMeta`, não a lista full;
- ao trocar para versão ≠ atual, busca o doc completo daquela versão;
- “atual” usa os props já carregados do `getSolicitacaoById`.

## 5. Overlay — intervalo ≥ 500 ms

Em `AnaliseProgressOverlay.tsx`, no efeito de progresso simulado (`usesRealJob === false`):

- Trocar `setInterval(..., 200)` por **`500`**.
- Na barra de progresso (real ou simulada), CSS `transition: width 400ms linear` (ou equivalente já existente) para suavizar entre ticks.
- Não introduzir segundo timer. Com `usesRealJob === true`, continuar sem intervalo simulado (só props do job).

Aceite: no perfil de React, com overlay simulado aberto, frequência de updates do componente ≤ 2/s por esse timer.

## 6. Deploy / confirmação fila e stale (item 5)

Não é mudança de produto na UI. Critérios:

1. Confirmar que o código em `functions/src` com `releaseStale`, `repair`, `isJobStale` / `JOB_LIMITS` está o que está deployado (`firebase deploy --only functions` das functions: `gerenciarFilaAnalise`, `processAnaliseJob`, `watchdogAnaliseJobs`, `continueAnaliseJob` conforme o `index.ts` atual).
2. Smoke manual: iniciar análise; no overlay, progresso sobe; forçar stale (ou aguardar watchdog) e verificar que o job vai para `stale`/`cancelled` e a fila promove o próximo — sem overlay preso em ~76% após F5.
3. Se o sintoma reportado for **só** UI lenta com job saudável (heartbeat fresco), o item 5 está **fora** da correção de frontend; se for % congelado com heartbeat velho, priorizar deploy/repair antes de mais UI.

Documentar o checklist no plano de implementação; não criar tela de “diagnóstico” nesta entrega.

## Arquivos

- `src/services/solicitacao/solicitacaoService.ts` — `getSolicitacoesLista`, `SolicitacaoListaItem`, deprecar uso de `getAllSolicitacoes` na UI.
- `src/views/Solicitacoes.tsx` — lista paginada, throttle, complete sem viewer, Ver relatório com fetch.
- `src/context/AnaliseJobProvider.tsx` — sync via fila / query leve; remover `getAllSolicitacoes`.
- `src/views/Dashboard.tsx`, `src/views/MetricasIA.tsx` — migrar para lista leve.
- `src/services/analiseVersao/analiseVersaoService.ts` — `listAnaliseVersoesMeta`, `getAnaliseVersao`.
- `src/components/RelatorioViewer.tsx` — meta no mount; full sob seleção.
- `src/components/AnaliseProgressOverlay.tsx` — intervalo 500 ms + transition.
- `firestore.indexes.json` — se a query `activeAnaliseJobId != null` exigir.
- Testes: map/lista (`solicitacaoLista.test.ts`), throttle helper se extraído, meta de versões.

## Aceite

1. Abrir `/solicitacoes` não baixa `relatorioIA` / parecer / checklist na query da lista (verificar no painel Network / tamanho da resposta Firestore ou log de campos).
2. “Carregar mais” traz a próxima página; a primeira tem no máximo 30 (ou pageSize configurado).
3. Com análise em andamento, o React Profiler não mostra re-render de todos os cards a cada snapshot; updates de progresso na lista ≤ ~1/s, com flush imediato no terminal.
4. Fim da análise: overlay trata complete/fila; a lista **não** abre o modal de relatório sozinha.
5. “Ver relatório” mostra loading e só então o viewer; o select de versões não baixa N relatórios completos de uma vez.
6. Overlay simulado atualiza no máximo a cada 500 ms.
7. Checklist de deploy/stale executado e registrado (pass/fail) antes de considerar o item 5 fechado.
8. Dashboard e Métricas não chamam mais `getAllSolicitacoes` full-doc.
