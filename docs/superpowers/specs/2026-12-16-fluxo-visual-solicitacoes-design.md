# Spec — Fluxo visual das solicitações (protótipo BaseInfra Lab)

**Data:** 16/12/2026  
**Referência:** pasta Drive `5. PROGRAMA` — `BaseInfra_Lab_Web_PROTOTIPO_v0.4.2.html` e `O protótipo HTML.docx`  
**Ambiente:** o módulo de solicitações já existe; esta spec reorganiza a interface e as regras de volume. Não clona o layout do HTML.

## O que o protótipo pede

A estagiária descreveu o fluxo que o analista já usa no papel. O HTML é demonstração; o documento diz para copiar organização, funções e sequência, não o visual pixel a pixel.

1. **Processo uma vez, análises dentro.** Cadastro curto (concessionária, tipo, fase, interessado, rodovia, km). A pasta do processo guarda Análise 01, 02… (reanálise).
2. **Etapas visíveis.** Stepper: Dados gerais → Volume I, II, III… → Compatibilização → Ficha.
3. **Identificar o documento pelo conteúdo e pelo código SUROD**, não só pelo nome do arquivo. Nome errado gera apontamento, não some com o documento.
4. **Não recusar arquivo no volume errado.** ART no Volume I continua sendo ART, entra na análise, e a ficha registra organização incorreta. Presença no processo inteiro, não “ausente no III e ignorado no I”.
5. **Entrega desorganizada.** Um drop único classifica e sugere volumes. A organização interna da IA não apaga o apontamento de que a entrega veio misturada.
6. **Dois painéis na etapa.** Esquerda: drop e lista. Direita: checklist de identificação e apontamentos daquela etapa.
7. **Compatibilização depois dos volumes.** Só então a ficha definitiva. Ficha parcial continua disponível.

Fora desta entrega: chat com a IA no meio da etapa, leitura gráfica de prancha, IndexedDB do protótipo, Word .doc do HTML. Reanálise continua sendo nova rodada na mesma solicitação (já existe), não um segundo cadastro.

## O que o código faz hoje

| Pedido | Código |
|---|---|
| Cadastro curto + stepper | `NovaSolicitacao` é um formulário único; km não aparece na tela |
| Pasta do processo | Lista em cards soltos; título composto, sem interessado/fase/km na projeção leve |
| Análise por etapa | `VolumesEtapaPanel` existe, mas é um bloco empilhado, sem stepper |
| Volume errado | `classificarArquivo` + upload **recusam** `outro_volume` |
| Presença | `presencaDoVolume` só olha os arquivos daquele volume |
| Drop único | Só quando o tipo não tem volumes |
| Mover arquivo | Não há |

## Escopo

Módulo Solicitações: lista, nova, editar, painel de volumes no relatório. Classificação no cliente (nome + código SUROD). Persistência dos campos de lista `interessado`, `faseProjeto`, `kilometragem`, `rodovia`.

Não nesta spec: pipeline de IA lendo o PDF para classificar tipo; chat na etapa; novo modelo de “processo pasta” separado de solicitação.

## Comportamento

### Lista

Card mostra interessado (ou título), concessionária, tipo de análise, fase, rodovia · km, revisão e status. Clique em **Abrir pasta** vai para editar (o workbench da análise). Criar continua em `/nova-solicitacao`.

### Nova solicitação

Três passos visíveis: **Dados gerais → Documentos → Conferir**.

Dados obrigatórios: concessionária, tipo de análise, fase, interessado, rodovia. Km opcional na tela (já existia no payload).

Documentos: drop único (“entrega sem pastas”) com opção **Distribuir automaticamente pelo volume**. Drop por volume continua. Arquivo reconhecido em outro volume **não é recusado**: com auto-rota vai para o volume sugerido; sem auto-rota fica onde o analista soltou, com aviso.

Conferir lista o que entrou em cada volume e cria a solicitação.

### Workbench (editar)

Stepper: Dados gerais · cada volume · Compatibilização · Ficha.

Na etapa de volume: dois painéis, drop, tabela com classificação editável, checklist Identificado / Não identificado (presença no **processo**, não só no volume), botão analisar este volume. Arquivo pode ser movido. Inconsistência de organização aparece no card do arquivo.

Compatibilização e ficha reutilizam os jobs e o `FichaAnalisePanel` atuais.

### Classificação e presença

`classificarArquivoLivre` resolve tipo e volume sugerido sem exigir o volume de destino. `classificarArquivo` mantém `outro_volume` para quem precisa saber da divergência, mas a UI não usa isso para bloquear.

`presencaDoVolume` considera todos os arquivos do processo. Documento no volume errado conta como apresentado e gera aviso de organização.

## Dados

`ArquivoMeta` ganha `volumeRecebidoId` (onde o analista soltou) e `organizacaoInconsistente`. Volume gravado em `volumeId` é o da organização interna (após auto-rota ou mover).

Lista leve passa a projetar `interessado`, `faseProjeto`, `kilometragem`, `rodovia` (callable + `CAMPOS_SOLICITACAO_LISTA`).

## Testes

- ART no volume 2 continua `outro_volume` na função antiga.
- Presença do Volume III marca ART apresentada se o arquivo está no Volume I.
- Roteamento com auto-rota manda o arquivo para o volume sugerido e marca inconsistência quando o drop foi noutro volume.
- Roteamento sem auto-rota mantém o volume do drop e marca inconsistência.
