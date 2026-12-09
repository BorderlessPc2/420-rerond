# Relatório de implementação — feedback da reunião de 08/12/2026

Documento interno da entrega pedida depois da reunião com o Renan, a Tainá e o Harold. A transcrição (TurboScribe) corta aos 30 minutos, no meio da revisão dos pontos do contrato. O que está aqui é só o que a conversa alcançou e o que a spec aprovada descreveu. O restante da reunião, incluindo a conferência da importação Midialand, ficou de fora.

A spec está em `docs/superpowers/specs/2026-12-08-feedback-meet-analise-e-acesso-design.md`. Este relatório diz **o que entrou no código, por quê, o que foi visto na tela e o que ainda depende do Firebase**.

---

## Por que esta entrega existe

A Tainá analisa os processos. O formulário antigo pedia dezenas de campos que ela não usa na capa (cliente, classificação, porte, km, extensão, sentido, município, UF, intervenção, ART, responsável, analista, revisão, ERP, memorial, data de recebimento). O relatório aberto em três abas (PDF, parecer, checklist) não é o papel que ela entrega.

O Renan precisa mandar um cliente para um endereço com “base-infra” no nome e escolher se essa pessoa edita ou só olha. O cliente da consultoria PAX continua **membro**: vê Gestão de contratos e o contrato dele, e **pode editar**. Somente leitura é um papel novo, para quem deve olhar sem gravar.

Na reunião, a análise “travava” em 88%. O overlay lia o documento do job. Antes de concluir, o processador apagava `activeAnaliseJobId`. A finalização recusa o job quando esse vínculo já não bate, então o documento do job ficava em 88% (`generating_report`) enquanto a solicitação já estava concluída. Reabrir a tela mostrava o fim. O vínculo agora só é limpo na finalização, e o overlay recebe o estado terminal.

A fase 2 existe porque a Tainá não manda o processo inteiro de uma vez. Ela sobe um volume, analisa, depois o próximo, e só no fim compatibiliza. Ausência de um documento obrigatório vira apontamento. Não bloqueia a análise.

Não mudou o modelo de IA. Não houve compra de domínio nem saída do Firebase.

---

## Fase 1 — uso diário e link do cliente

| O quê | Por quê |
|-------|---------|
| **Capa curta.** Concessionária, tipo de análise, fase (Viabilidade ou Executivo), interessado, rodovia. Descrição em uma linha, opcional. | É o que a Tainá preenche. O resto da capa antiga saiu da tela. A solicitação nova grava `clienteId` nulo. O tipo de relatório vem de `tipoRelatorioPadrao` do tipo de análise (PIT nos tipos de seed). |
| **Uma ficha editável.** Identificação e apontamentos, um PDF. Abas Relatório PDF / Parecer / Checklist saíram da visão do analista. | É o documento que ela revisa e envia. `parecerTecnico` e `checklistConformidade` continuam gravados. “Gerar de novo” pede confirmação e reescreve só a seção escolhida. Solicitação antiga monta a ficha na primeira abertura a partir do checklist. |
| **Upload de PDF no Ensinar a IA.** O passo “Documentos de referência” envia o arquivo ao Storage (`goldenCases/{uid}/…`), até 50 MB. A URL continua opcional. Sem arquivo e sem URL, o botão não cria linha. Nome vazio usa o nome do arquivo. | O wizard só empilhava nome e URL. A referência que a Tainá quer ensinar é o PDF. |
| **Papel Somente leitura.** Mesmos módulos e contratos do membro. Não grava: botões de criar, editar, excluir, importar, transicionar, reanalisar e ensinar somem; Firestore, Storage e callables recusam a escrita. | O Renan escolhe quem olha e quem edita. A trava da interface não substitui a regra. Admin e membro não mudam. Troca obrigatória de senha continua. |
| **Uma borda por campo na senha.** O input interno fica sem borda e sem fundo. A borda é a do shell. | `.form-group input` em `NovaSolicitacao.css` ganhava da borda do shell e desenhava uma caixa dentro da outra. |
| **Progresso do job.** O processador não zera `activeAnaliseJobId` antes de `finalizeAnalysisJob`. Pausar e esconder o overlay continuam. Esconder não cancela o job. | A Tainá via 88% até reabrir. O overlay assina o job, não o documento pai. |

---

## Fase 2 — análise por volume

| O quê | Por quê |
|-------|---------|
| **O tipo de análise declara os volumes.** PAC viabilidade: Volume I (requerimento, propriedade/vínculo, ART, memorial, declaração) e Volume II (geométrico, planta de situação, auxiliares quando aplicável). PAC executivo: três volumes. POC: três pastas. Tipo sem volume continua com um upload e um job. | O seed é o checklist que o produto já tinha (`PACV_DOCS_MINIMOS` e equivalentes). A tabela de códigos que o Renan prometeu não trava a fase 1. Os três arquivos que a Tainá apontou na tela não têm nome na transcrição. |
| **Classificação pelo código SUROD no nome do arquivo.** Acerto único no volume preenche o tipo. Código de outro volume é recusado neste volume. Nome ausente ou ambíguo abre o seletor (“A IA classifica”). Divergência nome × conteúdo vira apontamento de codificação, não bloqueio de upload. | A leitura do PDF confirma o tipo. O upload não espera essa leitura. |
| **Um job por volume e um de compatibilização.** O job de volume só recebe os PDFs daquele `volumeId`. O prompt manda avaliar só aquele volume. A compatibilização é o único passo que pode apontar conflito entre volumes, e não repete uma ausência já marcada num volume. | Misturar PDFs de outro volume faria a análise exigir documento que ainda não foi enviado. |
| **Ficha por volume.** Identificação editável, um bloco de apontamentos por volume, compatibilização e selo **Parcial** até a compatibilização. “Gerar de novo” reescreve só a seção escolhida. Ausência de documento obrigatório não impede “Analisar este volume”. | A Tainá entrega a ficha parcial enquanto os volumes seguintes ainda não chegaram. |

---

## Prints

Seis capturas em 1920×1080, uma por mudança visível. O login e a senha compartilham o mesmo shell; a segunda tela de senha só aparece na troca obrigatória, então não há print repetido dela.

### 1. Acesso — uma borda por campo

O campo de e-mail e o de senha têm um contorno só, o do shell. O input interno está com borda 0 e fundo transparente.

![Acesso com uma borda por campo](prints-2026-12-08/01-acesso-borda-unica.png)

### 2. Capa da análise

Concessionária, tipo de análise, fase, interessado e rodovia. A descrição é opcional. Sem tipo com volumes, o envio de arquivos continua numa área só.

![Capa curta da nova solicitação](prints-2026-12-08/02-capa-analise.png)

### 3. Arquivos por volume

PAC — Viabilidade, fase Viabilidade. Volume I e Volume II listam o que falta (Ausente) e cada um tem o próprio envio. A ausência não impede criar a solicitação.

![Upload separado por volume](prints-2026-12-08/03-arquivos-por-volume.png)

### 4. Papel Somente leitura

No cadastro de acessos, o perfil **Somente leitura** usa a mesma escolha de módulos do membro. Gestão de contratos marcada exige contrato, como no membro. A conta de exemplo não foi salva.

![Formulário de acesso com somente leitura](prints-2026-12-08/04-papel-somente-leitura.png)

### 5. Ensinar a IA — PDF de referência

No passo Documentos, o arquivo PDF é escolhido na hora. A URL fica para link externo. Sem arquivo e sem URL, “Adicionar documento” não cria linha. O caso da captura não foi enviado para validação.

![Upload de PDF no wizard Ensinar a IA](prints-2026-12-08/05-ensinar-upload-pdf.png)

### 6. Ficha da análise

Uma solicitação já concluída (POC, ECO101) aberta em Solicitações. A ficha mostra identificação editável e os apontamentos vindos do checklist. Salvar, Exportar PDF e Gerar de novo estão na mesma tela. As abas antigas de parecer e checklist não aparecem.

![Ficha única com apontamentos](prints-2026-12-08/06-ficha-analise.png)

---

## Verificação pedida no app do Firebase

Nesta mesma data, **foi solicitada a verificação de acesso pelo aplicativo do Firebase**.

O CLI está autenticado como `borderlesspc12@gmail.com`. Ao listar os sites de Hosting do projeto `rerond-c747b`, a API respondeu **403** (`The caller does not have permission`). Por isso o site adicional **não foi criado** nesta entrega. Não foi inventado outro sufixo e o site `rerond-c747b.web.app` não foi mexido.

Quando essa verificação liberar o projeto, o próximo passo é criar o primeiro nome livre, nesta ordem, e parar no primeiro que existir:

1. `base-infra`
2. `base-infra-consultoria`
3. `base-infra-projetos`
4. `base-infra-2022`

Publicar o `dist` nesse site, incluir o host nos Authorized domains do Authentication, e manter os dois endereços servindo a mesma aplicação. A URL que o Renan envia é a nova.

As regras de Firestore e Storage e as Cloud Functions desta branch também **não foram publicadas**. Em produção, o papel somente leitura e o progresso que reflete o job só passam a valer depois do deploy. Até lá, `https://rerond-c747b.web.app` continua na versão anterior.

---

## O que foi conferido no código

| Conferência | Resultado |
|-------------|-----------|
| `tsc` do app (`tsconfig.app.json`) | Sem erro |
| `tsc` das functions | Sem erro |
| Testes de acesso, papel leitura e classificação SUROD | 20 testes passando |
| Borda do login | Input interno com borda 0; o shell é que desenha o contorno |
| Telas acima | Capturadas em 1920×1080 no app local (`localhost:5173`), com sessão de administrador |

A ficha do print 6 foi montada na abertura a partir do checklist já gravado. Ainda não houve um job de volume em produção: a compatibilização e o selo Parcial entram quando a função nova estiver publicada e uma análise por volume for executada.

---

## Onde está no código

| Capacidade | Arquivos |
|------------|----------|
| Capa e volumes na solicitação | `src/views/NovaSolicitacao.tsx`, `src/services/solicitacao/solicitacaoService.ts` |
| Catálogo de volumes | `src/config/volumesAnalise.ts` |
| Código SUROD no nome do arquivo | `src/utils/classificarArquivoSurod.ts` |
| Ficha no cliente e PDF | `src/utils/fichaAnalise.ts`, `src/components/FichaAnalisePanel.tsx`, `src/services/relatorio/gerarPdfFicha.ts`, `src/components/RelatorioViewer.tsx` |
| Ficha e compatibilização no job | `functions/src/services/fichaAnalise.ts`, `functions/src/services/analiseJobProcessor.ts` |
| Etapa na reanálise | `src/components/ModalReanalise.tsx`, `src/views/Solicitacoes.tsx` |
| Papel leitura | `src/config/platformAcesso.ts`, `src/views/AdminAcessos.tsx`, `functions/src/platformMembros.ts`, `functions/src/platformMembrosValidacao.ts`, `firestore.rules`, `storage.rules` |
| Upload do caso de ouro | `src/views/EnsinarIA.tsx`, regra `goldenCases` em `storage.rules` |
| Borda da senha | `src/views/Login.css` |
| Tipo de relatório padrão | `src/models/TipoAnalise.ts` |

---

## Fora desta entrega

- O trecho da reunião depois do corte de 30 minutos.
- Domínio próprio, saída do Firebase, migração de Firestore.
- E-mail de senha.
- Transformar o cliente PAX em somente leitura.
- Trocar o modelo de IA ou partir o PDF por tamanho.
- Reescrever o hub Ensinar a IA.
- Apagar os campos de parecer e checklist.

---

## Pendências

1. **Verificação no app do Firebase** — destrava a criação do site `base-infra*` e o deploy.
2. **Deploy** de `firestore.rules`, `storage.rules` e functions, depois o Hosting do site novo. Sem isso, produção não tem ficha por volume, papel leitura nem o progresso corrigido.
3. O relatório anterior do mesmo dia (`docs/RELATORIO-IMPLEMENTACAO-2026-12-08.md`, Midialand e índice de PDF) é outro assunto e não faz parte deste commit.

---

## Git e URLs

| Item | Valor |
|------|--------|
| Repositório | https://github.com/BorderlessPc2/420-rerond |
| App em produção (versão anterior) | https://rerond-c747b.web.app |
| Projeto Firebase | `rerond-c747b` |
| Prints | `docs/prints-2026-12-08/` |

---

*Borderless / Baseinfra — 08/12/2026. Implementação da spec de feedback da reunião. A verificação de acesso foi solicitada pelo aplicativo do Firebase e o site adicional fica para o momento em que essa permissão existir.*
