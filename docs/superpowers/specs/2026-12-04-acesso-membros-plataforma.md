# Acesso de membros à plataforma (admin + escopo)

**Data:** 04/12/2026  
**Objetivo:** Permitir que administradores criem contas com visibilidade por **módulo** e, na gestão, por **contrato** — caso inicial: estagiária com gestão completa de um contrato (ex. Consultoria PAX).

## Modelo

- Coleção Firestore `platformMembros/{uid}` (somente leitura no cliente; escrita via Cloud Function).
- Callable `adminPlatformMembro` (criar/listar/bootstrap).
- Usuários **sem** documento `platformMembros` = modo legado (acesso total, compatível com equipe atual).
- Perfil `membro`: lista `modulos[]` + `gestaoContratoIds[]`.
- Perfil `admin` / `super_admin`: todos os módulos; gestão em todos os contratos.

## UI

- `/admin/acessos` — formulário de convite, lista de usuários, seleção de módulos e contratos.
- Sidebar e rotas filtradas; entrada inicial redireciona membro restrito ao único contrato quando aplicável.

## Segurança

- Firestore rules: `platformModulo`, `platformGestaoContrato`, criação/exclusão de contrato só para elevado/legado.
- Conta de serviço (Admin SDK) apenas nas Functions — não no browser.

## Próximos passos (backlog)

- Escopo por aba dentro do contrato (se necessário).
- E-mail de redefinição de senha em vez de senha provisória na tela.
- Storage rules alinhadas ao escopo de contrato.
- Migrar todos os usuários atuais para `super_admin` e desligar modo legado.