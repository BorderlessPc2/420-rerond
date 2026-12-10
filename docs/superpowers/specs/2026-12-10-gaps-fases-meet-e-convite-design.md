# Gaps — fases do meet (08/12) e convite Baseinfra (10/12)

**Data:** 10/12/2026  
**Origem:** auditoria do código e do que está publicado depois da implementação das specs aprovadas.  
**Continua:** `docs/superpowers/specs/2026-12-08-feedback-meet-analise-e-acesso-design.md`, `docs/superpowers/specs/2026-12-10-dominio-baseinfra-convite-e-exclusao-design.md`  
**URL oficial:** https://base-infra.web.app  
**Projeto Firebase:** `rerond-c747b`

Esta spec **não reabre** o que já está feito. Só descreve o que falta para as duas entregas fecharem o aceite, e o que a implementação cobre para ninguém refazer.

## Auditoria (o que já vale)

### Fase 1 (08/12) — feito

| Item | Evidência |
| --- | --- |
| Capa curta (concessionária, tipo, fase, interessado, rodovia; descrição opcional) | `src/views/NovaSolicitacao.tsx`. `clienteId: null` na criação. Campos longos (km, ART, cliente, classificação, porte) saíram da tela; o estado interno ainda existe e não é pedido. |
| Ficha única editável + PDF | `FichaAnalisePanel`, `gerarPdfFicha`. Abas Relatório PDF / Parecer / Checklist saíram de `RelatorioViewer`. Telemetria no `<details>`. Solicitação antiga monta ficha na abertura via `fichaInicial`. |
| Upload PDF no Ensinar a IA | `EnsinarIA.tsx`: PDF até 50 MB → `goldenCases/{uid}/…`, `storagePath`. Sem arquivo e sem URL o botão não adiciona. |
| Papel `leitura` | `PlatformRole`, select em Acessos, `podeEscrever`, CSS `.somente-leitura`, `firestore.rules` `platformPodeEscrever`, `assertPodeEscrever` nas callables de escrita. PAX continua **membro**. |
| Uma borda na senha | `Login.css` `.login-form .form-group .input-shell input` sem borda própria. `TrocarSenha` usa o mesmo shell. |
| Site `base-infra` | Hosting dual em `firebase.json`. Os dois endereços servem o `dist`. |
| Progresso do job | `analiseJobProcessor` grava `activeAnaliseJobId` no start; `analysisJobFinalizers` só limpa no terminal. Overlay assina o doc do job. |

### Fase 2 (08/12) — feito em parte

| Item | Evidência | Limite |
| --- | --- | --- |
| Seed de volumes PAC viabilidade (2), executivo (3), POC (3 pastas) | `src/config/volumesAnalise.ts` | Hardcoded por `tipoAnaliseId`. Não está no documento do tipo nem em Configurações. |
| Presença esperado / apresentado / ausente na criação | `NovaSolicitacao` + `presencaDoVolume` | Só na criação. `EditarSolicitacao` não tem essa UI. |
| Classificar pelo nome; recusar código de outro volume | `classificarArquivoSurod.ts` | Casa **palavras** (ART, memorial…), não o código SUROD da Portaria 12. O select de tipo **sempre** aparece, inclusive no acerto único. |
| Job por volume + job de compatibilização | `analiseEtapa`, `ModalReanalise`, `runCompatibilizacao`, prompt “analise somente {volume}”, PDFs filtrados por `volumeId` | Não há botão “Analisar este volume” / “Gerar ficha parcial” na ficha. O caminho é o modal de reanálise. Compatibilização **não** recebe `documentIndex`. |
| Ficha com seções, selo Parcial, PDF PARCIAL, gerar de novo por seção | `FichaAnalisePanel`, `fichaAnalise.ts` (functions), `gerarPdfFicha` | Parcial é flag automática depois do job do volume, não uma ação da analista. |
| Tipo sem volumes = fluxo da fase 1 | `volumesDoTipo` devolve `[]` | Ok. |

### Spec 10/12 (WhatsApp) — feito no código e publicado

| Item | Evidência |
| --- | --- |
| `authDomain` `base-infra.web.app` | `.env`, `.env.example`, bundle do Hosting. Login em https://base-infra.web.app mostra título Base Infra. |
| Convite `PASSWORD_RESET` (`sendOobCode`, continue `https://base-infra.web.app/login`) | `functions/src/services/conviteSenha.ts`. Create com `emailVerified: false`. Senha provisória só se `conviteEnviado` for falso. Órfão (Auth sem perfil) também convida. |
| `reenviarConvite`, `excluir` (não self, não `super_admin`), auditoria `acesso_excluido` | `platformMembros.ts` + `AdminAcessos.tsx` |
| `listasEfetivas` inclui `leitura` | `platformMembrosValidacao.ts` + teste |
| Rules + functions + hosting | Deploy 10/12/2026 no projeto `rerond-c747b` |

Conta **inativa** na criação não dispara convite (`input.ativo ? enviar…`). A spec de 10/12 não citou esse caso; manter: sem e-mail para conta desligada, senha provisória no retorno.

---

## Objetivo desta spec

Fechar o aceite da **fase 2** que o código só aproximou, e o pedaço da **10/12** que é console (não arquivo). Sem isso a Tainá ainda não analisa volume a volume como descreveu, e o e-mail do convite pode continuar com host Rerond.

## Fora desta spec

- Comprar domínio, renomear o project id, SMTP próprio, Midialand, modelo de IA, reescrever o hub Ensinar a IA.
- Transformar o cliente PAX em somente leitura.
- Apagar `parecerTecnico` / `checklistConformidade` do Firestore.
- Planilha complementar de códigos que o Renan ficou de reenviar: entra na **mesma** tabela da seção 1 quando chegar; até lá código ausente na extração da Portaria 12 fica sem classificação automática (já era a pendência da 08/12).

## Decisões

1. Volumes passam a viver no **tipo de análise** (Firestore), com seed inicial igual ao de `volumesAnalise.ts`. Configurações edita essa lista. O client e as functions leem o tipo, não um mapa hardcoded — o arquivo `volumesAnalise.ts` vira fallback só se o tipo ainda não tiver `volumes`.
2. A classificação usa uma tabela `codigo SUROD → nome → volume padrão`, extraída do Art. 8º da Portaria 12 (`ANTT_SUROD_12_2025`). Regex de palavra (`/art/`, `/memorial/`) fica só como **atalho** quando o nome não traz o código da tabela.
3. Select de tipo no arquivo: **some** no acerto único. Aparece no desconhecido, no ambíguo, e com opção “outro” / “A IA classifica”.
4. Depois da capa, o fluxo da solicitação (criar **e** editar) é por volume: enviar → presença → **Analisar este volume** → ler resultado → próximo volume → **Compatibilizar**. **Gerar ficha parcial** é botão, não só o selo depois do job.
5. Compatibilização recebe fichas/checklists dos volumes **e** trechos de `documentIndex` necessários para citar arquivo e página. Continua proibido repetir ausência já apontada num volume.
6. Templates e Action URL do Authentication são trabalho de **console**. Esta spec exige o registro no relatório; sem isso o aceite 10/12 item 2 permanece aberto.

---

## 1. Tabela SUROD e classificação

### O que falta

`classificarArquivoSurod.ts` hoje:

- `REGRAS` com regex em português (`ART`, `MEMORIAL`…).
- Códigos do seed (`REQUERIMENTO`, `GEOMETRICO`) não são os códigos da Portaria.
- Sem tabela `codigo → nome → volume padrão` ligada a `ANTT_SUROD_12_2025`.

### O que implementar

1. Extrair do PDF/anexo já referenciado em `normas.json` (`portaria-surod-12-2025.pdf`, Art. 8º) uma tabela versionada no repo, por exemplo `src/config/surodCodigos.ts` (e o mesmo em `functions/src/config/` ou import compartilhado). Campos: `codigo`, `nome`, `volumePadrao` (id de volume do tipo, ou nulo se o tipo não usa volumes).
2. `classificarArquivo` procura o **código** no nome (token alfanumérico da tabela). Um hit no volume alvo → tipo preenchido, sem select. Hit de outro volume → recusa como hoje. Zero ou mais de um hit no volume → select com as opções daquele volume + “outro”.
3. O atalho por palavra só corre se nenhum código da tabela aparecer no nome.
4. Depois do upload, a leitura do PDF (já no job do volume) grava apontamento de **codificação** quando nome × capa × conteúdo divergem (`PACV_CODIFICACAO`). Não bloqueia o upload. Não inventar um segundo classificador no cliente.

### Aceite

Arquivo `01-ART-….pdf` no Volume I de PAC viabilidade entra como ART, sem select. O mesmo arquivo no Volume II é recusado. `documento-final.pdf` pede o tipo. Código da tabela que não estiver no seed do volume cai em “outro volume” ou select, conforme o `volumePadrao`.

---

## 2. Volumes no tipo de análise (Configurações)

### O que falta

`TipoAnalise` não tem `volumes`. Configurações não edita volumes. Trocou o seed só no TS.

### O que implementar

1. Campo `volumes?: VolumeAnalise[]` no tipo (mesmo shape da spec 08/12 §2.1).
2. Seed / migração: gravar nos tipos `pac-viabilidade`, `pac-executivo`, `poc` a lista atual de `volumesAnalise.ts`.
3. Tela do tipo em Configurações: lista ordenável de volumes e `documentosEsperados` (código, nome, obrigatório).
4. `volumesDoTipo(tipo)` lê `tipo.volumes` se existir e tiver length > 0; senão o mapa estático (tipos antigos / “outro”).
5. Functions (`fichaAnalise.VOLUMES_ESPERADOS`, prompt de volume) usam a mesma fonte. Duplicar o fallback, não duas verdades.

### Aceite

Editar o Vol. II de PAC viabilidade em Configurações muda a lista de presença na próxima solicitação, sem outro deploy de regra.

---

## 3. Fluxo da solicitação por volume

### O que falta

A criação já mostra os volumes e deixa enviar só o Vol. I. Depois disso o produto **não** é o da spec:

- Não há “Analisar este volume” na própria solicitação.
- Não há “Gerar ficha parcial”.
- `EditarSolicitacao` não lista presença nem recebe arquivo por volume.
- A analista só chega no job de volume pelo **Modal de reanálise** (select de etapa). Quem aperta analisar sem perceber a etapa ainda cai no default Vol. I, o que é aceitável; quem espera um passo na ficha não acha.

### O que implementar

Na ficha / detalhe da solicitação (não no modal genérico como único caminho):

1. Lista de volumes em ordem, cada um com: esperado / apresentado / ausente; área de envio daquele volume; botão **Analisar este volume** (grava `analiseEtapa: { tipo: 'volume', volumeId, volumeNome }` e enfileira o job). Ausência obrigatória **não** desabilita o botão; vira apontamento no resultado.
2. Resultado daquele volume legível na ficha **antes** do upload do próximo.
3. Botão **Gerar ficha parcial** habilitado enquanto faltar volume ou compatibilização. Exporta PDF com rótulo **PARCIAL** e lista os volumes ainda sem análise. Não dispara job.
4. Com todos os volumes com ficha, **Compatibilizar** (etapa `compatibilizacao`).
5. Trocar o tipo na criação reconstrói a lista de volumes se ainda não houver arquivo (já acontece via `useMemo`). Se já houver arquivo, avisar e não misturar `volumeId` de outro catálogo.
6. `EditarSolicitacao` reutiliza o mesmo bloco de volumes (enviar + presença), para o segundo volume entrar depois da criação.

O modal de reanálise **permanece** para prompt/escopo; o select de etapa fica alinhado com a etapa da tela (não exige um segundo lugar para a Tainá descobrir o fluxo).

### Aceite (os mesmos da fase 2 da 08/12 que ainda falham)

- PAC Viabilidade abre dois volumes. Enviar só no primeiro não cobra documento do segundo.
- Analisar o volume 1 termina e pode ser lido antes do upload do volume 2.
- Ficha gerada no meio do caminho sai com o rótulo Parcial, por ação da analista ou após o job do volume.
- POC mostra as pastas do POC, diferentes dos dois volumes do PAC Viabilidade.

---

## 4. Compatibilização com índice

### O que falta

`runCompatibilizacao` manda só o texto dos apontamentos dos volumes. Spec 08/12 §2.5: fichas + checklists + trechos de `documentIndex` para citar arquivo e página.

### O que implementar

No job `compatibilizacao`, montar o prompt com:

1. `fichaAnalise.volumes[]` e `checklistConformidade` (ou o recorte do checklist daquele volume, se existir).
2. Trechos de `documentIndex` / `documentIndexSummary` limitados (arquivo + página), os mesmos que o processador já usa na análise cheia — teto de tokens explícito para não voltar a juntar todos os PDFs.
3. Instrução já existente: só conflito entre volumes; não repetir ausência.

Não juntar os PDFs dos volumes num único contexto (já é a regra do job de volume).

### Aceite

A seção Compatibilização cita arquivo/página quando aponta memorial × projeto. Ausência já marcada no Vol. I não reaparece como item novo.

---

## 5. Console Authentication (resto da 10/12)

Não é código. Sem isso o link do e-mail pode continuar em `rerond-c747b.firebaseapp.com`.

No console do projeto `rerond-c747b`:

1. Authentication → Settings → Authorized domains: manter `base-infra.web.app` e `base-infra.firebaseapp.com`.
2. Action URL / handler padrão: `https://base-infra.web.app/__/auth/action`.
3. Templates → redefinição de senha: nome do app **Baseinfra**.

Registrar o que foi alterado em `docs/RELATORIO-DOMINIO-CONVITE-EXCLUSAO-2026-12-10.md` (ou apêndice deste arquivo). O CLI **não** altera template; a tentativa via Identity Toolkit Admin API com ADC local falhou (quota project / permissão). Não improvisar API.

### Aceite

Criar um e-mail real (não o do administrador) resulta em mensagem com link em `base-infra.web.app`. Clicar define senha e entra. Isso fecha o aceite conjunto da 10/12 item 2, que o código sozinho não prova.

---

## Onde mexer

| Assunto | Lugar |
| --- | --- |
| Tabela SUROD | `src/config/surodCodigos.ts` (novo), `classificarArquivoSurod.ts` + teste |
| Volumes no tipo | `src/models/TipoAnalise.ts`, seed, tela de Configurações do tipo, `volumesDoTipo`, `functions/src/services/fichaAnalise.ts` |
| Fluxo por volume | `NovaSolicitacao.tsx` (esconder select no acerto único), detalhe/`EditarSolicitacao`/`FichaAnalisePanel` ou bloco novo, `iniciarAnaliseSolicitacao` |
| Compatibilização | `functions/src/services/fichaAnalise.ts` `runCompatibilizacao` |
| Console Auth | dashboard Firebase + relatório |

## Aceite conjunto desta spec

1. Fase 1 da 08/12 permanece como está (não regressar capa, ficha, leitura, host, progresso, upload no ensino).
2. Fase 2 passa nos bullets de aceite da 08/12 que hoje dependem do modal e do seed hardcoded.
3. E-mail de convite usa host Baseinfra (console + OOB já no código).
4. Relatório registra o que mudou no Authentication.

---

*Borderless / Baseinfra — 10/12/2026. Spec de gaps após a implementação das entregas de 08/12 e 10/12. Implementação só depois de aprovação.*
