# Feedback do meet — análise utilizável e acesso do cliente

**Data:** 08/12/2026  
**Origem:** meet com Renan, Tainá e Harold. Transcrição em anexo da conversa (TurboScribe). O arquivo corta aos 30 minutos, no momento em que iam conferir os pontos importados da gestão de contratos.  
**Continua:** `docs/superpowers/specs/2026-12-04-acesso-membros-plataforma.md`, `docs/superpowers/specs/2026-12-07-admin-acessos-criar-editar-design.md`  
**App hoje:** https://rerond-c747b.web.app

## Objetivo

A Tainá analisa os processos. O software passa a seguir o jeito que ela entrega o trabalho: capa curta, arquivos por volume, uma ficha final editável. O Renan consegue mandar um cliente para uma URL com “base-infra” no nome e escolher se essa pessoa edita ou só olha.

## Duas fases

| Fase | Entrega | Por que nesta ordem |
| --- | --- | --- |
| **1. Uso diário e link do cliente** | Formulário curto, uma ficha só, upload no Ensinar a IA, papel somente leitura, tela de senha com um campo, site `base-infra*.web.app`, progresso que não mente. | É o que trava o envio ao cliente e o que a Tainá sente toda vez que abre uma solicitação. Não muda o motor da análise. |
| **2. Análise por volumes** | O tipo de análise declara os volumes. A analista sobe um volume por vez. O arquivo entra pelo código SUROD. No fim, a compatibilização cruza os volumes e a ficha junta tudo. | É o fluxo que ela desenhou. Depende do catálogo de códigos e de um job por etapa. |

A fase 2 não começa pela ficha. A ficha da fase 1 já é a tela final. A fase 2 passa a preenchê-la por etapas.

## Fora desta spec

- A conferência da importação de pontos e o restante do meet depois do corte dos 30 minutos.
- Comprar domínio, sair do Firebase ou migrar o Firestore.
- E-mail de senha provisória. A cópia da senha e a troca no primeiro acesso continuam como na spec de 07/12.
- Transformar o cliente da consultoria PAX em somente leitura. Esse acesso continua **membro**, com Gestão de contratos e o contrato dele, e **pode editar** (protocolo, atualização).
- Trocar de novo o modelo de IA. O aumento de modelo já feito permanece.
- Reescrever o hub Ensinar a IA. A fase 1 só faz o anexo de arquivo funcionar.
- Apagar `parecerTecnico` e `checklistConformidade` do documento. Eles continuam gravados. A analista deixa de vê-los como três produtos separados.

## Decisões fechadas

1. Capa da solicitação: **concessionária, tipo de análise, fase, interessado, rodovia**. Tipo de análise é o tipo de projeto. Classificação (Tipo 01/02/03) e “Tipo de projeto normativo” saem do formulário. O normativo segue o `tipoRelatorioPadrao` do tipo de análise.
2. Quilometragem, ART, município, responsável técnico, memorial e os outros campos longos não são pedidos na criação. A análise preenche o que achar nos PDFs. O que faltar a analista completa na ficha.
3. A entrega visível é uma ficha: **identificação** e **apontamentos**. Ela edita os dois e exporta um PDF dessa ficha. Relatório PDF, parecer e checklist deixam de ser abas.
4. Papéis no select de acesso: **Administrador**, **Membro**, **Somente leitura**. Somente leitura usa os mesmos módulos e contratos do membro e não grava nada.
5. A troca obrigatória de senha no primeiro acesso permanece.
6. A URL enviada ao cliente é um site Firebase adicional. O site `rerond-c747b.web.app` continua no ar.
7. Volumes são configuração do tipo de análise, não uma regra única para todo PAC. PAC Viabilidade nasce com dois volumes. PAC Executivo nasce com três. Tipo sem volumes continua com o upload único da fase 1.
8. O tipo de cada arquivo sai do código no nome (SUROD). O select manual só aparece quando o código falta ou é ambíguo. Isso é fase 2.
9. Cada volume e a compatibilização são jobs separados. Um PAC com muitos PDFs não volta a ser um único contexto.

---

## Fase 1 — Uso diário e link do cliente

### 1.1 Formulário de nova solicitação

Tela principal, nesta ordem:

| Campo | Regra |
| --- | --- |
| Concessionária | Obrigatório. Mesma origem de hoje. |
| Tipo de análise | Obrigatório. É o único classificador. |
| Fase do projeto | Obrigatório. |
| Interessado | Obrigatório. Texto da capa. Não há campo Cliente ao lado. |
| Rodovia | Obrigatório. |

Descrição fica opcional, abaixo, uma linha. Arquivos continuam num único envio nesta fase.

Saem da tela: cliente, classificação, porte, tipo de projeto normativo, quilometragem, extensão, sentido, município, UF, intervenção detalhada, ART, responsável técnico, analista, revisão, processo ERP, memorial, data de recebimento.

O select de tipo por arquivo deixa de ser obrigatório. Vazio significa que a análise classifica como já classifica hoje. A fase 2 substitui esse select.

`clienteId` existente em solicitações antigas não é apagado. Solicitação nova grava `clienteId` nulo.

### 1.2 Ficha única

Ao concluir a análise, o sistema grava `fichaAnalise` na solicitação:

```ts
{
  identificacao: {
    concessionaria: string
    tipoProjeto: string
    fase: string
    interessado: string
    rodovia: string
    kilometragem?: string
    municipio?: string
    uf?: string
    numeroArt?: string
    responsavelTecnico?: string
  }
  apontamentos: string
  editadoEm?: string
  editadoPor?: string
}
```

Identificação inicial: os cinco campos da capa, mais o que `dadosExtraidos` tiver trazido.

Apontamentos iniciais: um bloco por item do checklist cujo status não é `OK`, com situação encontrada e orientação. O markdown de `parecerTecnico` não entra na ficha, para não repetir a mesma conferência em outro texto.

`RelatorioViewer` mostra essa ficha. Identificação em campos editáveis. Apontamentos num texto editável. Um botão exporta o PDF da ficha. Salvar persiste `fichaAnalise` e preenche `editadoEm` / `editadoPor`.

“Gerar de novo” existe e pede confirmação. Só essa ação reescreve a ficha a partir do checklist. Salvar edição não dispara análise.

As abas Relatório PDF, Parecer Técnico e Checklist de Conformidade saem. A conferência formulário × documento sai da tela. Telemetria da análise pode continuar no bloco recolhível que já existe.

Solicitação antiga, sem `fichaAnalise`, monta a ficha na primeira abertura a partir do checklist já gravado e só persiste quando a analista salva.

### 1.3 Ensinar a IA — anexar arquivo

No passo “Documentos de referência” do wizard de caso, o botão Adicionar documento hoje só empilha nome e URL se o nome estiver preenchido. Não há seletor de arquivo. O hint diz que o upload no Storage fica para depois.

Nesta fase o passo ganha um input de arquivo (PDF, até o mesmo limite de 50 MB da solicitação). Adicionar envia o arquivo ao Storage, grava `storagePath` e o nome do arquivo em `documentosRef`, e limpa o campo. URL digitada continua opcional e não substitui o arquivo. Nome vazio usa o nome do arquivo.

Sem arquivo e sem URL, o botão não adiciona linha.

### 1.4 Papel somente leitura

`PlatformRole` ganha `'leitura'`. Rótulo: **Somente leitura**.

O formulário de acesso oferece Administrador, Membro e Somente leitura. `super_admin` continua fora do select.

Somente leitura exige ao menos um módulo, e contrato se Gestão de contratos estiver marcada — a mesma validação do membro. Promover e rebaixar preserva `modulos` e `gestaoContratoIds`, como já ocorre entre admin e membro.

`podeEscrever` é falso para `leitura` e verdadeiro para `admin`, `super_admin` e `membro`.

Efeito:

- Sidebar e rotas iguais às do membro com os mesmos módulos.
- Botões de criar, editar, excluir, importar, transicionar etapa, disparar análise e ensinar a IA não aparecem.
- Formulários abertos ficam somente leitura.
- Firestore, Storage e callables que alteram dados recusam o papel. A recusa da interface não é a trava.

O histórico em `platformAuditoria` permanece. Somente leitura não gera evento de alteração porque não grava.

### 1.5 Tela de definir senha

A tela “Defina sua senha” mostra duas bordas por campo: `.input-shell` em `Login.css` e `.form-group input` em `NovaSolicitacao.css`, e os dois CSS são globais.

Cada campo fica com uma borda só, a do shell. O input interno não tem borda nem fundo próprio. Nova senha e confirmar senha continuam os dois campos do fluxo. O comportamento de senha provisória e de impedir o uso do sistema antes da troca não muda.

### 1.6 URL com base-infra

Criar um **site adicional** de Hosting no mesmo projeto Firebase, nesta ordem, e parar no primeiro nome livre:

1. `base-infra`
2. `base-infra-consultoria`
3. `base-infra-projetos`
4. `base-infra-2022`

Publicar o `dist` atual nesse site. Incluir o host novo em Authorized domains do Authentication.

O site padrão `rerond-c747b` permanece. Os dois endereços servem a mesma aplicação. A URL que o Renan envia é a nova.

Se os quatro nomes estiverem ocupados, parar e avisar. Não inventar outro sufixo e não migrar o projeto.

### 1.7 Progresso da análise

O que a Tainá viu: a barra parou em 88% e a conclusão só apareceu depois de fechar e abrir.

O percentual e o estado vêm do documento do job. Quando o job está concluído ou falhou, a superfície (overlay, canto, lista) mostra esse estado na hora, com a solicitação aberta ou em outra tela do mesmo login. Reabrir a página não é o passo que revela a conclusão.

Pausar e ocultar o overlay continuam. Ocultar não cancela o job.

Esta fase não reparte o PDF por volume e não altera o modelo.

### Aceite da fase 1

- Criar uma solicitação pede os cinco campos da capa e os arquivos. A lista antiga abre.
- Uma análise concluída abre direto na ficha. Editar um apontamento, salvar, sair e voltar mantém o texto. O PDF exportado é esse texto.
- No Ensinar a IA, um PDF escolhido entra na lista do caso e segue no envio para validação.
- Uma conta somente leitura no contrato PAX vê o contrato e não cria protocolo, ponto nem solicitação. Uma conta membro no mesmo contrato cria protocolo.
- A tela de senha mostra um retângulo por campo.
- Os dois hosts abrem o app. O novo contém `base-infra` no nome, ou a tentativa parou com os quatro nomes ocupados e isso está registrado.
- Uma análise que termina enquanto a pessoa está em outra rota aparece concluída sem precisar reabrir a ficha para “descobrir” o fim.

---

## Fase 2 — Análise por volumes

### 2.1 Catálogo no tipo de análise

Cada tipo pode ter `volumes`:

```ts
{
  id: string
  nome: string
  ordem: number
  documentosEsperados: Array<{
    codigo: string
    nome: string
    obrigatorio: boolean
  }>
}
```

`codigo` é o código SUROD do arquivo, não um rótulo solto.

Seed inicial, editável em Configurações no tipo:

| Tipo | Volumes | Origem do seed |
| --- | --- | --- |
| `pac-viabilidade` | Vol. I e Vol. II | `PACV_DOCS_MINIMOS`: Vol. I requerimento, propriedade/vínculo, ART, memorial, declaração. Vol. II geométrico, planta de situação e auxiliares quando aplicáveis. |
| `pac-executivo` | Vol. I, II e III | `PACE_VOLUMES_SUROD`: estudos/memoriais; disciplinas; administrativos. |
| `poc` | Pastas já descritas em `POC_VOLUMES_CODIFICACAO` | O mesmo requisito, quebrado em entradas do catálogo. |

A transcrição não nomeia os três arquivos que a Tainá apontou no volume 2 do protótipo. O seed do Vol. II de viabilidade é o checklist acima. Se a lista dela for outra, a correção é editar o catálogo, não outro deploy de regra.

Tipo sem `volumes` (ou lista vazia) segue o upload único da fase 1.

O anexo de codificação da Portaria SUROD nº 12/2025 (`ANTT_SUROD_12_2025`, Art. 8º) vira tabela `codigo → nome do documento → volume padrão`. Essa tabela é a fonte da classificação. O que o PDF da portaria não trouxer fica de fora até o Renan reenviar a planilha de códigos; esses códigos entram na mesma tabela, sem mudar o fluxo.

### 2.2 Classificação pelo nome do arquivo

Ao soltar um arquivo num volume, o sistema lê o código no nome e preenche o tipo. Exemplos que a Tainá citou: ART e memorial descritivo saem do código, não de um select.

| Resultado | O que a analista vê |
| --- | --- |
| Um código conhecido daquele volume | Tipo preenchido. Sem select. |
| Código conhecido de outro volume | Aviso de volume errado e o arquivo não entra nesse volume. |
| Sem código ou mais de um código possível | Select com as opções daquele volume, mais “outro”. |

A leitura do PDF confirma o tipo quando o nome e o conteúdo divergem. A divergência vira apontamento de codificação (nome × capa × conteúdo), que já é o critério de `PACV_CODIFICACAO`. Não bloqueia o upload.

### 2.3 Passos da solicitação

Depois da capa:

1. O tipo escolhido lista os volumes em ordem. PAC Viabilidade mostra dois. POC mostra as pastas do POC. Trocar o tipo reconstrói a lista se ainda não houver arquivo enviado.
2. A analista envia só os arquivos daquele volume.
3. A tela mostra esperado, apresentado e ausente, pelos `documentosEsperados` daquele volume.
4. “Analisar este volume” dispara o job do volume. Dá para abrir o resultado desse volume antes de enviar o próximo.
5. O volume seguinte repete presença e análise.
6. Com todos os volumes analisados, “Compatibilizar” cruza os volumes.
7. A ficha final junta identificação, apontamentos de cada volume e os da compatibilização.

Ausência de obrigatório não impede analisar o volume. A ausência entra como apontamento. A analista pode seguir para o próximo volume com ausência registrada.

“Gerar ficha parcial” existe antes do último volume. O PDF leva o rótulo **Parcial** e lista os volumes ainda sem análise. A ficha sem esse rótulo só existe depois da compatibilização.

### 2.4 Jobs

Um job por volume e um job de compatibilização. O progresso é o do job da etapa aberta, com o mesmo contrato da fase 1: estado real, sem ficar em 88% depois do término.

O pipeline que parte um PDF grande no meio continua só para tipo sem volumes. Volume configurado não junta os PDFs dos outros volumes no mesmo contexto.

Prompt do volume: avaliar os documentos daquele volume e não exigir peça de volume que esta solicitação ainda não recebeu. A compatibilização é o único passo autorizado a apontar conflito entre volumes.

### 2.5 Compatibilização

Entrada: fichas e checklists dos volumes já analisados, mais os trechos indexados (`documentIndex`) necessários para citar arquivo e página.

Saída: apontamentos de inconsistência entre volumes (memorial × projeto, km, fase escrita nos documentos, código × conteúdo). Concordância não vira apontamento.

Esse resultado grava em `fichaAnalise.compatibilizacao` e entra na ficha final como seção própria, editável como o resto.

### 2.6 Ficha final

A ficha da fase 1 ganha seções:

- Identificação (a mesma capa, ainda editável)
- Um bloco de apontamentos por volume
- Compatibilização
- Selo Parcial, quando for o caso

Editar continua local. “Gerar de novo” pede confirmação e só reescreve a seção escolhida (um volume ou a compatibilização), não a ficha inteira.

### Aceite da fase 2

- PAC Viabilidade abre dois volumes. Enviar arquivos só no primeiro não cobra documento do segundo.
- Um arquivo cujo nome tem código de ART entra como ART. Um arquivo sem código pede o tipo. Um código do volume 2 recusado no volume 1 não entra na lista do volume 1.
- A presença lista o que falta no volume sem esperar o fim da leitura.
- A análise do volume 1 termina e pode ser lida antes do upload do volume 2.
- A compatibilização aponta divergência entre volumes e não repete ausência que já está no volume.
- A ficha final editável exporta um PDF. A ficha gerada no meio do caminho sai com o rótulo Parcial.
- POC mostra o conjunto de pastas do POC, diferente dos dois volumes do PAC Viabilidade.
- Um tipo sem volumes continua com o formulário e o job únicos da fase 1.

---

## Onde mexer

| Assunto | Lugar |
| --- | --- |
| Capa | `src/views/NovaSolicitacao.tsx` |
| Ficha e PDF | `src/components/RelatorioViewer.tsx`, `src/models/Solicitacao.ts` |
| Anexo no ensino | `src/views/EnsinarIA.tsx` |
| Papel leitura | `src/config/platformAcesso.ts`, `functions/src/platformMembrosValidacao.ts`, regras Firestore/Storage, callables de escrita, `src/views/AdminAcessos.tsx` |
| Borda dupla | `src/views/Login.css`, `src/views/TrocarSenha.tsx` |
| Host | site adicional no projeto `rerond-c747b`, Authorized domains |
| Progresso | documento do job já lido por `src/context/AnaliseJobProvider.tsx` e `src/components/AnaliseProgressOverlay.tsx` |
| Volumes | `src/models/TipoAnalise.ts`, `functions/src/config/checklistsCliente.ts`, `functions/src/config/normas.json`, processador em `functions/src/services/analiseJobProcessor.ts` |

## Pendência que não bloqueia a fase 1

O Renan ficou de reenviar o documento dos códigos SUROD. A fase 2 começa pelo seed dos checklists e pelo anexo da Portaria 12 já referenciado em `normas.json`. Código ausente nessa extração fica sem classificação automática até a tabela complementar entrar. A fase 1 não usa essa tabela.
