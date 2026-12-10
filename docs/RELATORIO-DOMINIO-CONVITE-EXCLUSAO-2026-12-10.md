# Relatório — domínio Baseinfra, convite e gaps de 10/12

**Projeto:** `rerond-c747b`  
**URL oficial:** https://base-infra.web.app

## Console Authentication (adiado)

O CLI do Firebase **não** altera templates de e-mail nem a Action URL. **Nada foi mudado no console.** Isso não derruba login nem o restante do app: authorized domains já incluem `base-infra.web.app`; convite que falha cai no copiar senha / reenviar / excluir.

Quando for a hora, em [Authentication](https://console.firebase.google.com/project/rerond-c747b/authentication/emails):

1. Authorized domains: manter `base-infra.web.app` e `base-infra.firebaseapp.com`.
2. Action URL: `https://base-infra.web.app/__/auth/action`.
3. Template de redefinição de senha: nome do app **Baseinfra**.

O código já dispara `PASSWORD_RESET` com `continueUrl` `https://base-infra.web.app/login`. Sem o handler no host Baseinfra, o link do e-mail pode continuar no host Rerond.

## Código desta entrega (gaps 08/12 + 10/12)

- Tabela SUROD Art. 8º (`surodCodigos.ts`) e classificação pelo código no nome.
- Volumes no tipo de análise (seed + Configurações).
- Fluxo por volume na ficha e em Editar: enviar, analisar, ficha parcial, compatibilizar.
- Compatibilização usa `documentIndex` (arquivo/página) além das fichas.
