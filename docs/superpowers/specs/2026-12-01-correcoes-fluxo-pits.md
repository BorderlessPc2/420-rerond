# Spec — Correções do fluxo de PITs na gestão de contratos

**Data:** 01/12/2026  
**Contexto:** `docs/contexto/CONTEXTO-FEEDBACK-CLIENTE-2026-11-30.md`  
**Fluxos de referência:**

- `docs/contexto/2026-11-30-fluxo-aprovacao-pits.jpg` — ciclo operacional, com a nova rodada que volta para a elaboração.
- `docs/contexto/2026-11-30-fluxograma-ocupacao-rodovias.jpg` — processo completo, da identificação do ponto ao encerramento. É este desenho que o seletor de etapas tem de conseguir percorrer.

**Ambiente:** https://rerond-c747b.web.app

## Validação do que está no código hoje

O fluxo desenhado **não está implementado**. O protocolo anda numa fila de seis slugs e a fila só corta para a frente.

| O que o fluxograma pede | O que o código faz |
|---|---|
| Fase I e Fase II têm análise, correção e reentrada na mesma fase | `fase_1` e `fase_2` são um degrau só. Não existe correção que volte para a análise daquela fase |
| Nova rodada recomeça a elaboração e o ciclo anda de novo até a aprovação | `validarTransicao` recusa qualquer etapa com índice menor: “Não é possível retornar para uma etapa anterior.” |
| Seletor oferece o ramo da fase atual, inclusive a volta | `listarEtapasPermitidas` devolve `ETAPAS_ORDEM.slice(indice)`. Em homologação só aparecem homologação e concluído |
| “Avançar etapa” segue o desenho | `aplicarIntencaoTransicao('avancar_etapa')` pega o próximo índice. De `fase_1` cai em `fase_2`, sem protocolo, espera, devolutiva ou correção |
| ANTT, CPEU, obra, fiscalização e As Built são etapas | Não existem. Homologação e concluído comprimem a faixa 5 inteira |
| Reinício preserva histórico e marca outra rodada | Não há campo de rodada. O progresso é `indice / 5` em `progressoEtapa`, então uma volta seria percentagem para trás ou bloqueio |
| Devolutiva é marco, não degrau | Não há marco. A situação `em_analise` não diz se quem analisa é a Baseinfra ou a concessionária |

Arquivos que travam esse comportamento: `src/services/gestaoTransicoes.ts`, o tipo `Etapa` em `src/services/gestaoContratos.ts`, `GestaoTransicaoComposer.tsx`, `GestaoEtapaStepper.tsx`, `gestaoUi.ts` e o filtro de etapas em `GestaoContratoDetalhe.tsx`. Os testes em `gestaoTransicoes.test.ts` afirmam a fila para a frente (`listarEtapasPermitidas('fase_1')` igual a fase 1, fase 2, homologação e concluído).

Protocolos já gravados com `planejamento`, `elaboracao`, `fase_1`, `fase_2`, `homologacao` ou `concluido` continuam válidos. Não há script reescrevendo o histórico. `fase_1` legado lê como análise da Fase I. `fase_2` legado lê como análise da Fase II.

## Escopo

Só o módulo Gestão de Contratos, no detalhe do protocolo, na lista de protocolos, no mapa e na visão geral.

Esta spec resolve o que a reunião fechou como correção e alinha o grafo ao fluxograma: anexo em produção, edição real do histórico, etapas com reentrada e com reinício do zero, prazo só como sugestão, ficha do ponto e link junto do arquivo.

Fora desta spec: cronograma semanal, escolha de quais gráficos aparecem na visão geral, e-mail para a concessionária, etapas criadas pelo usuário e integração com Drive. Os quadros 1.1–1.5 e 2.1–2.5 do fluxograma são o trabalho dentro de Planejamento e de Elaboração. Não viram um degrau cada.

## Objetivo

Quem opera o protocolo percorre o fluxograma de verdade. Correção da Fase I e da Fase II pode reentrar na análise daquela fase ou recomeçar a elaboração do zero. A reprovação do ciclo faz o mesmo reinício, depois da prioridade e do cronograma. Pontos, anexos e histórico ficam. A rodada muda. O prazo de referência ajuda e avisa. Não impede salvar.

## 1. Anexo de PDF em produção

Hoje `registrarMovimento` e `atualizarMovimento` sobem o arquivo para `gestaoContratos/{contratoId}/{protocoloId}/{movimentoId}/{fileId}/{fileName}`. A regra em `storage.rules` recusa o upload quando o `contentType` não é um dos tipos listados. PDF sem tipo, ou com tipo que o browser manda diferente de `application/pdf`, cai em permissão negada. Foi o que apareceu na call.

- Publicar as regras de Storage junto com o hosting.
- Aceitar o arquivo quando a extensão for `.pdf`, `.png`, `.jpg`, `.jpeg`, `.doc`, `.docx` ou `.txt`, mesmo que o browser envie tipo vazio ou `application/octet-stream`.
- Manter o teto de 20 MB e os mesmos tipos de hoje.
- O erro mostrado na tela diz o que falhou (permissão, tamanho ou tipo). Não deixa o modal fechar e o aviso aparecer só depois, solto na página.
- Vale para movimentação nova e para a edição.

## 2. Editar qualquer movimentação, inclusive fase

O modal de edição passa a alterar tipo, data, observação, anexos, links, etapa e situação. Vale para qualquer item do histórico, não só o último.

- Corrigir histórico não passa pela regra de “só avança”. Dá para gravar uma etapa anterior quando o lançamento estava errado.
- Etapa e situação gravadas ainda precisam ser uma combinação válida do catálogo da seção 3.
- Correção ou paralisação continuam exigindo observação.
- A etapa e a situação **atuais do protocolo** são as da movimentação com a data mais recente. Empate de data: a gravada por último.
- Editar um evento antigo não muda o cabeçalho do protocolo. Editar o evento mais recente muda.
- Excluir o mais recente continua voltando o protocolo para o evento anterior, como já faz hoje.
- Anexos já salvos permanecem. Dá para acrescentar arquivo. Não é obrigatório remover anexo nesta spec.

## 3. Etapas que servem o fluxograma

O tipo `Etapa` deixa de ser uma fila. Passa a ser o grafo abaixo. `listarEtapasPermitidas` devolve a etapa atual e os destinos do grafo, não o miolo de um array. `validarTransicao` deixa de comparar índice. A volta só entra quando a aresta existe e está marcada como reentrada ou reinício.

Há dois tipos de volta. Os dois mantêm pontos, anexos e movimentações.

- **Reentrada.** A correção volta para a análise da mesma fase. A rodada não muda. Planejamento e elaboração já feitos não se apagam.
- **Reinício do zero.** A elaboração recomeça. `protocolo.rodada` sobe 1 (ausente conta como 1). A previsão sugerida passa a contar da data desta movimentação. O stepper desta rodada volta para Elaboração. O histórico da rodada anterior continua na linha do tempo, com o número da rodada em que foi gravado.

O reinício não volta para Planejamento. O ponto já foi recebido. O destino do reinício é sempre `elaboracao`.

`concluido` não reabre. Processo encerrado não recomeça por este grafo.

### Catálogo

| Slug | Nome na tela | Faixa do fluxograma | Prazo de referência (dias úteis) |
|---|---|---|---|
| `planejamento` | Planejamento | 1. Planejamento e organização | sem sugestão |
| `elaboracao` | Elaboração dos projetos | 2. Elaboração. Também é o passo 1 do ciclo de PITs e o destino de todo reinício | 2 a 3 |
| `analise_tecnica` | Análise técnica | Baseinfra, antes do protocolo | 2 a 3 |
| `correcao_interna` | Correção interna | Ramo “ajustes internos”. Não é reinício | 1 a 2 |
| `protocolo_concessionaria` | Protocolo na concessionária | 3.1 | 1 a 2 |
| `aguardando_concessionaria` | Aguardando análise da concessionária | 3.2, a espera | 20 a 30 |
| `analise_devolutiva` | Análise da devolutiva | Baseinfra lê o retorno | 2 a 3 |
| `fase_1_correcao` | Correções da Fase I | 3.4 | sem sugestão |
| `fase_1` | Análise da Fase I | Legado e 3.2 quando o registro antigo já estava em Fase I | 20 a 30, igual à espera |
| `aprovacao_fase_1` | Aprovação da Fase I | 3.5 | sem sugestão |
| `ordem_prioridade` | Ordem de prioridade de atendimento | Ciclo de PITs, ramo “não aprovado” | 1 |
| `reorganizacao_cronograma` | Reorganização do cronograma | Ciclo de PITs, imediatamente antes do reinício | 1 |
| `fase_2_envio` | Envio da Fase II | 4.1 | sem sugestão |
| `fase_2` | Análise da Fase II | 4.2. O slug legado `fase_2` permanece | sem sugestão |
| `fase_2_correcao` | Correções da Fase II | 4.4 | sem sugestão |
| `fase_2_aprovada` | Aprovação final da concessionária | 4.5 | sem sugestão |
| `antt_encaminhamento` | Encaminhamento à ANTT | 4.6, só quando o processo exige | sem sugestão |
| `homologacao` | Homologação e publicação | 5.1 | sem sugestão |
| `cpeu` | Elaboração do CPEU | 5.2 | sem sugestão |
| `execucao` | Execução da obra | 5.3 | sem sugestão |
| `fiscalizacao` | Fiscalização da concessionária | 5.4 | sem sugestão |
| `as_built` | Projeto As Built | 5.6, ramo “obra diferente do projeto” | sem sugestão |
| `concluido` | Encerrado | 5.5 ou 5.7 | sem sugestão |

“Devolutiva da análise” não é etapa. A movimentação que sai de `aguardando_concessionaria` ou de `fase_1` em direção a `analise_devolutiva` é o marco. A data dessa movimentação é a data do retorno.

### Arestas

Além de permanecer na mesma etapa e só mudar a situação:

- `planejamento` → `elaboracao`
- `elaboracao` → `analise_tecnica`
- `analise_tecnica` → `correcao_interna` ou `protocolo_concessionaria`
- `correcao_interna` → `protocolo_concessionaria`
- `protocolo_concessionaria` → `aguardando_concessionaria`
- `aguardando_concessionaria` → `analise_devolutiva`
- `fase_1` → `analise_devolutiva` ou `fase_1_correcao` ou `aprovacao_fase_1`
- `analise_devolutiva` → `aprovacao_fase_1` ou `ordem_prioridade`
- `fase_1_correcao` → `aguardando_concessionaria` (**reentrada**) ou `elaboracao` (**reinício**)
- `ordem_prioridade` → `reorganizacao_cronograma`
- `reorganizacao_cronograma` → `elaboracao` (**reinício**)
- `aprovacao_fase_1` → `fase_2_envio`
- `fase_2_envio` → `fase_2`
- `fase_2` → `fase_2_correcao` ou `fase_2_aprovada`
- `fase_2_correcao` → `fase_2` (**reentrada**) ou `elaboracao` (**reinício**)
- `fase_2_aprovada` → `antt_encaminhamento` ou `homologacao`
- `antt_encaminhamento` → `homologacao`
- `homologacao` → `cpeu`
- `cpeu` → `execucao`
- `execucao` → `fiscalizacao`
- `fiscalizacao` → `concluido` ou `as_built`
- `as_built` → `concluido`

`fase_1_correcao` e `fase_2_correcao` são as fases que podem recomeçar do zero. A reorganização do cronograma também, no caminho já desenhado do ciclo de PITs. Nos três casos o destino é `elaboracao`, a rodada sobe e nada é apagado. Reentrada não sobe a rodada.

O seletor mostra a etapa atual e só esses destinos. Em correção da Fase I aparecem “voltar para a análise” e “recomeçar a elaboração”. Não aparece só “concluído”.

Situações padrão continuam as de hoje. Etapa nova aceita `em_andamento`, `em_analise`, `em_correcao`, `aguardando_terceiros` e `paralisado`. `aprovacao_fase_1` e `fase_2_aprovada` aceitam também `aprovado_concessionaria`. `concluido` só aceita `concluido`. Status personalizado continua permitido fora de `concluido`.

O stepper mostra a linha da rodada atual: planejamento (se ainda não passou), elaboração, análise técnica, protocolo, aguardando a concessionária, análise da devolutiva, aprovação da Fase I, envio da Fase II, análise da Fase II, aprovação final, ANTT quando houver, homologação, CPEU, execução, fiscalização, encerrado. Correção interna, correção da Fase I, correção da Fase II, prioridade, reorganização e As Built aparecem só quando o protocolo está nesse ramo. O cabeçalho do protocolo mostra “Rodada N”.

`progressoEtapa` deixa de dividir pelo tamanho da fila antiga. A percentagem é a posição na linha da rodada atual. Reinício volta essa percentagem para a elaboração, sem mexer na linha do tempo.

Nomes continuam renomeáveis no modal de personalizar indicadores. O nome padrão é o da tabela. O filtro de etapas da visão geral usa esta lista, não o array fixo de seis itens.

## 4. Prazo sugerido e alerta de cobrança

Dia útil é segunda a sexta, menos feriado nacional brasileiro fixo no código (Confraternização, Tiradentes, Trabalho, Independência, Nossa Senhora Aparecida, Finados, Proclamação da República, Consciência Negra, Natal, e Sexta-feira Santa / Carnaval calculados para o ano). Feriado estadual não entra nesta spec.

Ao escolher a etapa de destino no registro da movimentação, se a tabela tiver prazo:

- Mostrar o texto “esta etapa dura de X a Y dias úteis”.
- Pré-preencher a previsão com a data da movimentação mais o teto (Y) em dias úteis. Se já houver previsão digitada nesta abertura do modal, não sobrescrever.
- Data anterior ao teto salva direto.
- Data posterior ao teto pede confirmação: “O prazo está maior do que a referência desta etapa. Deseja manter esta data?”. Confirmar salva. Cancelar volta para o campo.
- Previsão vazia continua válida. A sugestão não é obrigatória.

Alerta, sem e-mail: protocolo em `aguardando_concessionaria` cuja movimentação que entrou nessa etapa tem mais de 30 dias úteis mostra o aviso “Cobrar concessionária” no detalhe e na lista de protocolos. Some quando a etapa muda.

## 5. Ficha do ponto

No mapa do protocolo, clicar no pino abre a mesma ficha da aba Mapa (`MapaPontoFicha` e o painel de editar dados, situação, prazos e vínculo). A nota de uma linha deixa de ser o único resultado do clique.

Na visão geral, clicar no pino abre essa mesma ficha. O caminho atual, que só navega para `/mapa?ponto=`, passa a chegar com a ficha visível, não só com o pino selecionado.

## 6. Link junto do arquivo

Cada movimentação ganha `links: { url: string; rotulo?: string }[]`, além dos anexos que já existem.

- No criar e no editar, dá para salvar só arquivo, só link, os dois, ou nenhum.
- URL precisa ser `http` ou `https`. O sistema não baixa o endereço.
- Rótulo é opcional. Sem rótulo, a tela mostra a URL.
- A linha do tempo lista arquivos e links.
- Não há seletor de pasta do Drive nem outro provedor.

## Critérios de aceite

1. No site publicado, um PDF de até 20 MB anexa numa movimentação nova e numa edição, e abre depois pelo histórico.
2. Dá para corrigir data, tipo, etapa e situação de uma movimentação que não é a última. O cabeçalho do protocolo só muda se o evento editado for o mais recente.
3. A partir de análise técnica, o seletor oferece correção interna e protocolo. A partir da correção da Fase I, oferece reentrar na análise ou recomeçar a elaboração. A partir da correção da Fase II, oferece reentrar na análise da Fase II ou recomeçar a elaboração. A partir da reorganização do cronograma, o destino é a elaboração. Cada reinício soma uma rodada, mantém pontos e histórico, e o stepper volta para Elaboração. Reentrada não soma rodada.
4. “Devolutiva” não aparece como degrau do stepper. Um protocolo legado em `fase_1` segue no grafo sem migração de documento.
5. Escolher “aguardando análise da concessionária” sugere a previsão em 30 dias úteis e avisa se a pessoa passar disso. Salvar com prazo maior funciona depois da confirmação.
6. Protocolo parado nessa etapa além de 30 dias úteis mostra “Cobrar concessionária”. Nenhum e-mail é disparado.
7. Clique no ponto no mapa do protocolo e na visão geral abre a ficha, com os mesmos atalhos da aba Mapa.
8. Uma movimentação salva com um link `https://` e sem arquivo aparece no histórico e abre o endereço.

## Testes

Substituir em `gestaoTransicoes.test.ts` a expectativa da fila para a frente. O teste novo cobre:

- reentrada de `fase_1_correcao` para `aguardando_concessionaria` sem subir `rodada`;
- reinício de `fase_1_correcao`, `fase_2_correcao` e `reorganizacao_cronograma` para `elaboracao`, subindo `rodada` e recusando a mesma transição se alguém tentar usá-la para apagar movimentação;
- bloqueio de volta que não está no grafo, por exemplo `fiscalizacao` → `elaboracao` e `concluido` → qualquer outra etapa;
- `listarEtapasPermitidas('homologacao')` devolve homologação e CPEU, não “concluído” como única saída útil;
- protocolo legado `fase_1` / `fase_2` continua passando em `validarCombinacaoEtapaStatus`.

Testar o cálculo de dia útil numa semana com feriado nacional e num fim de semana. Testar que a previsão além do teto só segue depois da confirmação. Testar que `progressoEtapa` depois do reinício aponta para elaboração, não para o fim da fila.
