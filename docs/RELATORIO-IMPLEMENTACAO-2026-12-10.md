# Relatório de implementação — 10/12/2026

O que o produto passou a fazer neste dia, no site **https://base-infra.web.app** (projeto Firebase `rerond-c747b`, branch `feat/feedback-meet-analise-acesso`, commit `455ac7d`). A URL antiga `https://rerond-c747b.web.app` continua no ar com o mesmo app.

Specs: `docs/superpowers/specs/2026-12-10-dominio-baseinfra-convite-e-exclusao-design.md` e `docs/superpowers/specs/2026-12-10-gaps-fases-meet-e-convite-design.md`.

---

## Pedido (WhatsApp) × produto

| Pedido | Situação |
| --- | --- |
| O endereço ainda parece Rerond | Login e Auth usam `base-infra.web.app`. Título da aba: **Base Infra**. |
| Não chega e-mail para criar senha | Criar conta dispara e-mail de definir senha. Tela **Convite enviado**. Se o e-mail falhar, o admin copia a senha e pode **Reenviar convite**. |
| Não dá para apagar a conta que falhou | **Excluir** remove Auth e o perfil. O mesmo e-mail pode ser convidado de novo. Não apaga a própria conta nem super administrador. |
| Libero um contrato e ele não aparece / *Missing or insufficient permissions* | Quem só vê contratos marcados não pode listar a coleção inteira. A lista agora busca só esses IDs. Com um contrato, abre direto nele. |
| Não consigo excluir um ponto | Não havia exclusão na tela. Em **Pontos**: abrir o ponto → **Excluir ponto**, ou marcar vários → **Excluir selecionados**. |

A fase 1 do meet de 08/12 (capa da solicitação, ficha, papel somente leitura, progresso do job, upload no Ensinar, site Baseinfra) já estava no código; neste dia isso e a fase 2 (volumes) foram publicados juntos.

---

## O que entrou na tela

**Acessos** (`/admin/acessos`): convite, reenviar, excluir com confirmação. Somente leitura grava os módulos e contratos marcados no formulário.

**Análise por volume:** tipos **Projeto de Acesso** (viabilidade e executivo) e ocupação (POC), com volumes no cadastro (Configurações). PAC neste produto é Projeto de Acesso à rodovia — não tem relação com saúde. Código SUROD no nome do arquivo preenche o tipo documental e esconde o select; código de outro volume é recusado. Na ficha e em Editar: enviar por volume, analisar aquele volume, gerar ficha parcial, depois compatibilizar (fichas + trechos do índice).

---

## O que não ficou no primeiro publish (e já foi corrigido)

Dois problemas apareceram na hora de mostrar o cliente — o relatório original os omitia ou descrevia como se já funcionassem:

1. **Excluir não aparecia no site.** A function existia, mas o hosting tinha um `dist` antigo, sem o botão. Foi feito build de novo e republicado o hosting. Também há **Excluir conta** dentro de Editar. Hard refresh em `/admin/acessos`.
2. **Reanalisar com IA falhava** se já havia outra análise na fila: o Firestore recusa `serverTimestamp()` dentro de array (`items.0.enqueuedAt`). A fila agora grava data normal. Functions republicadas. Dá para reanalisar de novo na mesma solicitação.
3. **Contrato liberado não aparecia.** A tela pedia todos os contratos; a regra recusava quem só tem um (ou alguns). Lista por ID + abertura automática quando há um só. Hosting republicado.
4. **Ponto não dava para excluir.** Faltava o botão (a regra já permitia). Painel do ponto e exclusão em lote na lista. Hosting republicado.

---

## Console Authentication — ainda não feito

Templates de e-mail e Action URL **não** foram alterados. Isso não derruba login nem o restante do app (`base-infra.web.app` já está nos authorized domains). Se o convite falhar, o admin copia senha, reenvia ou exclui.

Quando for a hora: Authentication → Templates, nome **Baseinfra**, Action URL `https://base-infra.web.app/__/auth/action`. Detalhe em `docs/RELATORIO-DOMINIO-CONVITE-EXCLUSAO-2026-12-10.md`.

---

## Fora desta entrega

Domínio pago, renomear o project id, SMTP próprio, PAX como somente leitura (continua membro), troca de modelo de IA, hub Ensinar, Midialand / resto do meet depois dos 30 minutos.

---

## Como conferir agora

Checklist operacional (obra na rodovia / faixa de domínio — **não** há paciente, prontuário nem fluxo clínico):

1. https://base-infra.web.app (Ctrl+F5) — aba Base Infra, login.
2. Acessos: criar conta (modal de convite), reenviar, excluir uma conta de teste (não a própria).
3. Nova solicitação → tipo **Projeto de Acesso — Viabilidade**: dois volumes; arquivo com ART no nome no Vol. I some o select; o mesmo arquivo no Vol. II é recusado.
4. Na ficha: analisar um volume, gerar ficha parcial, só então compatibilizar.
5. Configurações → esse mesmo tipo: volumes editáveis.
6. Reanalisar com IA numa solicitação que já tem análise — não deve mais aparecer erro de fila.
7. Conta só com um contrato em Gestão: entra no contrato, sem o erro de permissão.
8. Pontos: excluir um no painel; excluir vários pela seleção.

---

*Borderless / Baseinfra — 10/12/2026 (revisado no mesmo dia após o teste com o cliente).*
