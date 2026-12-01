# Contexto de feedback — reunião com o cliente (30/11/2026)

Documento de referência para as specs de correção. Não é spec de implementação. Qualquer spec desta leva deve citar o item deste arquivo e não reabrir decisões já fechadas na reunião.

**Fonte falada:** transcrição TurboScribe da reunião de 30/11/2026. O arquivo enviado corta em cerca de 30 minutos, na frase “Bom com essa imagem”. Tudo depois disso (segunda imagem em tela, planilha, calendário detalhado) **não está na transcrição**.

**Fontes visuais salvas no repositório:**

| Arquivo | O que é |
|---|---|
| `docs/contexto/2026-11-30-fluxo-aprovacao-pits.jpg` | Fluxo operacional dos PITs. Foi o que o cliente apresentou e narrou na call. |
| `docs/contexto/2026-11-30-fluxograma-ocupacao-rodovias.jpg` | Fluxograma Baseinfra do processo completo de ocupação em rodovias, da identificação do ponto até ANTT. Enviado junto; a narração em tela ficou fora da transcrição. |

**Ainda não chegou neste repositório:** a planilha que o cliente disse que ia mandar (“mandei essa imagem e vou mandar essa planilha”). Não especificar campos de cronograma a partir de planilha até o arquivo existir.

**Ambiente oficial citado na call:** https://rerond-c747b.web.app (Firebase Hosting, mesmo projeto do banco). O link Netlify antigo estava desatualizado e foi a causa do “endereço não encontrado” da Letícia entre sexta e segunda. Specs e deploys desta leva usam o hosting Firebase.

**Participantes citados:** Lorenzo (Borderless), cliente Herond/Rerond (na transcrição também aparece como Renan/Herente — tratar como o cliente operador), Letícia (estagiária que validou o uso e apontou os erros). Nomes operacionais do fluxo: Bárbara (PAX, elaboração/correção/protocolo), Raíssa (PAX, ordem de prioridade), Baseinfra (análise técnica, análise da devolutiva, reorganização do cronograma), concessionária (análise externa).

---

## 1. O que a reunião pediu, em duas camadas

### Camada A — correções do que já está em uso

Letícia e o cliente fecharam a call de correção com estes pontos. O cliente disse que, por enquanto, o dashboard personalizado **pode ficar como está** e que o importante era a documentação anexada mais os ajustes abaixo.

### Camada B — complemento que fecha o controle do processo

Depois de liberar a Letícia, o cliente pediu para a próxima frente em gestão de contratos ser o **cronograma**, alimentado pelo planejamento, em visão semanal. Isso é feature nova, não correção pontual. Depende do fluxo da imagem 1 e, quando chegar, da planilha.

Não misturar as duas camadas na mesma spec sem marcar o que é correção e o que é cronograma.

---

## 2. O que já foi entregue e o cliente aceitou

Não reabrir como correção:

- Nomenclatura: o cliente pode renomear etapas, status e rótulos dos gráficos. Ele achou isso “ótimo”.
- Status personalizados (cor e nome) para casos especiais. Etapas personalizadas **não** existem: exigem backend, e isso foi explicado e entendido.
- Gráfico de status do protocolo e gráfico previsto × realizado, com cruzamento escolhido pelo usuário e contagem por protocolo ou por ponto.
- Seleção/vínculo de pontos e importação, já usados por ele.
- Modelo de análise mais rápido (GPT-4.1, lotes maiores). Ele não pediu para reverter. Pedido operacional nosso: não estourar o limite de tokens enquanto os testes continuam.
- Relatórios (parecer, checklist) com interface mais prática. Ponto aberto menor: devolutiva do relatório no padrão visual da concessionária (logo Capxá, Ecovias etc.). Lorenzo disse que já tinha visto isso no dia; ficou como “vou olhar de novo”, sem virar bloqueio da reunião.

O cliente também descreveu como usa a ficha do ponto: entra em **Editar** e pula as abas por dentro. Os ícones sem texto são usáveis para ele.

Pedido de “escolher quais gráficos aparecem na visão geral” foi entendido e **adiado por ele**: “por enquanto eu acho que isso aí tá bom, só fazer essas correções que a gente comentou”.

---

## 3. Correções confirmadas (camada A)

Cada item abaixo é candidato a spec própria. A ordem é a da call.

### A1. Anexar PDF na movimentação falha em produção

**Sintoma visto na tela compartilhada:** em Registrar movimentação, o PDF não anexa. Depois de fechar o modal, aparece um erro que Lorenzo classificou como permissão. Na máquina local funciona; no site publicado, não. Ele se comprometeu a subir a correção ao fim da ligação.

**Onde está no código hoje:** upload em `registrarMovimento` / `atualizarMovimento` (`src/services/gestaoContratos.ts`), regras em `storage.rules` no path `gestaoContratos/{contratoId}/{protocoloId}/{movimentoId}/{fileId}/{fileName}`. Create exige auth, protocolo existente com o mesmo `contratoId`, até 20 MB, e content-type PDF/Word/TXT/PNG/JPEG (ou octet-stream com extensão permitida).

**Spec deve:** reproduzir no hosting `rerond-c747b.web.app`, corrigir a causa real (regra, path, content-type do browser ou momento do upload) e provar anexo de PDF na movimentação nova e na edição. Não tratar como “só UI”.

### A2. Editar movimentação antiga, inclusive etapa e situação

**Sintoma:** existe botão Editar, mas o modal diz e faz edição parcial: tipo, data, observação e novos anexos. Etapa e situação não mudam. O cliente corrigiu uma data errada no histórico e não conseguiu. No exemplo, uma movimentação estava como “aprovado concessionária” quando o correto era fase 1 para homologação (transcrição: “estudo armado” / “fase 1 pra homologação”).

**Pedido literal:** poder editar também o tipo de transição (etapa e situação), não só a última movimentação e não só os campos de texto.

**Onde está no código:** `GestaoProtocolos.tsx`, modal “Editar movimentação”, description “Etapa e situação não mudam aqui.” `atualizarMovimento` só aceita `tipo`, `observacao`, `em` e `files`.

**Spec deve decidir e escrever:**

- Edição de qualquer item do histórico, não só o mais recente.
- Campos editáveis: tipo, data, observação, anexos, **etapa** e **situação**.
- O que acontece com o protocolo quando se edita um evento que não é o último. Opções a explicitar na spec: (1) o protocolo continua refletindo só a movimentação mais recente; (2) editar um evento antigo pode reescrever etapa/status atuais se aquele evento for o vigente. O cliente quer corrigir o fato histórico e a fase que aquele evento representava. A spec não pode deixar o protocolo apontando para uma fase que o histórico corrigido já não sustenta.
- Retrocesso de etapa hoje é bloqueado em `validarTransicao` (“Não é possível retornar para uma etapa anterior”). Corrigir um lançamento errado pode exigir uma etapa anterior à atual. A regra de “só avança” não pode impedir correção de erro de digitação. A spec deve separar **correção de histórico** de **avanço operacional**.

### A3. Etapas do fluxo não batem com a operação, e o seletor esconde o que ficou para trás

**Sintoma:** ao registrar movimentação, o sistema só oferece o que está à frente da etapa atual (`listarEtapasPermitidas` fatia `ETAPAS_ORDEM` a partir do índice atual). Exemplo da call: estando numa fase, só aparece “concluído”. O cliente disse que, na mesma altura do processo, ainda existem etapas paralelas ou intermediárias que o sistema não lista — por exemplo estar “em análise da concessionária” e ainda precisar registrar “análise da Baseinfra”.

**Pedido:** ele envia o processo real (imagem 1). Incluir as etapas que faltam, na ordem em que fizer sentido. Se não houver ordem linear única, implementar do jeito que o fluxo real ramifica, não forçar uma fila só para a frente.

**Modelo atual (não usar como verdade operacional):**

```
planejamento → elaboracao → fase_1 → fase_2 → homologacao → concluido
```

Situações padrão: `nao_iniciado`, `em_andamento`, `em_analise`, `em_correcao`, `aguardando_terceiros`, `paralisado`, `aprovado_concessionaria`, `concluido`. Combinações em `COMBINACOES_ETAPA_STATUS`. Status personalizado é tag; não cria etapa.

A spec de etapas deve partir da seção 4 deste arquivo, não desta enum.

### A4. Clicar no ponto no mapa do protocolo (e na visão geral) não abre a ficha

**Sintoma:** na aba Mapa do contrato, clicar no pino abre a ficha do ponto. Dentro do protocolo, o clique só marca o ponto (nota “Ponto X selecionado”) e não abre a ficha. O cliente confirmou que isso importa. Visão geral também não abre: o clique na visão geral cai no mapa, e dali ele esperava a mesma ficha.

**Onde está no código:** `GestaoMapa.tsx` tem `MapaPontoFicha` + `PontoIconBar`. `GestaoProtocolos.tsx` no bloco “Mapa do protocolo” só faz `onSelectPoint` e mostra um parágrafo. A visão geral em `GestaoContratoDetalhe` encaminha para o mapa.

**Spec deve:** no mapa do protocolo e no caminho visão geral → mapa, o clique no ponto abre a mesma ficha/painel já usado na aba Mapa (editar, situação, prazos, vínculo). Não inventar um terceiro painel.

### A5. Anexo da movimentação: arquivo ou link

**Pedido:** as duas opções no mesmo lugar.

- PDF (ou arquivo) quando o documento é pequeno e deve ficar no sistema. É o caso geral.
- Link (pasta no Drive deles, nuvem do cliente ou servidor da concessionária) quando são muitos arquivos e ninguém quer baixar nem armazenar de novo. O link é a referência do que foi enviado (“os projetos enviados estão aqui”).

Não integrar API de Drive. Um campo de URL basta. O cliente pediu explicitamente para não robustecer isso.

**Spec deve:** na movimentação (criar e editar), permitir zero ou mais arquivos **e** zero ou mais links, com os dois podendo coexistir. Link sem arquivo é válido. Arquivo sem link continua válido. O histórico mostra os dois. Validar URL óbvia; não baixar o destino.

### A6. Prazos de etapa como sugestão, não como trava

Amarrado ao fluxo da imagem 1, mas já tem regra de produto fechada na call. Pode entrar na spec de etapas ou numa spec irmã de prazo. Não é o cronograma semanal da camada B.

- Cada etapa tem uma duração de referência em **dias úteis** (fim de semana não conta; feriado também não conta se o sistema sugerir data).
- Ao entrar na etapa, o sistema **sugere** a data (pré-preenche ou mostra “esta etapa dura de 2 a 3 dias”). A pessoa confirma ou altera.
- Não é obrigatório nem travado. Entregar antes é melhor e não gera erro.
- Se a data passar do prazo de referência, aviso (asterisco) e confirmação: “esta etapa está com prazo maior do que a premissa; tem certeza?”. A pessoa pode confirmar. Motivo real: fila interna — três análises chegam no mesmo dia e a terceira só sai na semana seguinte. O software não conhece a agenda.
- A etapa “devolutiva da análise” da imagem 1 **não é etapa**. É o evento em que a concessionária devolve. O controle desejado é alerta: protocolei, está em análise da concessionária, em 20–30 dias úteis eles precisam devolver; no dia 30, alertar para cobrar. Não automatizar e-mail. Em alguns contratos (exemplo citado: Goiás) outra empresa é quem cobra.

---

## 4. Fluxo operacional dos PITs (imagem 1) — verdade para a spec de etapas

Arquivo: `docs/contexto/2026-11-30-fluxo-aprovacao-pits.jpg`.

Título: “Fluxo de aprovação dos PITs — processo operacional PAX / Baseinfra / Concessionárias”.

A nota de rodapé da imagem diz que etapas posteriores com ANTT e CPEU **não estão neste fluxo**. Não puxar a imagem 2 para dentro desta spec de etapas sem uma decisão explícita.

### Responsáveis (legenda)

| Cor | Quem | O que faz |
|---|---|---|
| Azul | PAX | Elaboração, correções, protocolo e priorização |
| Roxo | Baseinfra | Análise técnica, análise da devolutiva e reorganização do cronograma |
| Amarelo | Concessionária | Análise do protocolo e devolutiva |
| Verde | Aprovação / final | Processo aprovado e encerramento do ciclo de revisão |

### Passos, na ordem narrada

Prazos são **referência em dias úteis**, com a regra da seção A6. Produtividade citada à parte, não é prazo de etapa: processo novo, 5 a 6 pontos por dia; correção, 2 a 3 dias por protocolo (dito na elaboração).

| # | Nome na imagem | Responsável | Prazo de referência | Papel no sistema |
|---|---|---|---|---|
| 1 | Elaboração dos projetos | PAX — Bárbara | Correção: 2 a 3 dias por protocolo. Processo novo: 5 a 6 pontos/dia (produtividade, não SLA da etapa) | Etapa |
| 2 | Análise técnica | Baseinfra | 2 a 3 dias | Etapa |
| — | Ajustes internos necessários? | — | — | Decisão |
| 3 | Correção interna | PAX — Bárbara | 1 a 2 dias | Etapa. Só no ramo “Sim”. Volta para o protocolo (passo 4), não reabre a análise técnica como etapa obrigatória |
| 4 | Protocolo junto à concessionária | PAX — Bárbara | 1 a 2 dias | Etapa. Coleta de assinaturas e envio (plataforma ou e-mail). Também é o destino do ramo “Não” do passo 2 |
| 5 | Aguardando análise | Concessionária | 20 a 30 dias | Etapa de espera. Aqui mora o alerta de cobrança (A6) |
| 6 | Devolutiva da análise | Concessionária | 1 dia | **Não é etapa.** Evento/marco: a concessionária enviou a análise. Pode ser movimentação ou data de retorno, não um degrau do stepper |
| 7 | Análise da devolutiva | Baseinfra | 2 a 3 dias | Etapa |
| — | Processo aprovado? | — | — | Decisão |
| — | Aprovação da concessionária | — | — | Fim **deste ciclo de revisão** no ramo “Sim”. Não é o fim do processo de ocupação da imagem 2 |
| 8 | Ordem de prioridade de atendimento | PAX — Raíssa | 1 dia | Etapa do ramo “Não” |
| 9 | Reorganização do cronograma | Baseinfra | 1 dia | Etapa do ramo “Não” |
| 10 | Nova rodada de elaboração | PAX — Bárbara | Reinicia o processo até aprovação | Etapa que **volta ao passo 1**. O histórico do protocolo não pode ser apagado por causa desse loop |

### Ramo que o cliente falou em voz

Elaboração → análise interna (Baseinfra) → se precisa ajuste, correção PAX e segue para protocolo; se não precisa, protocolo direto → análise da concessionária (espera) → devolutiva (evento) → análise da devolutiva pela Baseinfra → se aprovado, encerra o ciclo; se não, prioridade (Raíssa) → reorganiza cronograma → refaz o projeto.

### O que isso quebra no modelo atual

- O fluxo **volta**. Correção interna volta ao protocolo. Reprovação volta para nova rodada de elaboração. A regra “não retorna para etapa anterior” impede o processo real. Loop precisa ser transição válida, com histórico preservado, não um reset do protocolo.
- Há dois “em análise” diferentes: análise técnica Baseinfra (passo 2) e análise da concessionária (passo 5) e ainda análise da devolutiva (passo 7). Um único status `em_analise` não distingue quem está com a bola.
- “Aguardando concessionária” é etapa com prazo longo (20–30 dias úteis), não só a situação `aguardando_terceiros` genérica.
- “Concluído” no sentido da imagem 1 é **aprovação da concessionária neste ciclo**, não homologação ANTT nem obra.
- Várias etapas atuais (`fase_1`, `fase_2`, `homologacao`) pertencem ao processo maior da imagem 2. A spec de correção A3 tem de dizer o que acontece com protocolos já gravados nessas etapas: migrar, manter como legado com rótulo, ou mapear para o passo novo. Não apagar histórico.

---

## 5. Fluxograma completo de ocupação (imagem 2) — contexto, não escopo da correção A3

Arquivo: `docs/contexto/2026-11-30-fluxograma-ocupacao-rodovias.jpg`.

Título: “Fluxograma do processo — aprovação de projetos de ocupação em rodovias. Da identificação do ponto à aprovação final (ANTT, quando aplicável).” Marca Baseinfra. Faixa lateral: “PAX AI — consultoria para regularização de ocupações em faixa de domínio. Processo, padronização, agilidade, segurança.”

A transcrição corta antes da narração desta imagem. Usar a imagem como mapa do processo da empresa. Não transformar cada caixinha em etapa do sistema nesta leva, salvo se uma spec posterior disser isso.

Prazos do cabeçalho de cada faixa são estimativas e “podem variar conforme a concessionária e o número de correções” (faixas 3, 4 e 5).

### Faixa 1 — Planejamento e organização inicial (cerca de 1 semana)

Definição, priorização e planejamento dos pontos. É a área que o cliente disse que **alimenta o cronograma**.

| Código | Nome | Conteúdo |
|---|---|---|
| 1.1 | Recebimento e definição dos pontos | Localização, tipo de ocupação, status e objetivo |
| 1.2 | Organização e quantificação | Separar por concessionária/órgão e consolidar a quantidade |
| 1.3 | Definição de prioridades | Prazos, criticidade, notificações e estratégia de protocolo |
| 1.4 | Georreferenciamento e mapa base (KMZ) | Inserir os pontos no KMZ junto com a faixa de domínio, eixo da rodovia e marcos quilométricos |
| 1.5 | Planejamento do cronograma | Sequência de elaboração e protocolo, considerando prazos e disponibilidade das concessionárias |

### Faixa 2 — Elaboração e organização dos projetos (cerca de 2 semanas)

| Código | Nome | Conteúdo |
|---|---|---|
| 2.1 | Levantamento de informações do ponto | Dados de campo, imagens, restrições e interferências |
| 2.2 | Elaboração das plantas e projetos | Planta de implantação, perfil longitudinal/transversal, projeto de sinalização quando aplicável, projeto elétrico e estrutural, demais projetos aplicáveis |
| 2.3 | Organização dos documentos | Volume I relatório técnico, Volume II projetos, Volume III documentos complementares |
| 2.4 | Inclusão nas pastas padrão | Estrutura de pastas da PAX (modelo padronizado com nomenclatura conforme normativa da concessionária) |
| 2.5 | Assinaturas | Responsáveis técnicos e da empresa interessada (PAX), conforme exigências da concessionária |

### Faixa 3 — Protocolo e análise, Fase I, concessionária (cerca de 75 dias)

Conta interna escrita na faixa: 30 dias análise + 15 dias correção + 30 dias nova análise/aprovação. Varia.

| Código | Nome | Conteúdo |
|---|---|---|
| 3.1 | Protocolo na concessionária (Fase I) | Envio da documentação conforme exigências |
| 3.2 | Análise da concessionária | Acompanhamento de prazos e retornos |
| — | Houve problema? | Decisão |
| 3.4 | Correções e reentrada | Ajustar projetos e documentos conforme a devolutiva e reenviar |
| 3.5 | Aprovação da Fase I | Autorização para envio da Fase II |

### Faixa 4 — Envio e análise, Fase II, concessionária (cerca de 135 dias)

Conta interna: 15 dias elaboração + 30 dias análise + 15 dias correção + 30 dias análise + 15 dias correção + 30 dias análise final.

| Código | Nome | Conteúdo |
|---|---|---|
| 4.1 | Envio da Fase II | Protocolo dos projetos complementares exigidos pela concessionária |
| 4.2 | Análise da concessionária | Acompanhamento de prazos e retornos |
| — | Houve problema? | Decisão. “Sim” vai para 4.4 e pode voltar para nova análise |
| 4.4 | Correções e reentrada | Ajustar e reenviar |
| 4.5 | Aprovação final da concessionária | Processo aprovado na concessionária |
| 4.6 | Encaminhamento à ANTT | Somente quando exigido |

### Faixa 5 — Pós-aprovação, execução e encerramento (cerca de 4 a 6 semanas)

Pode variar conforme necessidade de projeto As Built.

| Código | Nome | Conteúdo |
|---|---|---|
| 5.1 | Homologação e publicação | Após o encaminhamento à ANTT, o projeto é homologado e publicado no Diário Oficial da União |
| 5.2 | Elaboração do CPEU | Concessionária e empresa interessada |
| 5.3 | Execução da obra | Conforme CPEU e projeto aprovado |
| 5.4 | Fiscalização da concessionária | Ao concluir, a concessionária verifica se a obra está conforme o projeto |
| — | Obra está igual ao projeto? | Decisão |
| 5.5 | Aprovação da execução e encerramento | Ramo “Sim”: concessionária aprova a execução e encerra o processo |
| 5.6 | Projeto As Built | Ramo “Não”: elaborar As Built com as alterações executadas e justificativa técnica |
| 5.7 | Análise ANTT e encerramento | ANTT analisa o As Built e se atém às justificativas técnicas; o processo é encerrado |

### Como as duas imagens se relacionam

A imagem 1 é o ciclo de elaboração, revisão interna, protocolo e retorno da concessionária — o miolo que o cliente quer ver nas movimentações agora. A imagem 2 é o processo inteiro da empresa, do ponto identificado até ANTT/CPEU/obra. Fase I e Fase II da imagem 2 são o que o sistema hoje chama, de forma grosseira, de `fase_1` e `fase_2`. Homologação, CPEU e As Built estão na faixa 5 e **fora** do fluxo de PITs.

O cronograma semanal que ele pediu “linkado ao planejamento” corresponde à faixa 1 (em especial 1.3 e 1.5) alimentando as faixas seguintes, não a um calendário genérico solto.

---

## 6. Camada B — cronograma (próxima frente, spec separada)

Confirmado na call, sem detalhe de campos porque a transcrição corta e a planilha não chegou.

- Encaixa em gestão de contratos, ligado a planejamento. Pode ser uma área “Cronograma” ao lado do planejamento. O planejamento alimenta o cronograma.
- Visão **semanal**, não um dia por dia. No dashboard, algo como “esta semana”.
- Deve fechar com as etapas e as datas do fluxo (o que será enviado, quando será analisado). Hoje o protocolo já mostra uma leitura grosseira de prazo (em dia / em atraso); ele quer o cronograma de verdade em cima disso.
- Não desenhar a grade, as colunas nem a regra de arraste até a planilha ou um complemento da transcrição. A spec de cronograma começa pela faixa 1 da imagem 2 e pela regra de dias úteis da seção A6.

---

## 7. Fora desta leva

- Trocar de novo o modelo de IA ou refazer a fila de análises. A frente de performance continua, mas não é correção deste feedback.
- E-mail automático cobrando a concessionária.
- Etapas personalizadas livres, no mesmo estilo dos status personalizados.
- Esconder/escolher gráficos da visão geral. Ele pediu para deixar como está.
- Integração com Google Drive além de colar um link.
- Trazer ANTT, CPEU, obra e As Built para o stepper da correção A3.

---

## 8. Mapa sugerido de specs

Escrever uma spec por linha. Cada uma abre citando o id abaixo.

| Spec | Id | Depende de |
|---|---|---|
| Anexo de PDF na movimentação em produção | A1 | Nada. Pode sair primeiro; foi o compromisso da call |
| Edição completa da movimentação (data, tipo, etapa, situação) | A2 | Saber quais etapas existem (A3). Pode começar pelos campos se a lista de etapas ainda estiver em aberto, mas não fechar a regra de retrocesso antes de A3 |
| Etapas e decisões do fluxo de PITs, com loop e prazos-sugestão | A3 + A6 | Imagem 1. Inclui o que fazer com `fase_1` / `fase_2` / `homologacao` já gravados |
| Ficha do ponto no mapa do protocolo e na visão geral | A4 | Nada |
| Link ou arquivo na movimentação | A5 | Convive com A1; não bloquear A1 à espera do link |
| Cronograma semanal ligado ao planejamento | B | A3 estável o suficiente para nomear as etapas na grade. Planilha do cliente quando existir |

---

## 9. Lacunas que a spec não pode inventar

- Conteúdo da planilha prometida.
- O que foi dito depois de “Bom com essa imagem” (comentário da imagem 2 e do calendário em tela).
- Lista fechada de feriados (nacional apenas, ou também estadual da rodovia). A regra “feriado não conta” está fechada; o calendário de feriados, não.
- Se o alerta dos 20–30 dias é notificação dentro do sistema, badge no protocolo, ou os dois. O pedido foi “um alerta”. E-mail está fora.
- Nomes exatos dos ids técnicos das etapas novas. Os nomes de tela saem da tabela da seção 4; o slug é decisão da spec.
