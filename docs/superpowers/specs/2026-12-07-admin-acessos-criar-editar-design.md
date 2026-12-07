# Criar e editar acesso de membros

**Data:** 07/12/2026  
**Substitui o comportamento de:** `upsert` em `adminPlatformMembro` e o formulário único de `/admin/acessos`  
**Spec anterior:** `docs/superpowers/specs/2026-12-04-acesso-membros-plataforma.md` (modelo de módulos e contratos permanece)

## Objetivo

Separar criação e edição de conta. Criar só e-mail novo, editar só pelo `uid`, gravar o perfil no mesmo passo do Auth, validar o formulário antes de enviar, entregar a senha provisória num passo final com cópia, e obrigar a pessoa a definir outra senha no primeiro acesso. A lista passa a mostrar rótulo de perfil, conta inativa e ordem estável.

## Fora desta spec

- Envio de e-mail de redefinição. O projeto não tem provedor de e-mail. A entrega da senha provisória é o passo de copiar; a troca acontece dentro do sistema.
- Desligar o modo legado de quem **já** entrou sem documento `platformMembros`. Esta spec impede conta **nova** de ficar nesse estado.
- Paginação além do limite atual de 200 membros.
- Conferir se cada `gestaoContratoIds` existe na coleção de contratos.
- Escopo por aba dentro do contrato.
- A tela de preview `/ui/register` (não grava no Firebase).

## Decisões fechadas

1. A callable deixa de aceitar `upsert`. Criar e editar são ações diferentes.
2. Senha provisória com menos de 8 caracteres é recusada. Vazio na criação gera senha no servidor. Vazio na edição não mexe na senha.
3. Troca obrigatória no primeiro acesso, campo `trocarSenha` no documento do membro. Sem claim extra e sem e-mail.
4. Promover a `admin` não apaga `modulos` nem `gestaoContratoIds` já gravados. O papel é que libera tudo. Rebaixar para `membro` reaproveita essas listas e volta a exigir módulo e, se Gestão estiver marcada, contrato.
5. `super_admin` não entra no select. Na edição, o papel aparece só leitura e o salvamento não rebaixa essa conta.

## Ações da callable `adminPlatformMembro`

Permanecem `bootstrapSelf`, `list` e `detalhe`, com a mesma permissão de hoje (`assertPodeGerirMembros`).

| Ação | Quem chama | Efeito |
| --- | --- | --- |
| `checarEmail` | formulário, no blur do e-mail | Só consulta. Não grava. |
| `create` | Nova conta | Cria Auth + documento, ou só completa perfil órfão. |
| `update` | Editar | Atualiza a conta do `uid`. |
| `confirmarTrocaSenha` | a própria pessoa logada | Grava a senha nova e desliga `trocarSenha`. |
| `upsert` | ninguém | `invalid-argument`: "Ação inválida." |

`checarEmail`, `create` e `update` exigem poder gerir membros. `confirmarTrocaSenha` exige só autenticação e atua no `uid` da sessão.

### `checarEmail`

Entrada: `{ email: string, ignorarUid?: string }`.

Saída: `{ existe: boolean }`.

`existe` é verdadeiro quando o Auth tem esse e-mail numa conta cujo `uid` é diferente de `ignorarUid`. E-mail da própria conta em edição devolve `existe: false`. Não devolve nome nem uid de terceiro.

### `create`

Entrada, sem `uid`:

```ts
{
  email: string
  displayName: string
  role: 'admin' | 'membro'
  modulos: string[]
  gestaoContratoIds: string[]
  ativo: boolean
  password?: string
}
```

`role: 'super_admin'` continua proibido fora do bootstrap.

Saída: `{ ok: true, uid: string, senhaProvisoria: string, created: true }`.

`senhaProvisoria` é a senha gerada ou a que o administrador digitou. A resposta só existe neste retorno. Não entra em `platformAuditoria` nem fica no documento.

### `update`

Entrada:

```ts
{
  uid: string
  email: string
  displayName: string
  role: 'admin' | 'membro' | 'super_admin'
  modulos: string[]
  gestaoContratoIds: string[]
  ativo: boolean
  password?: string
}
```

Saída: `{ ok: true, uid: string, senhaDefinida: boolean }`. Nunca devolve a senha.

`senhaDefinida` é verdadeiro só quando `password` veio preenchida. Nesse caso o servidor também liga `trocarSenha: true`.

### `confirmarTrocaSenha`

Entrada: `{ password: string }`. A senha nova tem no mínimo 8 caracteres. O servidor faz `updateUser` na conta da sessão, grava `trocarSenha: false` e registra auditoria `senha_trocada` sem a senha. Outra pessoa, mesmo administradora, não chama esta ação para terceiros.

## Regras de validação (cliente e servidor)

As mesmas regras nos dois lados. O servidor é a barreira. O cliente impede o envio e mostra o texto no campo.

E-mail, depois de `trim` e minúsculas, casa com `^[^\s@]+@[^\s@]+\.[^\s@]+$`. Nome obrigatório, no máximo 120 caracteres. Senha informada: 8 a 128 caracteres, sem cortar silenciosamente.

Papel `membro`:

- Pelo menos um módulo de `MODULOS_VALIDOS` (o mesmo conjunto de hoje, sem `admin_acessos`).
- Se `gestao_contratos` está na lista, pelo menos um id em `gestaoContratoIds` (máximo 80, sem duplicata).

Papel `admin` na **criação**: `modulos` e `gestaoContratoIds` gravados vazios. Acesso vem do papel.

Papel `admin` ou `super_admin` na **edição**: o servidor ignora as listas enviadas e mantém as que já estão no documento. Assim uma promoção não apaga o recorte anterior.

Textos de erro, literais:

| Caso | Mensagem |
| --- | --- |
| E-mail inválido | E-mail inválido. |
| E-mail de outra conta | Já existe uma conta com este e-mail. |
| Nome vazio | Informe o nome. |
| Senha curta ou longa demais | A senha precisa ter entre 8 e 128 caracteres. |
| Membro sem módulo | Selecione pelo menos um módulo. |
| Gestão sem contrato | Selecione pelo menos um contrato para a gestão. |
| Gestão marcada e zero contratos no sistema | Não há contratos cadastrados. Cadastre um contrato ou desmarque Gestão de contratos. |
| `uid` ausente na edição | Informe o usuário. |
| Auth sem esse `uid` | Usuário não encontrado. |
| Tentativa de rebaixar `super_admin` | Esta conta permanece como super administrador. |

## Criação

1. Validar o payload.
2. `getUserByEmail`.
3. Se a conta existe **e** o documento `platformMembros/{uid}` existe: `already-exists` com "Já existe uma conta com este e-mail." Não altera papel, módulos nem senha.
4. Se a conta existe **e** o documento não existe: não cria outro Auth. Grava o perfil nesse `uid` e aplica `disabled` conforme `ativo`. A senha dessa conta passa a ser a informada ou, se veio em branco, uma senha gerada agora. O retorno inclui essa senha provisória. Isso fecha o buraco de legado dessa conta órfã sem alterar quem já tem perfil, e o administrador sempre recebe uma senha que consegue entregar.
5. Se a conta não existe: `createUser` com e-mail, nome, senha (gerada ou informada), `emailVerified: true` e `disabled: !ativo`.
6. Em seguida `set` do documento. Se o `set` falhar, `deleteUser` nessa conta recém-criada e responder `internal`: "Não foi possível concluir o cadastro. A conta não foi criada." Se o `deleteUser` também falhar, a mensagem passa a ser "A conta ficou sem perfil. Tente criar de novo com o mesmo e-mail." O retry cai no passo 4.
7. Conta que já existia (passo 4) não é apagada se o `set` falhar.
8. Depois do documento: claims (`platformRole`, `platformAccess`), `trocarSenha: true`, `criadoEm` e `criadoPor` só nesse insert. Falha de auditoria não desfaz a conta; a função ainda devolve `ok`.

Senha gerada: `Rx` + `randomBytes(9).toString('base64url')` + `!` (já tem mais de 8 caracteres).

Conta nova inativa já nasce `disabled: true` no Auth. Não há sessão para revogar.

## Edição

O formulário envia o `uid` da linha. O e-mail pode mudar e continua sendo a **mesma** conta.

1. Carregar Auth e documento por `uid`. Sem usuário no Auth: "Usuário não encontrado."
2. Se o documento atual é `super_admin` e o payload pede outro papel: recusar o update inteiro com "Esta conta permanece como super administrador." Nada é gravado. O formulário, nesse caso, não oferece outro papel: envia `super_admin` de volta, e nome, e-mail, ativo e senha seguem o fluxo normal.
3. Se o e-mail normalizado mudou: `getUserByEmail` no novo. Outro `uid` → "Já existe uma conta com este e-mail." Nenhum campo é gravado. O mesmo `uid` segue.
4. `updateUser` com nome, e-mail (se mudou), `disabled: !ativo` e senha só quando `password` veio preenchida. `emailVerified` permanece `true` (não há confirmação por e-mail).
5. Se `ativo` passou de verdadeiro para falso: `revokeRefreshTokens` depois do `updateUser`.
6. `set` com merge. `criadoPor` e `criadoEm` não entram no update. `atualizadoEm` entra.
7. Claims alinhadas ao papel efetivo. Auditoria `acesso_atualizado` com antes/depois, sem senha.

Troca de e-mail que collide não cria documento novo nem reaproveita a outra pessoa.

## Troca obrigatória de senha

O documento ganha `trocarSenha?: boolean`. Ausente ou `false` = fluxo normal.

Ligado em:

- toda criação bem-sucedida, inclusive o reparo de conta órfã;
- edição em que o administrador definiu senha nova.

Desligado só por `confirmarTrocaSenha`.

Dentro de `ProtectedRoute` + `PlatformMemberProvider`, se `membro.trocarSenha === true`, a árvore autenticada renderiza a tela `/trocar-senha` no lugar do `Layout`. A pessoa não abre módulos, gestão nem admin enquanto o flag estiver ligado. A rota não usa o menu.

A tela pede a senha nova e a confirmação. As duas precisam coincidir e ter de 8 a 128 caracteres. Sucesso chama `confirmarTrocaSenha`, espera o snapshot do membro zerar o flag e segue para `rotaInicialMembro`. Erro fica na própria tela.

Quem está inativo no Auth nem chega a logar. O flag não substitui `disabled`.

## Formulário em `/admin/acessos`

Um modal, dois modos.

**Nova conta.** E-mail editável. No blur, `checarEmail` sem `ignorarUid`. Se `existe`, o campo mostra "Já existe uma conta com este e-mail." e o submit fica desabilitado. Dica da senha: "Opcional. Em branco, o sistema gera uma senha provisória de pelo menos 8 caracteres." Placeholder do campo: "Mínimo de 8 caracteres".

**Editar.** Título "Editar acesso". E-mail editável, com a dica "Trocar o e-mail atualiza esta mesma conta." Blur chama `checarEmail` com `ignorarUid` igual ao `uid` em edição. Dica da senha: "Em branco, a senha atual permanece. Se preencher, a pessoa terá de definir outra no próximo acesso."

Papel `super_admin`: texto "Super administrador", sem `<select>`. Os demais papéis usam o select atual (Membro, Administrador).

Membro vê módulos e, com Gestão marcada, contratos. Administrador vê o texto "Administrador enxerga todos os módulos e contratos." e não vê os checkboxes. O estado local dos checkboxes não é zerado ao alternar o select, para um rebaixamento no mesmo formulário ainda mostrar a seleção.

O `<h2>` interno some. O título acessível é o do `ModalGestao`. `initialFocus` passa a `"content"` (primeiro campo, o e-mail).

Botões do formulário, nos dois modos: "Cancelar" e "Salvar" (rótulos "Salvar acesso" / "Salvar alterações"). Cancelar, Escape, clique no fundo e o X seguem a regra de rascunho abaixo.

Validação de módulo, contrato e senha aparece junto ao bloco correspondente (`role="alert"`), antes do envio. Erro vindo da callable usa a mensagem do `HttpsError`, nunca o texto cru `INTERNAL` e nunca o fallback de análise de solicitação.

### Rascunho

Ao abrir, guardar o JSON do formulário inicial (vazio na criação, dados da linha na edição, senha sempre `''`).

Há rascunho quando o JSON atual difere do inicial. Fechar com rascunho não fecha: o mesmo diálogo troca o corpo por "Descartar alterações?" com "Continuar editando" e "Descartar". Descartar fecha e limpa. Sem rascunho, fecha direto.

O passo da senha provisória não é rascunho.

### Passo final da senha

Depois de `create` com sucesso, o modal não fecha e o aviso verde da página **não** recebe a senha.

O diálogo passa a:

- título "Conta criada";
- descrição "Copie a senha provisória. Ela só aparece agora. No primeiro acesso a pessoa define uma nova.";
- campo somente leitura com a senha em texto visível. Na criação, o valor é o `senhaProvisoria` da resposta (pode ter sido gerada no servidor). Na edição, é a senha que o administrador acabou de digitar. A resposta de `update` não traz senha;
- botão "Copiar", que escreve no clipboard e, por 2 segundos, muda o rótulo para "Copiado". Se o clipboard falhar, o campo permanece selecionável;
- botão "Concluir", que zera a senha do estado, fecha o modal e recarrega a lista.

Na página, depois de concluir, o status é só "Conta criada." sem o segredo.

Edição sem senha nova: fecha o modal e mostra "Acesso atualizado." Edição com senha nova: o mesmo passo final, título "Senha redefinida", e `trocarSenha` ligado. Concluir mostra "Acesso atualizado." sem repetir a senha na página.

## Lista

Depois do filtro de busca, ordenar assim: contas ativas primeiro; dentro do grupo, `displayName` com `localeCompare(..., 'pt-BR', { sensitivity: 'base' })`.

Coluna de perfil usa rótulo, não o id:

| `role` | Rótulo |
| --- | --- |
| `membro` | Membro |
| `admin` | Administrador |
| `super_admin` | Super administrador |

Conta com `ativo === false` mostra o selo "Inativa" ao lado do nome. A busca continua por nome, e-mail e id do papel (para achar "admin"), e também pelo rótulo.

O teto de `list` permanece 200. Sem paginação nesta entrega.

## Modelo

`platformMembros/{uid}` ganha apenas `trocarSenha: boolean`. O restante dos campos não muda. Cliente não escreve a coleção (regra `allow write: if false` permanece).

Auditoria nova: `senha_trocada`, resumo "Senha definida no primeiro acesso" ou, quando a ação vier de uma edição administrativa, isso continua em `acesso_atualizado` sem o valor da senha. `confirmarTrocaSenha` grava `senha_trocada`.

## Erros de Auth

O handler traduz falha do Admin SDK para `HttpsError` antes de sair:

| Código Admin | Callable |
| --- | --- |
| `auth/email-already-exists` | `already-exists` + "Já existe uma conta com este e-mail." |
| `auth/invalid-email` | `invalid-argument` + "E-mail inválido." |
| `auth/weak-password` | `invalid-argument` + "A senha precisa ter entre 8 e 128 caracteres." |
| `auth/user-not-found` | `not-found` + "Usuário não encontrado." |

Qualquer outra falha inesperada: `internal` com "Não foi possível salvar o acesso." A tela mostra essa frase, não `INTERNAL`.

## Arquivos

- `functions/src/platformMembros.ts` — ações, compensação, flag, tradução de erro. Extrair validação pura (e-mail, senha, módulos, contratos, papel) para funções testáveis sem Firebase.
- `functions/src/platformMembros.validacao.test.ts` — testes dessas funções.
- `src/services/platformMembroClient.ts` — `checarEmail`, `criarPlatformMembro`, `atualizarPlatformMembro`, `confirmarTrocaSenha`. Remover o uso de `upsert`.
- `src/config/platformAcesso.ts` — `trocarSenha?` em `PlatformMembro` e mapa de rótulos.
- `src/views/AdminAcessos.tsx` e `AdminAcessos.css` — modos, validação, passo da senha, rascunho, lista.
- `src/views/adminAcessosForm.ts` — validação de formulário, rótulo, ordenação e detecção de rascunho, sem React, para teste.
- `src/views/adminAcessosForm.test.ts`
- `src/views/TrocarSenha.tsx` — tela bloqueante.
- `src/App.tsx` — quando `trocarSenha` está ligado, essa tela substitui o `Layout`.

## Aceite

1. Nova conta com e-mail já perfilado não altera a conta existente e mostra "Já existe uma conta com este e-mail."
2. Nova conta inativa não autentica (`disabled` no Auth).
3. Falha ao gravar `platformMembros` depois de um `createUser` novo não deixa usuário órfão com acesso legado: ou o Auth é apagado, ou um segundo create com o mesmo e-mail só completa o perfil.
4. Editar e mudar o e-mail para um livre atualiza o mesmo `uid`. Mudar para um e-mail de outra pessoa não grava nada.
5. Membro sem módulo, ou com Gestão e sem contrato, não sai do formulário. Administrador cria sem esses campos.
6. Senha com 7 caracteres não envia. Senha em branco na criação chega ao passo "Conta criada" com copiar, e a página não exibe a senha.
7. Primeiro login com essa senha cai em `/trocar-senha` e, depois de confirmar, abre a rota inicial do perfil. A senha antiga deixa de valer.
8. Fechar o modal com campo alterado pede descarte. Fechar sem alteração fecha direto. O foco inicial é o e-mail.
9. A lista mostra "Membro" / "Administrador" / "Super administrador", selo "Inativa", ativos antes dos inativos, e nome em ordem pt-BR.
10. `criadoPor` de uma conta não muda numa edição posterior.
