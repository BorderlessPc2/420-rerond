# Performance, cache de documentos, perfis, histórico e busca

**Data:** 13/12/2026  
**Alvo:** visualização de documentos, classificação SUROD, `firestore.rules` × perfis, histórico de ações, conta inativada, pipeline de análise, skeletons, abertura de módulos, índices, busca nas listas  
**Continua:** `docs/superpowers/specs/2026-12-07-solicitacoes-performance-design.md` (lista leve de solicitações — não refazer)  
**Evidência:** código em 13/12/2026. Não houve medição de produção nesta auditoria.

## Objetivo

Cada frente abaixo descreve o que o código faz hoje, a causa, a decisão fechada e o critério de aceite. A entrega é comportamento observável: documento abre do cache, arquivo ambíguo pede escolha, regra e perfil concordam, ação fica no histórico, conta inativada vê a mensagem certa, análise não fica muda, skeleton copia a tela real, módulo pinta na hora do clique, índice está versionado, e a lista tem busca no topo.

## Fora desta spec

- Reescrever prompts, modelo ou checklists da IA.
- Virtualizar grades com windowing.
- Busca full-text externa (Algolia, Typesense). A busca desta spec filtra no cliente o recorte já carregado, com paginação explícita onde a lista já é paginada.
- Apagar o host antigo ou mudar domínio (spec de 10/12).
- Migrar usuários legado sem documento `platformMembros`. O legado continua com acesso amplo até existir perfil. Erro de leitura do perfil **não** pode mais ser tratado como legado.

## Decisões fechadas

1. Cache de visualização é do cliente: blob em memória, chave `storagePath + size`, teto de 8 documentos ou 80 MB. O índice `documentIndex` continua sendo cache de texto para a análise, não viewer.
2. Arquivo com mais de um código SUROD não entra como `desconhecido`. A UI mostra as opções e só anexa depois da escolha.
3. `firestore.rules` e `src/config/platformAcesso.ts` passam a usar a mesma matriz. Leitura de subcoleção de solicitação exige o módulo `solicitacoes`. Leitura de `concessionarias` e `tiposAnalise` exige `configuracoes` **ou** `nova_solicitacao` **ou** `solicitacoes`.
4. Histórico de usuário é a coleção `platformAuditoria`, só gravável pelo Admin SDK. A callable de perfil devolve os eventos ordenados por `criadoEm` desc. Movimentação de gestão entra no mesmo feed.
5. Conta com `ativo === false` (Auth `disabled`) vê o texto **“Esta conta foi inativada. Procure um administrador da Baseinfra.”** No login e na sessão já aberta. Não usa a tela genérica “Acesso negado”.
6. O job de análise usa chunks `ready` do `documentIndex` e só baixa o PDF quando o índice falta ou o tamanho mudou. Downloads que ainda forem necessários correm com concorrência 3 e atualizam `heartbeatAt` a cada arquivo.
7. O watchdog deixa de varrer a coleção `solicitacoes` inteira. Ele só olha jobs ativos e documentos com `activeAnaliseJobId != null`.
8. Skeleton repete a geometria da tela atual (card de solicitação, linha de gestão, abas de configuração). Não inventa bloco genérico.
9. Cada rota de módulo entra com `React.lazy`. O clique mostra o skeleton daquela tela antes do chunk e dos dados.
10. Índices compostos novos entram em `firestore.indexes.json` no mesmo commit da query que os exige.
11. Busca é campo `type="search"` no topo da lista, filtro imediato no recorte em memória, termo na URL quando a tela já usa query string.

---

## 1. Cache na visualização de documentos

### O que o código faz

- O job principal baixa cada PDF em série (`downloadStorageFile` em `functions/src/services/analiseJobProcessor.ts`, por volta da linha 668) mesmo quando `solicitacoes/{id}/documentIndex` já está `ready`.
- `loadDocumentChunksFromIndex` só é usado em `functions/src/services/fichaAnalise.ts`. O preprocess (`solicitacaoDocumentPreprocess.ts`) grava no máximo 5 chunks e 50 000 caracteres por PDF.
- Na edição da solicitação (`src/views/EditarSolicitacao.tsx`) o arquivo aparece com Substituir e Remover. Não há ação de abrir, nem cache de blob.
- Anexos de gestão guardam a URL do Storage no documento e cada abertura volta à rede.

### Causa

O índice foi feito para a ficha, não para o pipeline nem para a tela. A UI não guarda o arquivo já baixado.

### Decisão

- Viewer único `DocumentoViewer` para PDF e imagem (solicitação e anexo de movimentação). Primeira abertura baixa; as seguintes, na mesma sessão, leem o cache em memória.
- Chave: caminho no Storage + `size` quando existir. Estourou o teto, descarta o blob mais antigo.
- No job: se o doc do índice está `ready` e `sizeBytes` confere, não baixar de novo para extração de texto. Baixar só o que a chamada ao modelo ainda precisar em binário, em paralelo (3), com heartbeat por arquivo.
- Falha de um arquivo não zera o job: registra o nome em `pdfsOmitidos` e segue, como o `catch` atual já faz, e o card mostra quantos arquivos entraram.

### Aceite

- Abrir o mesmo PDF duas vezes na sessão não dispara o segundo download (verificar na rede do navegador).
- Reanalisar uma solicitação cujo índice está `ready` não baixa esses PDFs de novo para montar texto. Log do job inclui `cacheHits`.
- Trocar o arquivo (size diferente) invalida a entrada e reindexa.

### Arquivos

- Criar: `src/components/DocumentoViewer.tsx`, `src/services/documentoCache.ts`
- Alterar: `src/views/EditarSolicitacao.tsx`, `src/components/RelatorioViewer.tsx`, painel de anexos em `src/services/gestaoContratos.ts` (quem renderiza o link do anexo)
- Alterar: `functions/src/services/analiseJobProcessor.ts`, `functions/src/services/documentIndexService.ts`

---

## 2. Revisão de ambiguidade

### O que o código faz

`classificarArquivo` (`src/utils/classificarArquivoSurod.ts`) devolve `ambiguo` com `opcoes` quando o nome casa mais de um código. `NovaSolicitacao.handleFileSelect` (por volta da linha 383) trata `ambiguo` igual a arquivo sem tipo: grava `desconhecido` e não mostra as opções.

Atalhos largos no mesmo arquivo:

- `AUXILIARES` casa `perfil`, então um memorial de perfil pode disputar com outro código.
- `PLANTA` casa qualquer “planta”; `PLANTA_SITUACAO` já remove `PLANTA` quando os dois disparam. Os outros pares não têm esse desempate.
- `presencaDoVolume` ignora `ambiguo` e `desconhecido`: o documento não conta como apresentado.

### Decisão

- Status `ambiguo`: a linha do arquivo mostra as `opcoes` (código + nome). Sem escolha, o arquivo não entra na lista de envio.
- Status `desconhecido`: select do catálogo do volume, como hoje, com o rótulo “Escolha o documento”.
- Status `outro_volume`: manter o bloqueio com o nome do volume certo.
- Apertar `AUXILIARES` para `gabarito` e `visibilidade`. `perfil` deixa de ser atalho sozinho.
- Teste novo para nome que hoje cai em dois códigos (ex.: arquivo com “planta” e “memorial”) exigindo `ambiguo` e a lista de opções.

### Aceite

- Soltar um arquivo ambíguo não muda o tipo para desconhecido em silêncio.
- Confirmar uma opção grava esse código e esse volume.
- `presencaDoVolume` só marca apresentado depois da escolha única.

### Arquivos

- `src/utils/classificarArquivoSurod.ts`, `src/utils/classificarArquivoSurod.test.ts`
- `src/views/NovaSolicitacao.tsx`, `src/views/EditarSolicitacao.tsx`

---

## 3. Rules dos perfis

### Matriz que deve valer

| Papel | Módulos | Escrita | Gestão de contratos |
| --- | --- | --- | --- |
| sem documento `platformMembros` | todos (legado) | sim | todos |
| `super_admin`, `admin` ativos | todos | sim | todos |
| `membro` ativo | só `modulos` | sim | só `gestaoContratoIds` |
| `leitura` ativo | só `modulos` | não | só `gestaoContratoIds` |
| `ativo === false` | nenhum | não | nenhum |

### O que diverge hoje

| Ponto | Cliente | Rules |
| --- | --- | --- |
| Perfil inativo | `acessoTotalGestaoContratos` devolve true se `!membro?.ativo` (`platformAcesso.ts` ~67). `rotaInicialMembro` manda essa conta para `/dashboard`. `gestaoContratoVisivel` bloqueia antes, então o helper mente conforme quem chama. | `platformAtivo()` exige `ativo == true`. Inativo não lê módulo. |
| Erro no snapshot do perfil | `PlatformMemberProvider` no `onSnapshot` error marca `legadoSemPerfil` (`PlatformMemberProvider.tsx` ~52). A sidebar libera tudo. | A rule continua negando. A UI mostra módulo e a query falha. |
| `solicitacoes/.../analiseJobs`, `analiseVersoes`, `relatoriosPdf` | a tela só abre com módulo | `allow read: if request.auth != null` (`firestore.rules` ~280–439). Qualquer login lê job, versão e PDF. |
| `concessionarias` e `tiposAnalise` | Nova Solicitação chama `listConcessionariasPerfil` e a lista de tipos | rule exige `platformModulo('configuracoes')`. Membro só com `nova_solicitacao` ou `solicitacoes` toma permission-denied. |
| `analiseFila/{uid}` | overlay do próprio usuário | read só do próprio uid. Correto. Write false. Correto. |
| `platformAuditoria` | só via callable | read/write false. Correto. Manter. |

### Decisão

- `acessoTotalGestaoContratos`: inativo devolve false. `null` sem legado devolve false. Legado (`legadoSemPerfil`) continua true, e só esse flag — nunca o erro de snapshot.
- Erro de snapshot: `membro = null`, `legadoSemPerfil = false`, `erroPerfil = true`. Layout mostra aviso “Não foi possível carregar seu acesso” e não libera módulo.
- Rules de `analiseJobs`, `analiseVersoes`, `relatoriosPdf`: `platformModulo('solicitacoes')` na leitura; escrita de PDF continua com `platformPodeEscrever()`.
- Leitura de `concessionarias` e `tiposAnalise`: `configuracoes` ou `nova_solicitacao` ou `solicitacoes`. Escrita desses docs continua só `configuracoes` + pode escrever.
- Teste de `platformAcesso.test.ts` cobre inativo, leitura e membro sem gestão total. Teste de rules (emulador ou teste existente do repo, se houver) cobre as três leituras novas.

### Aceite

- Membro inativo não cai em `/dashboard` como “área principal”.
- Falha ao ler `platformMembros` não mostra Solicitações nem Gestão.
- Usuário só com Nova Solicitação carrega organizações e tipos.
- Usuário sem módulo Solicitações não lê `analiseJobs` nem `relatoriosPdf` (a rule nega).

### Arquivos

- `firestore.rules`
- `src/config/platformAcesso.ts`, `src/config/platformAcesso.test.ts`
- `src/auth/PlatformMemberProvider.tsx`
- `src/components/Layout.tsx`
- `functions/src/platformMembros.ts` (`assertPodeLerListaSolicitacoes` já trata inativo; repetir a mesma checagem nas callables de análise)

---

## 4. Histórico do usuário e das ações

### O que o código faz

`historicoUsuario` em `functions/src/platformMembros.ts` (~177) junta:

- até 80 docs de `platformAuditoria` com `alvoUid` ou `actorUid`, **sem** `orderBy`;
- até 40 `gestaoMovimentos` por e-mail e por uid. Falha da query é engolida (`.catch(() => null)`).

`registrarAuditoria` só roda em criar, atualizar e excluir acesso. Não há evento de login, solicitação, análise, upload nem edição de configuração.

O modal `AdminMembroPerfilModal` mostra “Histórico de alterações”. A ordem na tela é a ordem do mapa, não a cronológica.

### Decisão

Gravar, via Admin SDK, um doc em `platformAuditoria` para:

| tipo | quando |
| --- | --- |
| `acesso_criado`, `acesso_atualizado`, `acesso_excluido` | já existem; o resumo de inativação passa a dizer “Conta inativada” quando `antes.ativo && !depois.ativo` |
| `login` | primeiro carregamento de sessão com perfil ativo (callable `registrarSessao`, no máximo 1 por hora por uid) |
| `solicitacao_criada`, `solicitacao_editada`, `solicitacao_status` | create/update em `solicitacaoService` via callable leve, não write direto do cliente na auditoria |
| `analise_iniciada`, `analise_concluida`, `analise_falhou` | `finalizeAnalysisJob` e o enqueue |
| `gestao_movimentacao` | já entra na leitura; a gravação do movimento continua na coleção de gestão e o feed só lê |

Campos fixos: `tipo`, `resumo`, `alvoUid`, `alvoEmail`, `actorUid`, `actorEmail`, `criadoEm`, `detalhes` sem senha, token ou conteúdo de PDF.

Leitura: `orderBy('criadoEm','desc').limit(80)` nas duas queries (alvo e autor), merge, ordenar de novo no servidor, devolver ISO. O modal lista do mais novo para o mais antigo com data `pt-BR` (`formatarDataHoraAuditoria` já existe).

Query de movimento que falhar por índice ausente sobe erro visível no modal (“Histórico de gestão indisponível”), não some.

### Aceite

- Inativar, criar solicitação, concluir análise e registrar movimentação aparecem no perfil do autor e, quando houver alvo, no perfil do alvo.
- A primeira linha é a ação mais recente.
- Senha provisória não aparece em `detalhes`.

### Arquivos

- `functions/src/platformMembros.ts`
- `functions/src/services/analysisJobFinalizers.ts`
- `functions/src/index.ts` (callable `registrarSessao` e, se a solicitação ainda grava direto do cliente, um hook na function existente em vez de novo write do browser)
- `src/components/admin/AdminMembroPerfilModal.tsx`
- `src/utils/platformAuditoriaUi.ts`
- `firestore.indexes.json` (seção 9)

---

## 5. Mensagem de conta inativada

### O que o código faz

Atualizar acesso com `ativo: false` faz `auth.updateUser({ disabled: true })` e `revokeRefreshTokens` (`platformMembros.ts` ~536–549).

O login (`src/services/auth/authService.ts`) devolve o erro cru do Firebase. Não existe mapa para `auth/user-disabled`. A tela mostra a mensagem técnica.

Quem já está dentro cai em `AcessoNegado`: “Você não tem permissão para abrir esta parte do sistema.” O link “Ir para sua área principal” usa `rotaInicialMembro`, que hoje aponta inativo para `/dashboard`.

### Decisão

Texto único, constante `MSG_CONTA_INATIVADA`:

> Esta conta foi inativada. Procure um administrador da Baseinfra.

- Login com `auth/user-disabled` mostra só esse texto.
- `PlatformMemberProvider`, ao ver `ativo === false`, faz `signOut` e navega para `/login` com `state.motivo = 'inativa'`. O login lê esse state e mostra o mesmo texto, sem exigir nova senha errada.
- `AcessoNegado` fica só para módulo fora do perfil de uma conta **ativa**.

### Aceite

- Senha certa de conta inativa não entra no sistema e mostra a frase acima.
- Admin inativa alguém com a sessão aberta: em até um ciclo do snapshot a sessão cai no login com a mesma frase.
- Conta ativa sem o módulo continua em “Acesso negado”, sem a frase de inativação.

### Arquivos

- `src/services/auth/authService.ts`, `src/views/Login.tsx`
- `src/auth/PlatformMemberProvider.tsx`
- `src/views/AcessoNegado.tsx`
- `src/config/platformAcesso.ts` (`rotaInicialMembro`)

---

## 6. Solicitações de análise com a IA

### O que o código faz

- `processAnaliseJob` tem 540 s e 1 GiB (`functions/src/index.ts` ~586).
- Depois do estágio `extracting` / 28% (`analiseJobProcessor.ts` ~659) o loop baixa PDF um a um, sem heartbeat por arquivo. O cliente fica com a barra parada. O watchdog só marca stale depois de 20 min em `extracting` e 45 min em `analyzing` (`src/utils/analiseJobStale.ts`).
- `watchdogAnaliseJobs` (a cada 1 min) pagina **todos** os docs de `solicitacoes` para achar job órfão (`index.ts` ~676). Isso atrasa o próprio watchdog e pode estourar o tempo da function.
- Continuação existe (`continueAnaliseJob`), mas um job que morre no meio do download sem heartbeat parece “travado” até o prazo longo.
- A spec de 07/12 já tirou o relatório pesado da lista. Esta seção não mexe nisso.

### Causa mais provável do “trava e não vai”

A barra para em “extraindo” enquanto o Storage baixa PDFs grandes em série, e o índice de texto pronto não é usado. Não é, por si, a lista de cards.

### Decisão

- Estágio visível por arquivo: `Baixando 2 de 6 — nome.pdf`, progresso entre 28 e 45, `heartbeatAt` a cada arquivo.
- Índice `ready` com o mesmo `sizeBytes`: pular download de extração e somar `cacheHits` na telemetria do job.
- Downloads restantes: `Promise` pool de 3. Erro de um arquivo entra em omitidos e o job segue se sobrar pelo menos um PDF do volume.
- Watchdog: `collectionGroup('analiseJobs').where('state','in',ativos)` (já existe) e, para órfãos, `solicitacoes.where('activeAnaliseJobId','!=',null)` com `limit`. Sem `orderBy(__name__)` na coleção inteira.
- Se o job for para `failed` ou `stale`, o card usa `humanizeAnaliseErrorMessage` na hora. O overlay não fica em porcentagem fixa sem texto de estágio por mais de 15 s: mostra o último estágio conhecido ou “Sem atualização do servidor”.

### Aceite

- Solicitação com PDFs já indexados começa a analisar sem repetir o download de extração.
- Durante extração o overlay troca o nome do arquivo; não fica 2 minutos em 28% mudo.
- Job que falha no meio aparece como falha no card com a mensagem humana, sem precisar recarregar a página.
- O log do watchdog não lista leitura da coleção `solicitacoes` completa.

### Arquivos

- `functions/src/services/analiseJobProcessor.ts`
- `functions/src/services/documentIndexService.ts`
- `functions/src/index.ts` (`watchdogAnaliseJobs`)
- `src/components/AnaliseProgressOverlay.tsx`
- `src/context/AnaliseJobProvider.tsx`
- `firestore.indexes.json`

---

## 7. Skeletons no formato da UI atual

### O que o código faz

Há três famílias: `SolicitacaoLoadingSkeleton` (card já parecido com a lista), `ModuloLoadingSkeleton` (dashboard, tabela, admin, hub) e `GestaoLoadingSkeleton` (faixas genéricas `gestao-skeleton-card` / `list` / `map`).

Gestão, planejamento e cronograma usam a faixa genérica. Configurações e Ensinar a IA usam `hub-tabs`, que não repete as abas reais (`tipos`, `checklist`, `organizacoes`, `relatorio`, `normas` e as abas de Ensinar a IA).

### Decisão

O skeleton é a casca da tela, com os mesmos wrappers CSS já usados no conteúdo (`solicitacoes-container`, `gestao-list`, `config-modular-tabs`, `ensinar-ia-tabs`). Só o miolo pulsa.

| Variante | Casca |
| --- | --- |
| `lista` de solicitações | header + 4 cards (já existe; alinhar raio, gap e ações ao card atual de `Solicitacoes.tsx`) |
| gestão contratos | header + busca + 3 cards da grade atual |
| gestão lista (protocolos, pontos) | header + campo de busca + 5 linhas `gestao-list-row` |
| planejamento | 3 blocos de protocolo, cada um com duas linhas de data |
| cronograma | seletor de semana + 4 linhas de marco |
| mapa | filtros em linha + retângulo do mapa |
| admin | título + busca + 6 linhas com o badge de status |
| hub configurações / ensinar | a fileira de abas real (rótulos visíveis, não retângulos mudos) + 4 linhas |
| sessão / permissão | uma linha no miolo, sidebar já desenhada pelo `Layout` |

Sem skeleton novo de “página em branco” fora desses wrappers.

### Aceite

- Abrir Gestão de contratos, Protocolos, Planejamento, Cronograma, Acessos e Configurações: o skeleton ocupa o mesmo sítio do conteúdo (busca onde a busca fica, lista onde a lista fica).
- Trocar de aba em Configurações não troca o skeleton para outro módulo.

### Arquivos

- `src/components/gestao/GestaoLoadingSkeleton.tsx` e o CSS de gestão
- `src/components/loading/ModuloLoadingSkeleton.tsx`, `ModuloLoadingSkeleton.css`
- `src/components/solicitacao/SolicitacaoLoadingSkeleton.tsx`, `SolicitacaoLoadingSkeleton.css`

---

## 8. Demora para o módulo aparecer ao clique

### O que o código faz

`src/App.tsx` importa todas as views no bundle inicial. Não há `React.lazy`. O clique não espera chunk, espera dado:

- `GestaoContratoDetalhe` põe `loading` true, chama `refresh()` (contrato + protocolos + pontos) **e** abre três `onSnapshot` das mesmas coleções (`GestaoContratoDetalhe.tsx` ~71–85). A primeira pintura útil espera o mais lento dos dois caminhos. Todo filho (protocolos, pontos, planejamento, cronograma, mapa) recebe `loading` e troca a tela inteira pelo skeleton.
- Sidebar: enquanto `membro` é null, `temModulo` devolve true (`platformAcesso.ts` ~77). Os itens aparecem todos e depois somem. O contrário do “demora para aparecer”, e ainda pisca módulo proibido.

### Decisão

- `React.lazy` por rota em `App.tsx`, com `Suspense` e o skeleton da seção 7. O clique pinta o skeleton no mesmo frame.
- No detalhe do contrato, uma fonte só: os três snapshots. `refresh()` manual fica para depois de salvar. `loading` inicial termina no primeiro snapshot de cada coleção, não num `getDocs` paralelo.
- Filho de gestão não substitui a página por skeleton se o pai já tem `contrato`. Mostra a casca da aba e preenche a lista.
- Sidebar só lista módulo depois do perfil carregado. Durante o load, a nav reserva a altura com 6 linhas mudas (skeleton de nav), sem link clicável a mais.

### Aceite

- Clicar em Solicitações, Gestão, Configurações ou Acessos mostra skeleton imediato, sem tela branca.
- Abrir um contrato não dispara `getDocs` e `onSnapshot` juntos para protocolos e pontos.
- Membro restrito não vê, nem por um instante, o link de um módulo que não tem.

### Arquivos

- `src/App.tsx`
- `src/views/GestaoContratoDetalhe.tsx`
- `src/components/Layout.tsx`
- `src/config/platformAcesso.ts`

---

## 9. Índices

`firestore.indexes.json` hoje só tem `gestaoPontos`: `contratoId` + `protocoloId`. O restante depende de índice automático de campo único ou de índice criado no console e não versionado.

Incluir no arquivo, no mesmo commit da query:

| Coleção | Campos | Quem consulta |
| --- | --- | --- |
| `analiseJobs` (collection group) | `state` ASC, `__name__` ASC | `watchdogAnaliseJobs` |
| `solicitacoes` | `activeAnaliseJobId` ASC, `createdAt` DESC | órfãos do watchdog e fallback do provider, se a query ganhar `orderBy` |
| `platformAuditoria` | `alvoUid` ASC, `criadoEm` DESC | histórico |
| `platformAuditoria` | `actorUid` ASC, `criadoEm` DESC | histórico |
| `gestaoMovimentos` | `autor` ASC, `em` DESC | histórico |
| `gestaoMovimentos` | `contratoId` ASC, `em` DESC | lista de movimentos do contrato, se a tela passar a limitar no servidor |

Não criar índice para filtro que continua em memória (busca por texto).

### Aceite

- `firebase deploy --only firestore:indexes` aplica o arquivo sem índice “missing” no primeiro uso das queries da seção 4 e 6.
- Nenhuma query nova com `where` + `orderBy` em campos diferentes fica fora do JSON.

---

## 10. Busca onde hoje se rola a lista

Filtro no cliente, sem novo índice, sobre os itens já no estado. Campo no topo, à esquerda dos botões da seção. Limpar o campo restaura a lista. Lista vazia: “Nenhum resultado para «termo».”

| Tela | Hoje | Busca em |
| --- | --- | --- |
| `Solicitacoes.tsx` | sem campo; paginação de 30 | título, localização, concessionária, status, tipo. Vale para os cards carregados. “Carregar mais” preserva o termo. |
| `GestaoProtocolos.tsx` | o campo existe e grava `q`, mas `protocolosLista` só ordena (`useMemo` ~45) e **não filtra** | título, concessionária, rodovia, número. Corrigir o filtro. |
| `GestaoPlanejamento.tsx` | lista longa de protocolo e ponto, sem busca | título do protocolo e código do ponto |
| `GestaoCronograma.tsx` | semana na URL, sem texto | título do protocolo e tipo do marco na semana visível |
| `ConfiguracoesModulares.tsx` | abas sem busca | tipos (nome), organizações (nome), normas (nome do arquivo) na aba aberta |
| `MetricasIA.tsx` | sem busca | título da solicitação na tabela/lista da tela |
| `EnsinarIA.tsx` | busca só na aba Casos | a aba Feedback (texto e tipo) |
| Detalhe do protocolo | movimentos em sequência | tipo, observação e autor da movimentação |
| `EditarSolicitacao.tsx` | arquivos um abaixo do outro | nome do arquivo |

Telas que já filtram de verdade e ficam como estão: contratos, pontos, mapa, dashboard da gestão, clientes, processos, acessos, casos de ouro.

### Aceite

- Em Protocolos, digitar parte do título esconde o resto na hora (o bug do `q` ignorado acaba).
- Em Solicitações, Planejamento, Cronograma, Configurações, Métricas, Feedback, movimentos e arquivos, o campo fica visível sem rolar a lista, e um item fora da primeira dobra aparece ao buscar.

### Arquivos

- `src/views/Solicitacoes.tsx`
- `src/views/GestaoProtocolos.tsx`
- `src/views/GestaoPlanejamento.tsx`
- `src/views/GestaoCronograma.tsx`
- `src/views/ConfiguracoesModulares.tsx`
- `src/views/MetricasIA.tsx`
- `src/views/EnsinarIA.tsx`
- `src/views/GestaoProtocolos.tsx` (detalhe / movimentos)
- `src/views/EditarSolicitacao.tsx`

---

## Ordem de implementação

São frentes independentes. Um plano de código por vez, nesta ordem, porque as primeiras mudam o que o usuário vê ao entrar e ao analisar:

1. Conta inativada + correção dos helpers de perfil + rules (seções 3 e 5).
2. Busca, incluindo o filtro morto de protocolos (seção 10).
3. Abertura de módulo + skeletons (seções 7 e 8).
4. Análise: índice, heartbeat, watchdog (seção 6) e índices da seção 9 que essa query exigir.
5. Viewer com cache (seção 1).
6. Histórico (seção 4) + índices de auditoria.
7. Ambiguidade SUROD (seção 2).

Cada frente termina com a tela ou a function exercitada (teste de unidade onde a função é pura; fluxo de login, lista e análise no navegador onde a mudança é de UI).
