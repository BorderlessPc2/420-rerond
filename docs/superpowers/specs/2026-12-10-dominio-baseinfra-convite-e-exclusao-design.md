# Domínio Baseinfra, convite por e-mail e exclusão de contas

**Data:** 10/12/2026  
**Origem:** WhatsApp do cliente (09/12/2026, 15:40) + o que a spec de 08/12 deixou de fora e o que o código ainda faz errado.  
**Continua:** `docs/superpowers/specs/2026-12-08-feedback-meet-analise-e-acesso-design.md`, `docs/superpowers/specs/2026-12-07-admin-acessos-criar-editar-design.md`, `docs/superpowers/specs/2026-12-04-acesso-membros-plataforma.md`  
**URL que o cliente deve receber:** https://base-infra.web.app  
**URL antiga que permanece no ar:** https://rerond-c747b.web.app  
**Projeto Firebase (não muda de nome):** `rerond-c747b`

## Auditoria do feedback × código

Os dois recados do WhatsApp descrevem o produto **como ele está hoje**, não um mal-entendido de tela.

### 1. “Ainda está como rerond no nome”

| O que o cliente vê | O que o código / o projeto fazem |
| --- | --- |
| O link que ele manda ainda parece Rerond. | O site `base-infra` existe e está publicado. O Hosting antigo `rerond-c747b.web.app` **continua no ar de propósito** (spec de 08/12, decisão 6). Quem abre o endereço velho vê Rerond no host. |
| O nome da plataforma no Auth / e-mail do Google. | `VITE_FIREBASE_AUTH_DOMAIN` padrão é `rerond-c747b.firebaseapp.com` (`.env.example`). Links de ação do Firebase (`/__/auth/action`) e o remetente `noreply@…firebaseapp.com` usam esse host. Não há `generatePasswordResetLink`, `sendPasswordResetEmail` nem `sendOobCode` no repositório. |
| Aba do navegador. | `index.html` já usa título **Base Infra** e favicon `/logo420.png`. Isso está no ar nos dois sites. Não é a causa do recado. |
| “Alterar o domínio para o nome da Baseinfra.” | Comprar domínio próprio (`baseinfra.com.br` etc.) estava **fora** da spec de 08/12. O Firebase **não permite** renomear o project id `rerond-c747b`. O nome público que dá para entregar agora é o site `base-infra.web.app`, já autorizado no Authentication. |

Conclusão: o pedido é válido. O que falta não é outro site Firebase; é **parar de usar o host Rerond no Auth e no convite**, e mandar só https://base-infra.web.app.

### 2. “Não está recebendo o e-mail de confirmação de senha… não deu certo e não consigo excluir as contas”

| O que o cliente espera | O que o código faz |
| --- | --- |
| A pessoa criada recebe um e-mail para criar o login. | Spec de 07/12, “Fora desta spec”: *“Envio de e-mail de redefinição. O projeto não tem provedor de e-mail. A entrega da senha provisória é o passo de copiar.”* `create` gera senha (`Rx…!`), devolve `senhaProvisoria` no JSON e mostra um passo **Copiar**. Nada dispara e-mail. |
| Confirmação de conta. | `createUser` / `updateUser` gravam `emailVerified: true`. O Firebase **não** manda e-mail de verificação. Quem espera “confirmação” não recebe nada. |
| Apagar a conta que falhou e tentar de novo. | Não existe ação `excluir` na callable nem botão Excluir em `/admin/acessos`. Só o checkbox **Conta ativa** (`disabled` no Auth). `deleteUser` só roda se o `set` do perfil falhar logo após um `createUser` novo. `checarEmail` devolve “Já existe uma conta com este e-mail” para Auth **mesmo inativo**. Recriar o mesmo e-mail é recusado. |

Conclusão: o pedido é válido. O fluxo de 07/12 (copiar senha, sem e-mail, sem exclusão) é o que está quebrando o envio ao cliente da Baseinfra.

### 3. O que a spec de 08/12 deixou de fora e ainda está fora

| Item | Estado em 10/12 |
| --- | --- |
| Publicar `firestore.rules`, `storage.rules` e Cloud Functions da branch `feat/feedback-meet-analise-acesso` | **Não publicado.** Hosting novo já está no ar. Papel somente leitura, ficha gravada pelo job, progresso que não fica em 88% e upload `goldenCases` **não valem em produção** até esse deploy. |
| E-mail de senha | Fora de propósito em 08/12. Entra nesta spec. |
| Comprar domínio / sair do Firebase | Continua fora. |
| Cliente PAX somente leitura | Continua **membro** e pode editar. |

### 4. Implementado incorreto (breve, comprovado no código)

`listasEfetivas` em `functions/src/platformMembros.ts` só trata `membro` como papel com escopo. No **update**, `leitura` cai no ramo de admin/super e **ignora** os módulos e contratos enviados, reusando as listas já gravadas (ou vazias). Na criação o `set` usa `input.modulos` direto, então o bug aparece ao editar uma conta somente leitura.

Não entra nesta spec: reabrir a ficha por volumes, o modelo de IA, o hub Ensinar a IA, Midialand.

## Objetivo

O Renan manda https://base-infra.web.app. A pessoa recebe um e-mail do Firebase para definir a senha, abre o app com esse host e entra. Se o convite falhar, o administrador apaga a conta e cria de novo o mesmo e-mail. A produção passa a rodar as regras e functions da entrega de 08/12.

## Fora desta spec

- Comprar domínio próprio, migrar o project id, sair do Firebase, migrar Firestore.
- Provedor SMTP próprio (SendGrid, etc.). O e-mail é o do Firebase Authentication.
- Transformar o cliente PAX em somente leitura.
- Reescrever o wizard Ensinar a IA, a ficha ou os volumes.
- Paginação da lista de acessos além de 200.
- Desligar o modo legado de quem já entra sem `platformMembros`.

## Decisões fechadas

1. A URL oficial do cliente é **https://base-infra.web.app**. `rerond-c747b.web.app` permanece no ar, não é o link que o Renan envia.
2. O project id `rerond-c747b` não muda. O `authDomain` da app web e o handler de ação do Auth passam a **`base-infra.web.app`**.
3. Criar conta dispara o e-mail de **definir senha** (OOB `PASSWORD_RESET` do Firebase), com continue URL em `https://base-infra.web.app`. A senha provisória deixa de ser o canal principal. O passo Copiar permanece só se o e-mail falhar, com texto honesto.
4. `emailVerified` na criação deixa de ser `true` à força. Quem definiu senha pelo link fica verificado.
5. A callable ganha `excluir`: apaga Auth e `platformMembros/{uid}`. A lista ganha Excluir com confirmação. Não apaga a própria sessão nem `super_admin`.
6. `leitura` no update usa as mesmas listas enviadas que `membro`.
7. Esta entrega publica hosting + rules + functions. Sem isso o restante da 08/12 continua morto em produção.

---

## 1. Nome público Baseinfra (sem domínio comprado)

### O que muda

- `VITE_FIREBASE_AUTH_DOMAIN=base-infra.web.app` no ambiente de build/deploy. O SDK do cliente (`src/lib/firebase.ts`) já lê essa variável.
- No console Authentication: authorized domains já incluem `base-infra.web.app` e `base-infra.firebaseapp.com`. Manter. **Action URL** / authorized domain padrão do handler = `base-infra.web.app`.
- Templates de e-mail do Authentication (redefinição de senha): nome do app **Baseinfra**, link de ação no host `base-infra.web.app`. Isso é configuração de console, não arquivo no repo. A implementação registra no relatório o que foi alterado no console.
- Login, troca de senha e handler `https://base-infra.web.app/__/auth/action` (Hosting já faz rewrite SPA; o caminho `/__/auth/*` o Firebase Hosting reserva para o handler — não criar rewrite que o engula).

### O que não muda

- `firebase.json` já publica os dois sites. Não apagar `rerond-c747b`.
- Bucket, project id, e-mails bootstrap (`borderlessrerond@gmail.com`) e chaves internas `rerond-*` de localStorage.

### Aceite

Abrir https://base-infra.web.app mostra Base Infra na aba. Um link de redefinição gerado no servidor contém `base-infra.web.app`, não `rerond-c747b`.

---

## 2. E-mail para criar o login

Substitui o trecho “sem provedor de e-mail” da spec de 07/12 **somente para o convite**. Troca obrigatória no primeiro acesso (`trocarSenha` + tela `/trocar-senha`) permanece para quem ainda entra com senha provisória antiga.

### `create`

1. Valida e cria Auth + documento como hoje.
2. Senha no Auth: gerada no servidor, **não** é o meio de entrega. O administrador não precisa copiá-la no caso feliz.
3. Depois do perfil gravado, a callable pede o OOB de redefinição (`PASSWORD_RESET`) para aquele e-mail, com:
   - `continueUrl`: `https://base-infra.web.app/login`
   - handler no authDomain `base-infra.web.app`
4. Resposta: `{ ok: true, uid, conviteEnviado: boolean, senhaProvisoria?: string }`.
   - `conviteEnviado: true` → o modal diz que o e-mail foi enviado, **sem** campo de senha.
   - `conviteEnviado: false` → o modal atual de copiar senha aparece, com o aviso “O e-mail não saiu. Copie a senha provisória.” A senha só existe nesse retorno.

Falha do e-mail **não** desfaz a conta. O administrador pode reenviar ou excluir.

`emailVerified` na criação: `false`. Depois que a pessoa conclui o fluxo do link, o Auth marca verificado.

Conta órfã (Auth existe, documento não): mesmo envio de convite depois de completar o perfil.

### `update` com senha nova **ou** ação `reenviarConvite`

Quando o administrador pede senha nova ou clica **Reenviar convite**, dispara o mesmo OOB. Não devolve a senha no `update`.

### Cliente (`/admin/acessos`)

- Depois de criar com `conviteEnviado: true`: título “Convite enviado”, texto “A pessoa recebe um e-mail para definir a senha e entrar em base-infra.web.app.” Botão Concluir.
- Lista: ação **Reenviar convite** (callable `reenviarConvite`, payload `{ uid }`). Só para conta existente. Confirmação simples, sem senha na tela.
- Textos do formulário: a dica deixa de dizer que o sistema “só gera senha para copiar”. Passa a dizer que a pessoa recebe e-mail, e que a senha digitada no formulário é opcional e só vale se o e-mail falhar.

### Limites

- Quota e spam do Firebase Auth. Sem fila própria.
- Sem HTML customizado além do que o console do Authentication permite.
- Sem e-mail de “conta inativa” nem de exclusão.

### Aceite

Criar um e-mail real (não o do administrador) resulta em mensagem na caixa com link em `base-infra.web.app`. Clicar o link permite definir senha e entrar. Se o envio falhar, o modal oferece a senha provisória e a conta pode ser excluída.

---

## 3. Excluir conta

### Callable `excluir`

Entrada: `{ uid: string }`. Exige `assertPodeGerirMembros`.

Recusas:

| Caso | Mensagem |
| --- | --- |
| `uid` vazio | Informe o usuário. |
| `uid` é o da sessão | Você não pode excluir a própria conta. |
| Alvo `super_admin` | Esta conta permanece como super administrador. |
| Auth e documento inexistentes | Usuário não encontrado. |

Efeito, nesta ordem:

1. `auth.deleteUser(uid)` se a conta Auth existir. `auth/user-not-found` não aborta se o documento ainda existir.
2. Apagar `platformMembros/{uid}` se existir.
3. Auditoria `acesso_excluido` (alvo, ator, sem senha). Falha de auditoria não recria a conta.

Não apaga gestão, solicitações nem golden cases. Histórico antigo pode citar o e-mail.

Depois da exclusão, `checarEmail` desse endereço devolve `existe: false`. Criar de novo é o mesmo fluxo da seção 2.

### UI

Na linha de `/admin/acessos`, ao lado de Editar: **Excluir**. Modal: nome, e-mail, “A conta some do Auth e desta lista. O mesmo e-mail pode ser convidado de novo.” Botões Cancelar e Excluir conta.

Sem botão na própria linha do usuário logado. Sem botão na linha `super_admin`.

Inativar (`ativo`) permanece para suspender sem apagar.

### Aceite

Excluir some da lista. Criar o mesmo e-mail outra vez envia convite. Tentar excluir a si mesmo ou um super_admin mostra a mensagem da tabela e não apaga.

---

## 4. Correção `leitura` no update

`listasEfetivas`: papéis com escopo são `membro` **e** `leitura`. Os dois gravam `modulos` e `gestaoContratoIds` do payload. Admin/super continuam reusando as listas já gravadas.

Teste em `platformMembros.validacao.test.ts` / teste da função de listas: update `leitura` com módulos A, B persiste A, B.

---

## 5. Publicar o que a 08/12 não publicou

No mesmo ciclo desta spec, no projeto `rerond-c747b`:

1. `firebase deploy --only firestore:rules,storage,functions`
2. `firebase deploy --only hosting` (os dois sites), com `VITE_FIREBASE_AUTH_DOMAIN=base-infra.web.app` no build.

Sem o passo 1, somente leitura, ficha do job, progresso e Storage `goldenCases` continuam só no código.

---

## Arquivos e console

| Superfície | Onde |
| --- | --- |
| authDomain | `.env` / env de CI, `.env.example`, build do Hosting |
| OOB / convite | `functions/src/platformMembros.ts`, cliente `platformMembroClient.ts`, modal `AdminAcessos.tsx` |
| Excluir | mesma callable, lista `AdminAcessos.tsx` |
| Listas leitura | `listasEfetivas` |
| Templates e action URL | Console Authentication (registrar no relatório) |
| Rules + functions + hosting | CLI Firebase |

## Aceite conjunto

1. O link enviado ao cliente é https://base-infra.web.app. Login funciona nesse host.
2. Conta nova gera e-mail com host Baseinfra. A pessoa define senha pelo link e entra.
3. Conta que não recebeu e-mail: reenviar, ou excluir e criar de novo o mesmo endereço.
4. Editar somente leitura não zera módulos/contratos.
5. Produção serve rules e functions da 08/12 além do Hosting.

---

*Borderless / Baseinfra — 10/12/2026. Spec a partir do WhatsApp de 09/12 e da auditoria do código. Implementação só depois de aprovação.*
