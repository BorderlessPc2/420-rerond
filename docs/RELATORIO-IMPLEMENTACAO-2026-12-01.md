# Relatório de implementação — Fluxo PITs, gestão de contratos e análise IA

**Data:** 01/12/2026  
**Projeto:** 420-rerond  
**Branch:** `main` (commit local `a822b30`)  
**Aplicação:** https://rerond-c747b.web.app  
**Firebase project:** `rerond-c747b`  
**Referência:** reunião 30/11/2026, spec `docs/superpowers/specs/2026-12-01-correcoes-fluxo-pits.md`

## Resumo

Implementação da spec de correções do fluxo de PITs na gestão de contratos (grafo de etapas, edição de histórico, prazos em dias úteis, anexos, links e mapa), documentação de contexto do cliente, formatação de coordenadas lat/lon + GMS, e ajustes na fila de análise IA. **Deploy Firebase concluído** (hosting, storage rules, functions). **Push GitHub falhou** por permissão da conta local (`bordelessLucas` vs `BorderlessPc2/420-rerond`).

## Documentação e alinhamento com o cliente

- `docs/contexto/CONTEXTO-FEEDBACK-CLIENTE-2026-11-30.md` — lacunas da call, pedidos A1–A6 e camada B (cronograma).
- Fluxogramas anexados em `docs/contexto/` (ciclo PITs e ocupação de rodovias).
- Spec de implementação `docs/superpowers/specs/2026-12-01-correcoes-fluxo-pits.md`.

## Gestão — fluxo de protocolos (grafo PITs)

Substituição da fila linear (`planejamento → fase_1 → fase_2 → homologação → concluído`) por grafo com reentrada, reinício e rodada.

- **`src/services/gestaoFluxoGrafo.ts`**: catálogo de ~24 etapas, arestas, reinícios (`fase_1_correcao`, `fase_2_correcao`, `reorganizacao_cronograma` → `elaboracao`), prazos de referência (`PRAZO_ETAPA_REF`), stepper principal + ramos.
- **`src/services/gestaoTransicoes.ts`**: validação por aresta; modo `corrigindoHistorico` na edição (sem obrigar avanço do grafo); combinações etapa × situação por etapa.
- **`src/views/gestaoUi.ts`**: rótulos padrão alinhados à tabela da spec (personalizáveis no dashboard).
- **`GestaoEtapaStepper`**, **`GestaoTransicaoComposer`**, filtro de etapas na visão geral (`ETAPAS_TODAS`).
- Cabeçalho do protocolo exibe **Rodada N**; movimentações podem gravar `rodada` em reinício.

### Editar movimentação (etapa e situação)

- Modal **Editar movimentação** altera tipo, data, observação, **etapa**, **situação**, links e novos anexos.
- **`atualizarMovimento`**: combinação válida; correção/paralisação exige observação; cabeçalho do protocolo só muda se o evento editado for o **mais recente** (por data; empate por ordem de gravação).
- Composer no modo histórico: **De** = valores salvos do evento; **Para** = o que o usuário escolhe; todas as etapas do catálogo disponíveis na correção.

### Nova movimentação

- Seletor oferece a etapa atual e **destinos do grafo** (não só o próximo índice).
- Links opcionais (`links[]`) além de arquivos; timeline lista ambos.

### Prazos e alertas (regra A6 — não é cronograma semanal)

- **`gestaoDiasUteis.ts`**: dias úteis, feriados nacionais fixos + Páscoa/Sexta-feira Santa/Carnaval por ano.
- Sugestão de **próxima entrega** ao registrar movimentação (teto em dias úteis por etapa).
- Confirmação se a data ultrapassar o referencial da etapa.
- **`gestaoAlertaConcessionaria.ts`**: aviso **“Cobrar concessionária”** após 30 dias úteis em `aguardando_concessionaria` (sem e-mail).

### Anexos (PDF em produção)

- **`storage.rules`**: upload aceito por extensão (`.pdf`, imagens, Word, `.txt`) quando o browser manda tipo vazio ou genérico.
- Mensagens de erro de upload mais claras no serviço de gestão.

### Mapa e ponto

- **`MapaPontoFicha.tsx`**: ficha lateral no mapa do protocolo e na aba Mapa (mesmos atalhos do painel de pontos).
- **`MapaPontoFicha` / lista de pontos**: coordenadas em **decimal** e **GMS** (`gestaoCoordenadas.ts`), sem mudar o modelo (só `latitude`/`longitude` numéricos).
- **`GestaoPontos`**: preview de coordenadas ao criar/editar; checkbox da lista com área de toque maior (`GestaoContratos.css`).

## Análise IA (mesmo commit)

- Remoção do painel de fila dedicado (`AnaliseFilaPanel`); fila integrada ao fluxo de overlay/provider.
- **`AnaliseProgressOverlay`**: UX expandida (estilos e interação).
- Cloud Functions: ajustes em `analiseQueueService`, finalizers e exports (`processAnaliseJob`, `continueAnaliseJob`, etc.).
- Utilitário **`callableErrorMessage.ts`** para erros de callable no cliente.

## Validação

- **`npm test`**: 214 testes aprovados (Vitest), incluindo `gestaoFluxoGrafo`, `gestaoTransicoes`, `gestaoDiasUteis`, `gestaoCoordenadas`.
- **`npm run build`**: concluído com sucesso.

## Deploy e Git

| Ação | Resultado |
|------|-----------|
| Commit `a822b30` | OK (48 arquivos) |
| `git push origin main` | **Falhou** — 403 (conta sem permissão no remote) |
| `firebase deploy --only hosting,storage,functions` | **OK** — https://rerond-c747b.web.app |

**Não versionado de propósito:** `functions/.env.rerond-c747b`, `erros-importacao-contratos.xlsx`.

## O que o cliente pediu e ficou fora desta entrega

| Pedido | Situação |
|--------|----------|
| **Cronograma / calendário semanal** ligado ao planejamento | **Não implementado** — camada B, spec separada; depende da planilha que ainda não está no repo |
| **Etapa/fase editável no ponto** (por ponto, não no protocolo) | **Não existe** — ponto herda etapa do protocolo; só resultado operacional próprio |
| **E-mail à concessionária**, etapas livres pelo usuário, integração Drive | Fora da spec 01/12 |

## Arquivos principais (gestão)

- `src/services/gestaoFluxoGrafo.ts`
- `src/services/gestaoTransicoes.ts`
- `src/services/gestaoContratos.ts`
- `src/services/gestaoDiasUteis.ts`
- `src/services/gestaoAlertaConcessionaria.ts`
- `src/utils/gestaoCoordenadas.ts`
- `src/views/GestaoProtocolos.tsx`
- `src/components/gestao/GestaoTransicaoComposer.tsx`
- `src/components/gestao/MapaPontoFicha.tsx`
- `src/components/gestao/PontoPainelModal.tsx`
- `storage.rules`

## Próximos passos sugeridos

1. Push do commit `a822b30` com conta autorizada no GitHub `BorderlessPc2/420-rerond`.
2. Validação com o cliente no site publicado (checklist da spec, seção “Critérios de aceite”).
3. Spec + implementação do **cronograma semanal** quando a planilha / desenho da grade estiver disponível.