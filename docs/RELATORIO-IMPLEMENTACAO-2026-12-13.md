# Relatório de implementação — 13/12/2026

O que o produto passou a fazer neste dia, no código da branch `feat/feedback-meet-analise-acesso`, commit `7b04196` (projeto Firebase `rerond-c747b`). O site publicado continua **https://base-infra.web.app**. Este commit ainda **não** foi publicado no hosting: rules, índices, functions e o site precisam de deploy para valer em produção.

Spec da auditoria: `docs/superpowers/specs/2026-12-13-performance-cache-perfis-busca-design.md`.

---

## O que entrou na tela

**Ordenar.** O menu de ordenação dos contratos mostrava “ORDENAR” duas vezes. As opções abriam como botões azuis lado a lado e cortavam “Atualização recente”. Ficou um rótulo só, lista em coluna, alinhada à direita, com o texto inteiro.

**Conta inativada.** Senha certa de conta desligada no Auth mostra: “Esta conta foi inativada. Procure um administrador da Baseinfra.” Se um administrador inativa alguém que ainda está dentro, a sessão cai no login com a mesma frase. “Acesso negado” continua só para conta ativa sem o módulo.

**Busca no topo da lista.** Solicitações, Planejamento, Cronograma, Configurações (tipo, organização e norma da aba), Métricas IA, fila de correções do Ensinar a IA, arquivos em Editar solicitação e movimentações do protocolo. Em Protocolos o campo já existia e a lista ignorava o termo; agora filtra título, concessionária, rodovia e número.

**Módulos.** Cada tela principal carrega o próprio arquivo quando é aberta e mostra o skeleton daquela seção. A sidebar não lista módulo enquanto o perfil ainda não chegou. Falha ao ler o perfil não libera mais o sistema inteiro: aparece “Não foi possível carregar seu acesso.”

**Contrato.** Abrir um contrato não busca protocolos e pontos duas vezes (lista completa e escuta ao vivo). A escuta basta. Trocar de aba dentro do contrato não troca a página inteira pelo skeleton do contrato.

**Documentos.** Em Editar solicitação, **Abrir** mostra PDF ou imagem. A segunda abertura na mesma sessão reusa o arquivo já baixado (até 8 documentos ou 80 MB).

**Arquivo ambíguo.** Se o nome casa com mais de um documento SUROD, a Nova Solicitação pede a escolha. Sem escolha, o envio não segue. A palavra “perfil” sozinha não classifica mais desenho auxiliar.

**Gestão e acessos (correção do que o cliente viu no dia 10).** Quem só tem alguns contratos deixa de pedir a coleção inteira (isso gerava *Missing or insufficient permissions*) e, com um contrato só, entra nele. Pontos: excluir no painel e **Excluir selecionados**. Em Acessos, **Excluir conta** também dentro de Editar. O hosting antigo ganhou `predeploy` com `npm run build`, para o próximo publish do site `rerond-c747b` não sair com `dist` velho.

**Nome do PAC.** Na tela e no prompt, PAC é **Projeto de Acesso** à rodovia. O texto da análise deixa explícito que não há checklist de saúde.

---

## O que mudou na análise e no acesso, sem tela nova

- Download dos PDFs da análise em até 3 ao mesmo tempo, com o nome do arquivo no progresso (deixa de ficar mudo em 28% enquanto baixa um por um).
- Texto já gravado no `documentIndex` não é extraído de novo. O PDF ainda é baixado quando o modelo precisa do arquivo.
- O watchdog deixa de ler todas as solicitações a cada minuto. Olha jobs ativos e documentos com análise em andamento.
- Índices compostos versionados em `firestore.indexes.json`: jobs, auditoria (alvo e autor por data) e movimentação por autor.
- Histórico do perfil ordenado do mais novo para o mais antigo. Inativar grava o resumo **Conta inativada**.
- Reanalisar com outra análise na fila não grava mais `serverTimestamp()` dentro da lista da fila (era o erro que impedia o reanálise).
- Rules: leitura de organizações e tipos também para quem tem Nova Solicitação ou Solicitações. Job, versão e PDF de análise exigem o módulo Solicitações. Escrita de organizações e tipos continua só em Configurações.

---

## Fora desta entrega

Histórico de login e de cada criação de solicitação. Viewer nos anexos da gestão. Deploy de rules, índices, functions e hosting. Domínio pago e template de e-mail no console do Authentication.

---

## Como conferir depois do deploy

1. https://base-infra.web.app (Ctrl+F5).
2. Gestão de contratos: abrir Ordenar — um “ORDENAR”, opções Nome e Atualização recente em lista, texto inteiro.
3. Conta de teste inativa: a frase de conta inativada, sem entrar no sistema.
4. Solicitações, Protocolos, Planejamento e Cronograma: buscar um nome que esteja fora da primeira dobra.
5. Nova solicitação com arquivo cujo nome junta planta e memorial: pedir escolha antes de enviar.
6. Editar solicitação: Abrir um PDF duas vezes e ver na rede que a segunda não baixa de novo.
7. Conta só com um contrato: entra nele, sem erro de permissão. Pontos: excluir um e excluir vários.
8. Reanalisar uma solicitação que já tem análise na fila.

---

*Borderless / Baseinfra — 13/12/2026.*
