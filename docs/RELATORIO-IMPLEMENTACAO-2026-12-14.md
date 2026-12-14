# Relatório de implementação — 14/12/2026

Registro interno das três frentes entregues no `main` e contabilizadas como o bloco de trabalho deste ciclo: **acesso do convidado**, **abertura da plataforma e análise que não prende a tela**, e **cronograma de todos os contratos sem estourar a permissão**.

Produto: https://base-infra.web.app  
Projeto Firebase: `rerond-c747b`  
Branch: `main`  
Commit deste registro: preenchido no commit de documentação seguinte a este arquivo.

Este código está no repositório. **Hosting, Cloud Functions e regras ainda não foram republicados com esta entrega.** Quem abrir o site publicado continua na versão anterior até o próximo deploy.

---

## 1. Resumo executivo

| Frente | O que a pessoa passa a ver | Onde conferir | Depende de deploy |
|--------|----------------------------|---------------|-------------------|
| Conta convidada | Primeiro acesso pede nome e senha; depois há Meu perfil; na entrada há Esqueci minha senha | `/login`, primeiro acesso, `/perfil` | Hosting para a tela. Functions para gravar o nome e concluir o onboarding |
| Abertura e análise | Logo Baseinfra na carga; se a análise ficar 45s sem avanço, a lista volta e um aviso oferece continuar ou encerrar | Qualquer rota protegida; `/solicitacoes` | Hosting |
| Cronograma universal | Na home de Gestão de contratos, antes da lista, quatro semanas e uma faixa de atraso de todos os contratos visíveis | `/gestao-contratos` | Hosting. A correção de consulta já evita o erro de permissão; as regras em si não mudaram de comportamento |

Verificação local desta entrega: `npx tsc -p tsconfig.app.json --noEmit` sem erro; Vitest em `gestaoCronogramaUniversal.test.ts` e `analiseJobStale.test.ts` — 4 testes passando.

---

## 2. Frente 1 — a conta convidada se apresenta e recupera o acesso

### Problema

O convite criava a conta com senha provisória e a flag `trocarSenha`. No primeiro login a pessoa só trocava a senha. Não havia lugar para definir o nome, nem para alterá-lo depois, nem um caminho de “esqueci minha senha” para essas contas.

### O que a pessoa vê

1. **Entrada.** O cartão de login tem um e-mail, uma senha, o link **Esqueci minha senha** e o botão **Entrar**. O link abre o mesmo cartão em modo de recuperação: um e-mail, **Enviar link** e **Voltar ao login**. Se o Auth recusar a URL de retorno, o envio é repetido sem `actionCodeSettings`. Conta inexistente responde como sucesso, para não revelar quem está cadastrado.
2. **Primeiro acesso.** Título **Configure seu acesso**. Campos: nome, nova senha, confirmação. A senha nova substitui a provisória (8 a 128 caracteres). O nome vem preenchido quando o convite já trouxe um. **Salvar senha** grava senha e nome e tira a obrigação de troca. Conta inativa é recusada.
3. **Uso contínuo.** No menu, **Meu perfil** (`/perfil`): nome editável (**Salvar nome**), e-mail somente leitura, papel quando existe, e troca de senha com a senha atual (**Alterar senha**). A troca de senha já logado usa o SDK do Auth (`reauthenticateWithCredential` + `updatePassword`) e não passa pela Function.

O nome não é escrito direto no Firestore pelo navegador. A regra de `platformMembros` continua com escrita fechada. **Salvar nome** e o nome do primeiro acesso chamam `adminPlatformMembro`:

- `confirmarTrocaSenha` — antes de `assertPodeGerirMembros`, para qualquer autenticado com ficha. Atualiza senha e `displayName` no Auth, espelha o nome na ficha, zera `trocarSenha` e audita “Nome e senha definidos no primeiro acesso” quando o nome veio junto.
- `atualizarMeuPerfil` — mesmo portão. Valida o nome (obrigatório, no máximo 120 caracteres), atualiza o Auth e a ficha se ela existir e estiver ativa, audita `perfil_atualizado`.

### Como conferir

- Login: um campo de e-mail, um de senha, um link de esqueci, um Entrar. Sem segundo conjunto de campos.
- Esqueci: um e-mail, Enviar link, Voltar ao login.
- Onboarding: Nome, Nova senha, Confirmar senha, Salvar senha, Sair.
- Perfil: Salvar nome e Alterar senha são ações separadas, cada uma com os próprios campos.

Sem o deploy das Functions, a tela aparece depois do hosting, mas **Salvar nome** e o envio do onboarding falham na callable. A recuperação por e-mail e a troca de senha já logado dependem só do Auth e do hosting.

---

## 3. Frente 2 — a plataforma abre com a marca e a análise não finge que ainda carrega

### Splash

Não havia arte de marca em resolução maior em `docs`. A logo usada é `public/logo420.png` (524×160), exibida até 280px de largura.

A carga tem duas camadas que não se empilham:

- `index.html` desenha `#boot-splash` antes do JavaScript, para a primeira pintura já ter a logo.
- `SplashLoading` cobre sessão e checagem de senha obrigatória e remove `#boot-splash` na renderização, para não aparecerem duas logos. O `App` também remove o splash do HTML ao montar.

### Análise que para de avançar

Em Solicitações, uma análise sem mudança de estado, progresso, etapa ou heartbeat por **45 segundos** (ou já marcada como parada) deixa de parecer um carregamento infinito:

- o modal minimiza uma vez;
- o cartão e o botão passam a **Sem avanço recente** / **Sem avanço** (o botão continua desabilitado enquanto a execução existe);
- a barra perde o brilho e fica em âmbar;
- o aviso **A análise parou de avançar** entra no canto, só em `/solicitacoes`, com **Continuar na lista** e **Encerrar análise**;
- o painel de “travou” do modal fica oculto enquanto esse aviso está na tela, para não haver dois botões de encerrar.

O relógio não zera quando o objeto do job é recriado com a mesma assinatura. Mudança real de heartbeat zera o relógio, que é o comportamento esperado.

Os botões do aviso têm classe própria. O estilo global de Gestão, que pinta `button` de azul, não duplica o aviso em duas pílulas.

### Como conferir

- Recarregar qualquer rota: uma logo, o texto Carregando, a barra.
- Deixar uma análise sem avanço por 45s em `/solicitacoes`: a lista volta a ser usável e o aviso oferece continuar ou encerrar.

---

## 4. Frente 3 — um olhar nas próximas semanas de todos os contratos

### O que a pessoa vê

Em **Gestão de contratos**, antes da lista, o bloco **Próximas semanas**:

- faixa **Em atraso** para protocolo aberto com previsão vencida, ponto com previsão e sem `realizadoEm`, ou marco com data ISO vencida;
- quatro semanas a partir da segunda-feira da data de hoje;
- cada linha leva ao cronograma daquele contrato (`?semana=`) ou ao planejamento do ponto;
- no máximo cinco linhas visíveis por coluna, com “e mais N”.

É leitura. Não edita protocolo, ponto nem marco. O planejamento de um contrato continua dentro dele.

A home espera o perfil carregar. Administrador e acesso legado listam a coleção. Membro restrito lê só os contratos do próprio `gestaoContratoIds`, um `getDoc` por id. Itens do panorama vêm de consultas já filtradas por `contratoId`.

### Por que a permissão deixava de falhar

A regra `platformGestaoContrato` exige, para quem não é elevado, contrato ativo, módulo `gestao_contratos` e o id na lista da pessoa. Uma consulta sem filtro em `gestaoContratos`, `gestaoProtocolos` ou movimentos **não é um filtro**: o Firestore nega a lista inteira com *Missing or insufficient permissions*.

Dois pontos do cliente perguntavam `gestaoMovimentos` só por `protocoloId`. A regra não consegue provar o `contratoId` nesse filtro, então a leitura era negada para o membro restrito. Passaram a consultar `where contratoId == id` e filtrar o protocolo na memória. Não foi criado índice composto novo. `gestaoPontos` já tinha índice `contratoId` + `protocoloId` e continua assim.

`firestore.rules` ganhou um comentário explicando essa restrição. **A lógica da regra não mudou e as regras não foram publicadas.** A correção que evita o erro está nas consultas do cliente e entra com o hosting.

### Como conferir

- Conta com vários contratos: abrir `/gestao-contratos` e ver atraso e as quatro semanas antes de entrar em um contrato.
- Conta restrita a um contrato: a home lista só esse contrato e não dispara erro de permissão no console.
- Conta sem gestão: o bloco não inventa contrato fora da lista permitida.

---

## 5. Sete telas novas

Prints feitos no Vite local (`localhost:5173`), viewport 1440×900, em 14/12/2026. Não são o site publicado. O cronograma e o aviso usam dados de exemplo (ECO101 e PAX, “hoje” 14/12/2026, análise em 28%) para mostrar o componente real sem sessão de produção. Login, recuperação, onboarding e perfil são as telas do produto; nome e e-mail aparecem vazios porque não havia sessão no print.

### 01 — Splash

![Splash com a logo Baseinfra](prints-2026-12-14/01-splash.png)

### 02 — Entrada com Esqueci minha senha

![Login com um e-mail, uma senha, Esqueci minha senha e Entrar](prints-2026-12-14/02-login.png)

### 03 — Recuperação de senha

![Formulário de envio do link de redefinição](prints-2026-12-14/03-recuperar-senha.png)

### 04 — Primeiro acesso do convidado

![Configure seu acesso, com nome e senha](prints-2026-12-14/04-onboarding.png)

### 05 — Meu perfil

![Identificação e troca de senha](prints-2026-12-14/05-meu-perfil.png)

### 06 — Próximas semanas

![Cronograma universal com atraso e quatro semanas](prints-2026-12-14/06-cronograma-universal.png)

### 07 — Aviso de análise sem avanço

![Toast Continuar na lista e Encerrar análise](prints-2026-12-14/07-aviso-analise.png)

Conferência visual destes prints: nenhum campo de login, onboarding ou perfil aparece duplicado. O aviso tem dois botões distintos. O cronograma usa links, não uma segunda fileira de botões azuis.

---

## 6. O que este registro não cobre

O trabalho de 13/12 (busca, ordenação, conta inativa, skeletons, módulos lazy, pool de análise, índices) está no branch `feat/feedback-meet-analise-acesso`, já enviado. Não faz parte deste commit do `main`.

Também fica de fora até um deploy explícito:

- hosting dos dois sites (`rerond-c747b` e `base-infra`);
- Functions `adminPlatformMembro` com `atualizarMeuPerfil` e o nome no `confirmarTrocaSenha`;
- republicação de `firestore.rules` (desnecessária para a correção de consulta; o arquivo só documenta a regra que já vale).

---

## 7. Arquivos principais

```
functions/src/platformMembros.ts
functions/src/platformMembrosValidacao.ts
functions/src/platformMembros.validacao.test.ts
src/services/platformMembroClient.ts
src/services/auth/authService.ts
src/views/Login.tsx
src/views/Login.css
src/views/TrocarSenha.tsx
src/views/MeuPerfil.tsx
src/views/MeuPerfil.css
src/components/Layout.tsx
src/components/Layout.css
src/components/loading/SplashLoading.tsx
src/components/loading/SplashLoading.css
src/components/solicitacao/SolicitacaoAnaliseToast.tsx
src/components/solicitacao/SolicitacaoAnaliseToast.css
src/components/AnaliseProgressOverlay.tsx
src/context/AnaliseJobProvider.tsx
src/utils/analiseJobStale.ts
src/views/Solicitacoes.tsx
src/services/gestaoCronogramaUniversal.ts
src/services/gestaoCronogramaUniversal.test.ts
src/components/gestao/GestaoCronogramaUniversal.tsx
src/views/GestaoContratos.tsx
src/views/GestaoContratos.css
src/services/gestaoContratos.ts
index.html
firestore.rules
docs/prints-2026-12-14/
```

---

## 8. Git e publicação

| Ação | Detalhe |
|------|---------|
| Branch | `main` |
| Commit de produto | ver o commit de documentação que cita o hash |
| Push | `origin/main` |
| Hosting desta entrega | não publicado |
| Functions desta entrega | não publicadas |
| Regras | comentário apenas; não publicadas |

Para a pessoa ver as telas em https://base-infra.web.app é preciso `npm run firebase:deploy:hosting`. Para o nome do onboarding e do perfil gravarem, é preciso publicar `adminPlatformMembro`.

---

*Registro interno Borderless / Baseinfra — 14/12/2026. Três frentes, sete telas, código no `main`, site publicado ainda na versão anterior.*
