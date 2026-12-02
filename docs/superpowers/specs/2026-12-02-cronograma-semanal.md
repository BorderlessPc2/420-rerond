# Spec — Cronograma semanal (Camada B)

**Data:** 02/12/2026  
**Contexto:** `docs/contexto/CONTEXTO-FEEDBACK-CLIENTE-2026-11-30.md` (§6, §8 id **B**, faixa 1 da imagem 2 — especialmente 1.3 e 1.5)  
**Depende de:** spec `2026-12-01-correcoes-fluxo-pits.md` (grafo de etapas, `PRAZO_ETAPA_REF`, dias úteis A6) — **já implementada no código**  
**Ambiente:** https://rerond-c747b.web.app

## Decisões fechadas nesta rodada (02/12)

| Tema | Decisão |
|---|---|
| Unidade na grade | **Protocolo** (pontos só em contagem / link para ficha) |
| Fonte dos eventos | **Híbrido:** sugestões automáticas + usuário confirma ou ajusta marcos e datas |
| Interação v1 | **Fila de prioridade da semana (PAX/Raíssa)** + editar **previsto**; não é Gantt com arraste livre entre dias |
| Onde aparece | Nova aba **Cronograma** no detalhe do contrato, ao lado de **Planejamento** — sem visão agregada multi-contrato na v1 |
| O que não inventar | Colunas extras da planilha prometida; layout pixel a pixel da call após o corte da transcrição |

---

## Validação do que está no código hoje

| O que o cliente pediu (Camada B) | O que existe hoje |
|---|---|
| Cronograma semanal ligado ao planejamento | Só **Planejamento** em lista: `protocolo.previsao` / `realizadoEm` e o mesmo por ponto (`GestaoPlanejamento.tsx`) |
| “Esta semana” operacional | Visão geral lista até 5 protocolos por `classificarPrazo` — não é grade semanal |
| Etapas nomeadas no tempo | Grafo e rótulos em `gestaoFluxoGrafo.ts` / `gestaoUi.ts`; previsão sugerida na movimentação via `PRAZO_ETAPA_REF` |
| Ordem de prioridade (passo 8 do fluxo PITs) | Etapa `ordem_prioridade` no grafo; **não há fila persistida por semana** |
| Reorganização do cronograma (passo 9) | Etapa `reorganizacao_cronograma` no grafo; **não há tela de reorganizar a semana** |

Rotas: `GestaoContratoDetalhe.tsx` tem Visão geral, Protocolos, Pontos, Planejamento, Mapa — **sem** `/cronograma`.

---

## Escopo

### Dentro

- Módulo **Gestão de contratos** → aba **Cronograma** por contrato.
- Visão **semana civil** (segunda a domingo, rótulos **seg–sex** em destaque; sáb/dom visíveis mas sem obrigar alocação).
- Uma linha por **protocolo ativo** (status/etapa ≠ encerrado), com:
  - identificação (título, rodovia, concessionária);
  - etapa e situação atuais;
  - **previsto** editável (mesmo campo que Planejamento);
  - posição na **fila da semana** (reordenável);
  - **marcos** sugeridos e confirmáveis (híbrido);
  - indicação visual de atraso / “esta semana” (`classificarPrazo`);
  - atalho para o detalhe do protocolo.
- Navegação **semana anterior / próxima / esta semana**.
- Persistência da fila **por contrato e por semana** (chave = segunda-feira da semana, ISO `YYYY-MM-DD`).
- Sugestões automáticas usando: `previsao`, última movimentação, etapa atual, `PRAZO_ETAPA_REF`, dias úteis (`gestaoDiasUteis.ts`).
- Testes unitários para: montagem da semana, ordenação default, merge fila salva + protocolos novos, sugestão de marco.

### Fora (v1)

- Visão agregada fora do contrato (todos os contratos do usuário).
- Calendário mensal / diário genérico estilo Outlook.
- Edição de **ponto** na grade (continua em Planejamento e ficha do ponto).
- Arraste entre colunas de dia (Gantt completo).
- E-mail ou notificação push.
- Feriados estaduais (mesma regra da spec 01/12: só nacional no código).
- Replicar colunas desconhecidas da planilha do cliente (ver § Lacunas).
- Criar etapas novas só por causa do cronograma.

---

## Objetivo

A PAX enxerga, **por contrato e por semana**, o que deve ser elaborado, protocolado ou cobrado — com **prioridade explícita** (fila) e datas alinhadas ao planejamento, sem duplicar a verdade de `previsao` em outro lugar.

Quem opera (Bárbara / Raíssa) reorganiza a fila da semana e confirma ou ajusta marcos sugeridos; quem só consulta (Baseinfra) vê a mesma ordem e as datas previstas.

---

## 1. Navegação e rota

- Adicionar link **Cronograma** na barra de abas de `GestaoContratoDetalhe.tsx`, entre Planejamento e Mapa (ordem: … Planejamento → **Cronograma** → Mapa).
- Rota filha: `/gestao-contratos/:contratoId/cronograma` (mesmo padrão de `planejamento` em `App.tsx`).
- Opcional na v1: card rápido na visão geral — **não** obrigatório (decisão 02/12 = só aba no contrato).

---

## 2. Modelo de dados

### 2.1 Verdade única de datas

- **`protocolo.previsao`** e **`protocolo.realizadoEm`** continuam sendo a fonte oficial de previsto/realizado (iguais à aba Planejamento).
- Alterar previsto no Cronograma chama o mesmo serviço que Planejamento (`atualizarPlanejamento`). Não criar campo paralelo `previsaoCronograma`.

### 2.2 Fila semanal (nova)

Documento Firestore:

```
gestaoContratos/{contratoId}/cronogramaSemanas/{semanaInicio}
```

| Campo | Tipo | Descrição |
|---|---|---|
| `semanaInicio` | string | Segunda-feira `YYYY-MM-DD` (redundante no id) |
| `protocoloIds` | string[] | Ordem da fila PAX para aquela semana (só ids válidos do contrato) |
| `atualizadoEm` | timestamp | Auditoria leve |

Regras:

- Salvar ao reordenar (subir/descer ou drag handle — ver UI).
- Protocolos **ativos** que não estão no array aparecem **no fim**, na ordem default (§ 4.2), até alguém fixar a fila.
- Protocolos concluídos **não entram** na fila por default; toggle “Mostrar concluídos nesta semana” opcional se `realizadoEm` cair na semana (v1: pode ser só leitura na lista inferior, sem reordenar).

Permissões: mesmas de editar planejamento do contrato (usuário autenticado com acesso ao contrato).

### 2.3 Marcos do cronograma (híbrido)

Subcoleção por protocolo:

```
gestaoContratos/{contratoId}/protocolos/{protocoloId}/cronogramaMarcos/{marcoId}
```

| Campo | Tipo | Descrição |
|---|---|---|
| `tipo` | enum | Ver catálogo abaixo |
| `data` | string | `YYYY-MM-DD` |
| `titulo` | string? | Override de rótulo; default vem do `tipo` |
| `origem` | `sugerido` \| `confirmado` \| `manual` | Sugestão do sistema vs confirmado pelo usuário vs criado do zero |
| `etapaRef` | Etapa? | Etapa do grafo relacionada, se houver |
| `semanaInicio` | string? | Se o marco foi confirmado no contexto de uma semana específica |
| `criadoEm` / `atualizadoEm` | timestamp | |

**Catálogo de `tipo` (v1 — extensível quando a planilha chegar):**

| tipo | Rótulo default | Quando sugerir |
|---|---|---|
| `entrega_elaboracao` | Entregar elaboração | Etapa `elaboracao`, sem `realizadoEm` na semana |
| `protocolo_concessionaria` | Protocolar na concessionária | Etapa `protocolo_concessionaria` ou sugerido após análise técnica sem protocolo |
| `cobrar_concessionaria` | Cobrar devolutiva | Etapa `aguardando_concessionaria` ou `fase_1` com espera > 30 dias úteis (mesma regra A6) |
| `analise_devolutiva` | Prazo análise da devolutiva | Etapa `analise_devolutiva` |
| `prioridade_pax` | Definir prioridade | Etapa `ordem_prioridade` |
| `reorganizar` | Reorganizar cronograma | Etapa `reorganizacao_cronograma` |
| `outro` | (título obrigatório) | Manual |

Sugestão automática **não grava** Firestore até o usuário **Confirmar** (muda `origem` para `confirmado`) ou **Editar data** e salvar. Sugestões pendentes aparecem com estilo “sugerido” na linha do protocolo.

Cálculo da data sugerida (quando não há marco confirmado):

1. Se `protocolo.previsao` cai na semana visível → marco implícito `entrega` naquela data (sem documento; só destaque na coluna do dia).
2. Senão, se etapa tem `PRAZO_ETAPA_REF`: última movimentação `em` + teto em dias úteis → data sugerida para confirmação.
3. Senão, sem sugestão.

**Devolutiva** continua **não sendo etapa** (spec 01/12): o marco `cobrar_concessionaria` ou data de movimentação para `analise_devolutiva` pode alimentar a coluna do dia, não um degrau extra.

---

## 3. UI — Cronograma

### 3.1 Cabeçalho da semana

- Título: “Semana de {dd/mm} a {dd/mm/aaaa}” (segunda a domingo).
- Botões: ← Anterior | **Esta semana** | Próxima →
- Resumo: `N protocolos na fila` · `X com entrega nesta semana` · `Y em atraso` (derivado de `classificarPrazo`).

### 3.2 Faixa dos dias (não é Gantt)

- Cinco colunas **Seg–Sex** (dia útil) + faixa compacta **Fim de semana** (sáb/dom) se houver `previsao` nesses dias.
- Em cada coluna: **chips** com título curto do protocolo cuja `previsao` === aquele dia (somente leitura; mudar data = editar campo previsto na lista).
- Fila ordenada **não** obriga que `previsao` siga a ordem da fila (fila = prioridade de trabalho; data = compromisso).

### 3.3 Lista principal (fila PAX)

Colunas propostas (**MVP**; renomear quando a planilha do cliente existir):

| # | Coluna | Editável | Fonte |
|---|---|---|---|
| 1 | Ordem | Sim (reordenar) | `cronogramaSemanas/{semana}.protocoloIds` |
| 2 | Protocolo | Não | título + link |
| 3 | Rodovia / Concessionária | Não | cadastro |
| 4 | Etapa · Situação | Não | protocolo |
| 5 | Previsto | Sim (date) | `protocolo.previsao` |
| 6 | Marcos | Confirmar / editar / adicionar | subcoleção + sugestões |
| 7 | Alerta | Não | atraso, cobrar concessionária, sem previsão |
| 8 | Pontos | Não | contagem + tooltip com nomes |

Controles de ordem: botões ↑ ↓ ou drag handle na coluna Ordem (acessível via teclado: mover para cima/baixo).

### 3.4 Ações por linha

- **Salvar previsto** — mesma UX de feedback que Planejamento (`gestaoSaveFeedback`).
- **Confirmar marco sugerido** — cria/atualiza documento com `origem: confirmado`.
- **Adicionar marco** — modal mínimo: tipo, data, título opcional.
- **Abrir protocolo** — link para `/gestao-contratos/:contratoId/protocolos/:protocoloId`.

### 3.5 Empty states

- Contrato sem protocolos: mensagem apontando para criar protocolo.
- Semana sem previstos na faixa de dias: faixa vazia + fila ainda útil para priorização.

---

## 4. Lógica de ordenação

### 4.1 Ordem persistida

Se existir documento da semana, usar `protocoloIds` como primário.

### 4.2 Ordem default (protocolos não listados ou sem documento)

1. `classificarPrazo.previsao` = `atrasado`
2. `proximo` (entrega hoje ou ≤ 7 dias)
3. `sem_prazo`
4. `normal`
5. Desempate: `previsao` ascendente, depois título

Dentro de igual prioridade, manter estável por `id`.

### 4.3 Sincronização

Ao carregar a semana:

- Unir: ids salvos (filtrar inexistentes/concluídos conforme regra) + protocolos ativos faltantes (ordenados por 4.2).
- Não regravar Firestore automaticamente ao abrir (evita sobrescrever fila); só persistir quando o usuário reordenar.

---

## 5. Serviços e arquivos (implementação)

| Peça | Caminho sugerido |
|---|---|
| View | `src/views/GestaoCronograma.tsx` |
| Semana + fila | `src/services/gestaoCronograma.ts` (`inicioSemana`, `fimSemana`, `carregarSemana`, `salvarFilaSemana`) |
| Marcos | `src/services/gestaoCronogramaMarcos.ts` (sugerir, listar, confirmar, salvar) |
| Testes | `gestaoCronograma.test.ts`, `gestaoCronogramaMarcos.test.ts` |
| Estilos | estender `gestao.css` (grade seg–sex + lista fila) |
| Firestore rules | leitura/escrita em `cronogramaSemanas` e `cronogramaMarcos` alinhadas a `protocolos` |

Reutilizar: `classificarPrazo`, `rotuloEtapa`, `rotuloStatus`, `formatarDataGestao`, `PRAZO_ETAPA_REF`, `gestaoDiasUteis`.

---

## 6. Relação com Planejamento

- **Planejamento** permanece: edição em massa previsto/realizado por protocolo e ponto.
- **Cronograma** foca semana + fila + marcos; editar previsto aqui **reflete** em Planejamento e vice-versa.
- Texto de ajuda no topo: “Prioridade da semana e entregas. Previsto e realizado detalhado também ficam em Planejamento.”

---

## 7. Critérios de aceite

1. Aba Cronograma visível no contrato; semana padrão = semana civil atual (segunda como início).
2. Lista mostra todos os protocolos ativos do contrato em ordem de fila; reordenar persiste ao recarregar a mesma semana.
3. Alterar previsto na lista atualiza o mesmo valor na aba Planejamento após refresh.
4. Protocolo com `previsao` na quarta aparece como chip na coluna Qua.
5. Protocolo em `aguardando_concessionaria` há > 30 dias úteis exibe alerta “Cobrar concessionária” (consistente com lista de protocolos).
6. Marco sugerido pode ser confirmado com data; após confirmado, permanece após reload.
7. Usuário não autenticado ou sem permissão ao contrato não grava fila nem marcos (regra Firestore).
8. Testes cobrem ordenação default, merge de fila, cálculo de `semanaInicio` e pelo menos um caso de sugestão de marco com dias úteis.

---

## 8. Lacunas e follow-ups

| Lacuna | Ação |
|---|---|
| Planilha prometida pelo cliente | Quando o arquivo existir em `docs/contexto/`, abrir **spec delta** mapeando colunas → UI; não bloquear MVP acima |
| Transcrição cortada antes do calendário em tela | Validar layout com cliente após deploy do MVP |
| Feriados estaduais | Fora v1; documentar pedido se operação exigir |
| Toggle visão Pontos na grade | Fora v1 (decisão protocolo); pontos só agregados |
| Visão geral “Esta semana” | Backlog v1.1 se o cliente pedir |

---

## 9. Ordem de implementação sugerida (hoje)

1. Rota + shell da view + navegação de semanas.
2. Fila persistida + lista com ordenação default e reordenar.
3. Faixa seg–sex a partir de `previsao`.
4. Edição de previsto (reuso `atualizarPlanejamento`).
5. Marcos: sugestão em memória + confirmar + Firestore.
6. Rules + testes + deploy Firebase hosting.

---

## Referência cruzada

- Camada B: `CONTEXTO-FEEDBACK-CLIENTE-2026-11-30.md` §6  
- Prazos sugestão (não confundir com cronograma): §A6 e spec 01/12 §4  
- Etapa `reorganizacao_cronograma` / `ordem_prioridade`: fluxo PITs imagem 1 — representados na fila e nos tipos de marco, não como telas separadas na v1