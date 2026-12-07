# Relatório de implementação — Acessos, performance de Solicitações, skeletons e UI de cards

**Data:** 07/12/2026  
**Projeto:** 420-rerond  
**Branch:** `main`  
**Aplicação:** https://rerond-c747b.web.app  
**Firebase project:** `rerond-c747b` (região das callables: `southamerica-east1`)  
**Specs de referência:**

- `docs/superpowers/specs/2026-12-07-admin-acessos-criar-editar-design.md`
- `docs/superpowers/specs/2026-12-07-solicitacoes-performance-design.md`

---

## Resumo executivo

Entrega de quatro frentes no mesmo dia:

1. **Administração de acessos** — criação e edição separadas, senha provisória, troca obrigatória no primeiro acesso, validação espelhada cliente/servidor e UX de lista/formulário.
2. **Performance da área Solicitações** — lista leve via callable, paginação, throttle de progresso, relatório sob demanda, versões só com metadados, provider sem `getAllSolicitacoes`, overlay a 500 ms; migração de Dashboard e Métricas IA.
3. **Correções pós-auditoria** — autorização em `listSolicitacoesLeve`, redeploy de `adminPlatformMembro`, conclusão de job sem `getSolicitacaoById` full na lista.
4. **Experiência de carregamento e cards** — skeletons nos módulos que ainda usavam texto/spinner; redesign do card de solicitação na grade.

---

## 1. Acessos da plataforma (`/admin/acessos`)

### Objetivo

Substituir o fluxo único `upsert` por operações explícitas, garantir consistência Auth + Firestore, e impedir contas novas sem perfil ou sem troca de senha no primeiro login.

### Backend — `adminPlatformMembro`

| Ação | Comportamento |
|------|----------------|
| `checarEmail` | Consulta se o e-mail já pertence a outra conta (`ignorarUid` na edição). |
| `create` | Cria Auth + doc, repara órfão legado, retorna `senhaProvisoria` uma única vez. |
| `update` | Atualiza o mesmo `uid`; senha opcional liga `trocarSenha`. |
| `confirmarTrocaSenha` | Usuário logado define senha ≥ 8 caracteres e desliga `tocrarSenha`. |
| `upsert` | Removido — responde `invalid-argument`. |

**Arquivos principais:**

- `functions/src/platformMembros.ts` — ações, compensação (`deleteUser` se `set` falhar após `createUser`), claims, auditoria.
- `functions/src/platformMembrosValidacao.ts` — validação pura (e-mail, senha, módulos, gestão).
- `functions/src/platformMembros.validacao.test.ts` — testes da validação.

### Frontend

| Artefato | Entrega |
|----------|---------|
| `src/services/platformMembroClient.ts` | `checarEmailPlataforma`, `criarPlatformMembro`, `atualizarPlatformMembro`, `confirmarTrocaSenha`. |
| `src/views/adminAcessosForm.ts` | Validação, rótulos de papel, ordenação pt-BR, detecção de rascunho. |
| `src/views/AdminAcessos.tsx` + `.css` | Modos criar/editar, passo de copiar senha, lista com selo Inativa, busca por rótulo. |
| `src/views/TrocarSenha.tsx` | Tela bloqueante enquanto `trocarSenha === true`. |
| `src/App.tsx` | `ExigirSenhaAtualizada` antes do `Layout`. |
| `src/config/platformAcesso.ts` | Campo `trocarSenha?` e mapa `ROTULO_PAPEL`. |

### Critérios de aceite (spec)

- Membro sem módulo / gestão sem contrato não envia.
- Senha &lt; 8 caracteres bloqueada; criação com senha vazia gera provisória no servidor.
- E-mail duplicado não altera conta existente.
- `criadoPor` não muda na edição.
- Bootstrap e `super_admin` preservados conforme spec.

---

## 2. Performance — Solicitações e consumidores

### Problema tratado

A lista carregava documentos completos (`relatorioIA`, parecer, checklist, telemetria), re-renderizava todos os cards a cada heartbeat (~5 Hz no overlay simulado) e abria relatório automaticamente ao concluir análise — causando lentidão e sensação de travamento.

### Callable `listSolicitacoesLeve`

**Arquivo:** `functions/src/solicitacoesLista.ts`  
**Export:** `functions/src/index.ts`

| Ação | Uso |
|------|-----|
| `lista` | Paginação `createdAt` desc, `pageSize` (default 30, max 50), `cursorId`, option `includeMetricasFields`. |
| `jobsAtivos` | Até 5 docs com `activeAnaliseJobId != null` — fallback do provider. |
| `versoesMeta` | Subcoleção `analiseVersoes` com `select` leve (`versao`, `createdAt`, `jobId`). |

**Projeção:** Admin SDK `.select(...)` — campos grandes de relatório **não** entram na lista.

### Autorização (`assertPodeLerListaSolicitacoes`)

Espelha leitura de `solicitacoes` nas rules:

- Bootstrap e-mails configurados.
- Sem doc `platformMembros` (legado) — permitido.
- `admin` / `super_admin` ativos.
- `membro` com módulo `solicitacoes`, `dashboard` ou `metricas_ia`.

Aplicado a todas as ações de `listSolicitacoesLeve` (inclui `jobsAtivos` e `versoesMeta`).

### Cliente

| Arquivo | Entrega |
|---------|---------|
| `src/services/solicitacao/solicitacaoLista.ts` | Tipo `SolicitacaoListaItem`, `podeMostrarRelatorio`, `patchListaItemJob`, igualdade para evitar re-render. |
| `src/services/solicitacao/solicitacaoService.ts` | `getSolicitacoesLista`, `getSolicitacoesListaTodas`, `findActiveAnaliseJobsLeve`; `getAllSolicitacoes` marcada `@deprecated`. |
| `src/services/solicitacao/solicitacaoLista.test.ts` | Testes de `podeMostrarRelatorio` e patch de job. |
| `src/utils/throttleLatest.ts` + teste | Throttle 1 s com `flush` imediato em estado terminal. |

### UI — `Solicitacoes.tsx`

- Paginação “Carregar mais” (`hasMore` / `cursorId`).
- `registerOnJobUpdate` com throttle 1 s; flush em `completed` | `failed` | `blocked` | `stale` | `cancelled`.
- **Conclusão de job:** patch local do card (`analisadoPorIA`, progresso 100, `temRelatorio`) — **sem** `getSolicitacaoById` na lista.
- **Ver relatório:** `getSolicitacaoById` sob demanda; `loadingRelatorioId` por card (não bloqueia os demais).
- Skeleton de lista: `SolicitacaoLoadingSkeleton` variant `lista`.

### `AnaliseJobProvider`

- Removido `getAllSolicitacoes` no mount.
- Sincronização via `analiseFila` + probe único `findActiveAnaliseJobsLeve()`.
- Overlay simulado: intervalo **500 ms** (`AnaliseProgressOverlay`).

### `RelatorioViewer` + versões

- `listAnaliseVersoesMeta` no mount; documento completo só ao escolher versão histórica.
- `analiseVersaoService.ts` usa callable `versoesMeta`.

### Migração de telas

| Tela | Mudança |
|------|---------|
| `Dashboard.tsx` | `getSolicitacoesListaTodas({ pageSize: 50 })`. |
| `MetricasIA.tsx` | Lista leve com `includeMetricasFields: true`. |

### Deploy functions (sessão)

- `listSolicitacoesLeve` — criada/atualizada.
- `adminPlatformMembro` — redeploy com create/update/validação.
- Hosting publicado em `https://rerond-c747b.web.app`.

### Pendência operacional (spec §6 — fila/stale)

Checklist de smoke **não** fechado neste commit: confirmar deploy completo de `gerenciarFilaAnalise`, `processAnaliseJob`, `watchdogAnaliseJobs`, `continueAnaliseJob` e testar job congelado vs heartbeat stale. Item de produto da lista/relatório está entregue; item 5 da spec é validação operacional.

### Residual conhecido

- Ao anexar `fila.running`, o provider ainda chama `getSolicitacaoById` **uma vez** para metadados do overlay (não é o padrão “lista inteira”).
- Índice composto para `activeAnaliseJobId != null` — incluir em `firestore.indexes.json` se o console solicitar.

---

## 3. Skeletons de carregamento (`ModuloLoadingSkeleton`)

**Componente:** `src/components/loading/ModuloLoadingSkeleton.tsx` + `.css`

| Variante | Módulos |
|----------|---------|
| `dashboard` | Dashboard |
| `tabela` | Clientes |
| `grid` | Processos |
| `detalhe` | Processo detalhe |
| `admin` | Admin acessos |
| `hub-tabs` | Configurações modulares (`carregandoInicial`) |
| `ensinar-ia` | Ensinar a IA (`carregandoInicial`) |
| `sessao` | ProtectedRoute, HomeRedirect, RequirePlatformModulo, TrocarSenha (gate) |

**Extra:** estilos de shimmer para `GestaoLoadingSkeleton` (antes sem CSS dedicado no repo).

**Já existiam:** Solicitações, Métricas, Nova/Editar solicitação, Gestão (variants), relatório/modal.

---

## 4. UI — Card de solicitação na grade

**Arquivos:** `src/views/Solicitacoes.tsx`, `src/views/Solicitacoes.css`

| Melhoria | Descrição |
|----------|-----------|
| Faixa lateral | Cor do status (`--card-accent`). |
| Hierarquia | Título, concessionária, chips de meta (tipo, local, data, revisão). |
| Resumo | Bloco com clamp 2 linhas. |
| Painel IA | “Analisado por IA” + tipo de análise no mesmo bloco. |
| Progresso | Barra no card quando há job ativo / tracking. |
| Ações | Linha Editar \| Relatório → Reanalisar largura total → Aprovar \| Rejeitar. |
| Card ativo | Classe `is-tracking` durante análise do card. |

---

## 5. Testes e build

| Comando | Escopo |
|---------|--------|
| `npm run build --prefix functions` | Compila TS das functions. |
| `npx tsc --noEmit` | Typecheck do app. |
| `functions/src/platformMembros.validacao.test.ts` | Validação de acessos. |
| `src/views/adminAcessosForm.test.ts` | Formulário admin. |
| `src/services/solicitacao/solicitacaoLista.test.ts` | Lista leve / job patch. |
| `src/utils/throttleLatest.test.ts` | Throttle helper. |

---

## 6. Mapa de arquivos (novos e alterados relevantes)

### Novos

```
docs/superpowers/specs/2026-12-07-admin-acessos-criar-editar-design.md
docs/superpowers/specs/2026-12-07-solicitacoes-performance-design.md
docs/RELATORIO-IMPLEMENTACAO-2026-12-07.md
functions/src/platformMembrosValidacao.ts
functions/src/platformMembros.validacao.test.ts
functions/src/solicitacoesLista.ts
src/components/loading/ModuloLoadingSkeleton.tsx
src/components/loading/ModuloLoadingSkeleton.css
src/services/solicitacao/solicitacaoLista.ts
src/services/solicitacao/solicitacaoLista.test.ts
src/utils/throttleLatest.ts
src/utils/throttleLatest.test.ts
src/views/TrocarSenha.tsx
src/views/TrocarSenha.css
src/views/adminAcessosForm.ts
src/views/adminAcessosForm.test.ts
```

### Alterados (principais)

```
functions/src/platformMembros.ts
functions/src/index.ts
src/views/AdminAcessos.tsx
src/views/Solicitacoes.tsx
src/context/AnaliseJobProvider.tsx
src/services/solicitacao/solicitacaoService.ts
src/components/RelatorioViewer.tsx
src/views/Dashboard.tsx
src/views/MetricasIA.tsx
(+ demais telas com skeleton e lib compilada em functions/lib/)
```

---

## 7. Fora do commit (sempre)

- `functions/.env.rerond-c747b` — segredos locais.
- `erros-importacao-contratos.xlsx` — artefato local.

---

## 8. Checklist pós-deploy (smoke sugerido)

### Acessos

1. Criar conta inativa → não autentica.
2. Criar com senha gerada → passo “Conta criada” + copiar; primeiro login → `/trocar-senha`.
3. Editar membro: rebaixar/promover admin sem perder listas gravadas.
4. E-mail duplicado no create → mensagem da spec.

### Solicitações

1. Abrir `/solicitacoes` → rede sem payload de relatório na lista.
2. Carregar mais → segunda página.
3. Iniciar análise → progresso no card ≤ ~1 atualização/s (throttle); overlay continua fluido.
4. Concluir análise → banner na lista, **sem** abrir modal; “Ver relatório” carrega sob demanda.
5. Dashboard e Métricas IA abrem sem travar.

### UI

1. Cards com faixa de status, chips e botões alinhados (Rejeitar não fica sozinho na linha).
2. Módulos sem dados: skeleton em vez de “Carregando…”.

---

## 9. Histórico da conversa / decisões do dia

| Ordem | Entrega |
|-------|---------|
| 1 | Auditoria e spec de acessos; implementação create/update/trocar senha. |
| 2 | Auditoria de lentidão em Solicitações; spec de performance; implementação lista leve + provider. |
| 3 | Deploy hosting + `listSolicitacoesLeve`. |
| 4 | Revisão: gaps de auth na callable, redeploy `adminPlatformMembro`, complete sem fetch full. |
| 5 | Skeletons nos módulos restantes + CSS gestão. |
| 6 | Redesign do card de solicitação. |
| 7 | Este relatório, commit, push e deploy consolidado. |

---

*Documento gerado para registro interno e handoff. Atualizar a seção 7 com o hash do commit após o push desta entrega.*