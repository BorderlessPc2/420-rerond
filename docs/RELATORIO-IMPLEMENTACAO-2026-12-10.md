# Relatório de implementação — 10/12/2026

Documento interno do que entrou no produto hoje, a partir do WhatsApp (domínio / e-mail / excluir) e da auditoria das duas fases da spec de 08/12. Specs: `docs/superpowers/specs/2026-12-10-dominio-baseinfra-convite-e-exclusao-design.md` e `docs/superpowers/specs/2026-12-10-gaps-fases-meet-e-convite-design.md`.

**URL oficial:** https://base-infra.web.app  
**URL antiga (continua no ar):** https://rerond-c747b.web.app  
**Projeto Firebase:** `rerond-c747b`  
**Branch:** `feat/feedback-meet-analise-acesso`

---

## O que o cliente pedia e o que o produto faz agora

| Recado | Antes de hoje | Depois |
| --- | --- | --- |
| O link ainda parece Rerond | Site `base-infra` existia, mas o Auth e o bundle usavam `rerond-c747b.firebaseapp.com`. | O app publicado usa `authDomain` `base-infra.web.app`. O Renan manda https://base-infra.web.app. |
| Não chega e-mail para criar senha | Criar conta só mostrava senha para copiar. Nada disparava e-mail. `emailVerified` vinha `true`. | Criar conta pede ao Firebase o e-mail de definir senha. Modal **Convite enviado**. Se o e-mail falhar, volta o copiar senha. Dá para **Reenviar convite**. |
| Não dá para excluir a conta que falhou | Só inativar. O mesmo e-mail não podia ser criado de novo. | **Excluir** apaga Auth + perfil. O mesmo e-mail pode ser convidado de novo. Não apaga a própria sessão nem super admin. |

A fase 1 de 08/12 (capa, ficha, leitura, host, progresso, upload no Ensinar) já estava no código; hoje as **rules, functions e hosting** dela passaram a valer em produção também.

---

## Entregas de código

### Acessos e convite

- Callable `adminPlatformMembro`: `create` com `emailVerified: false`, OOB `PASSWORD_RESET` (`functions/src/services/conviteSenha.ts`, continue `https://base-infra.web.app/login`), `reenviarConvite`, `excluir`.
- Edição de **somente leitura** grava os módulos/contratos do formulário (`listasEfetivas`).
- `/admin/acessos`: convite, reenviar, excluir com confirmação.

### Análise por volumes (o que a fase 2 ainda não tinha na tela)

- Tabela SUROD Art. 8º (`src/config/surodCodigos.ts`). Código no nome preenche o tipo e some o select; código de outro volume é recusado.
- Volumes no tipo de análise (seed + tela em Configurações).
- Na ficha e em Editar: enviar por volume, **Analisar este volume**, **Gerar ficha parcial**, **Compatibilizar**.
- Compatibilização usa fichas, checklist e trechos do índice (arquivo/página).

### Produção

No projeto `rerond-c747b`, no mesmo dia:

1. `firestore.rules`, `storage.rules`, Cloud Functions  
2. Hosting dos dois sites, build com `VITE_FIREBASE_AUTH_DOMAIN=base-infra.web.app`

Login em https://base-infra.web.app abre com título **Base Infra**.

---

## Console Authentication — adiado de propósito

**Não foi alterado hoje.** Templates de e-mail e Action URL continuam os do Firebase até o Lorenzo mudar no console.

Isso **não quebra** o projeto:

- Login, Firestore, Storage, functions, ficha, volumes e exclusão de conta não passam pelo template de e-mail.
- `base-infra.web.app` já está nos authorized domains. O SDK usa esse host; a sessão funciona sem mudar o template.
- Se o envio do convite falhar, a conta **não** é desfeita: o administrador copia a senha provisória, reenvia o convite ou exclui e cria de novo.
- Quando o e-mail sair com o handler antigo (`*.firebaseapp.com`), a pessoa ainda define a senha no Firebase; o `continueUrl` aponta para `/login` em base-infra. Depois de entrar, o app é o de sempre.

O que fica pendente, só de branding do e-mail: em Authentication → Templates, nome **Baseinfra** e handler `https://base-infra.web.app/__/auth/action`. Passo registrado em `docs/RELATORIO-DOMINIO-CONVITE-EXCLUSAO-2026-12-10.md`. Fazer quando der; até lá o produto segue no ar.

---

## Fora desta entrega (igual às specs)

- Comprar domínio, renomear o project id, SMTP próprio.
- Cliente PAX como somente leitura (continua membro e pode editar).
- Troca de modelo de IA, hub Ensinar, Midialand / resto do meet depois dos 30 minutos.

---

## Como conferir

1. Abrir https://base-infra.web.app — aba Base Infra, login.
2. Acessos: criar conta (modal de convite), reenviar, excluir uma conta de teste (não a própria).
3. Nova solicitação PAC Viabilidade: dois volumes; arquivo com ART no nome no Vol. I sem select; o mesmo no Vol. II recusado.
4. Na ficha: analisar um volume, gerar parcial, só então compatibilizar.
5. Configurações → tipo PAC Viabilidade: volumes editáveis.

---

*Borderless / Baseinfra — 10/12/2026.*
