# Relatório de implementação — 16/12/2026 (fluxo visual das solicitações)

O cliente pediu um cadastro mais simples e um fluxo que o analista entenda de relance. A referência foi a pasta Drive `5. PROGRAMA` (`BaseInfra_Lab_Web_PROTOTIPO_v0.4.2.html` e o documento da estagiária). O layout do HTML não foi copiado; entrou a organização, a sequência das etapas e as regras de volume.

Produto: https://base-infra.web.app  
Projeto Firebase: `rerond-c747b`  
Branch: `main`  
Commit de produto: `fddfb2f`  
Spec: `docs/superpowers/specs/2026-12-16-fluxo-visual-solicitacoes-design.md`

O código está no repositório. **Hosting e a function de lista ainda não foram republicados com esta entrega.** Quem abrir o site publicado continua na versão anterior até o próximo deploy.

---

## 1. Resumo

| Entrega | Onde a pessoa vê | O que mudou |
|---------|------------------|-------------|
| Lista em pasta | `/solicitacoes` | Card com interessado, tipo, fase, rodovia · km e **Abrir pasta** |
| Cadastro em etapas | `/nova-solicitacao` | Stepper Dados gerais → Documentos → Conferir; quilometragem na capa |
| Entrega sem pastas | mesma tela, etapa Documentos | Drop único com auto-distribuição por volume |
| Volume errado | nova, editar, relatório | Arquivo **não é recusado**. Auto-rota ou aviso. Presença vale no processo inteiro |
| Workbench | `/solicitacoes/:id/editar` | Stepper Dados · Volume I/II… · Compatibilização · Ficha; dois painéis; mover arquivo |

Fora desta entrega: chat com a IA no meio da etapa, classificação pelo conteúdo do PDF (hoje ainda é nome + código SUROD), pasta de processo separada da solicitação.

Verificação: `npx tsc -b` sem erro. Vitest de classificação/roteamento e lista: 13 testes passando.

---

## 2. Cadastro

Três passos visíveis. Só avança da capa com concessionária, tipo, fase, interessado e rodovia. Km é opcional na tela e já ia no payload.

Documentos: drop de entrega misturada e drop por volume. Com auto-rota, ART solta no Volume II vai para o Volume I e o aviso de organização fica. Sem auto-rota, o arquivo permanece onde o analista soltou, com o mesmo aviso.

Conferir lista o que entrou em cada volume e cria o processo / Análise 01.

---

## 3. Análise por etapa

Editar deixou de ser um formulário único. O stepper percorre dados, cada volume, compatibilização e ficha.

Na etapa de volume: esquerda drop e tabela; direita checklist Identificado / Não identificado. Documento no volume errado **conta como apresentado**. Analisar este volume e compatibilizar reutilizam os jobs que já existiam. A ficha continua no `FichaAnalisePanel`.

---

## 4. Dados

`ArquivoMeta` ganha `volumeRecebidoId` e `organizacaoInconsistente`. A lista leve passa a projetar `interessado`, `faseProjeto`, `kilometragem` e `rodovia` (callable + cliente).

Os cards só mostram esses campos em produção depois do deploy de functions (`solicitacoesLista`).

---

## 5. Três telas

Prints 16/12/2026, viewport 1440×900. São o fluxo implementado, com dados de exemplo (Suzano, Fibria, Interligação). Não são o site publicado nem uma sessão real — o app exige login.

### 01 — Lista em pastas

![Lista de solicitações com interessado, tipo, fase, km e Abrir pasta](prints-2026-12-16-solicitacoes/01-lista-pastas.png)

### 02 — Nova solicitação em etapas

![Capa da análise com stepper Dados gerais, Documentos e Conferir](prints-2026-12-16-solicitacoes/02-nova-solicitacao-etapas.png)

### 03 — Workbench do volume

![Volume I em dois painéis, drop, tabela e checklist de identificação](prints-2026-12-16-solicitacoes/03-workbench-volume.png)

---

## 6. Arquivos principais

```
docs/superpowers/specs/2026-12-16-fluxo-visual-solicitacoes-design.md
src/components/solicitacao/SolicitacaoFluxoStepper.tsx
src/components/solicitacao/SolicitacaoFluxo.css
src/components/VolumesEtapaPanel.tsx
src/views/NovaSolicitacao.tsx
src/views/EditarSolicitacao.tsx
src/views/Solicitacoes.tsx
src/utils/classificarArquivoSurod.ts
src/services/solicitacao/solicitacaoService.ts
src/services/solicitacao/solicitacaoLista.ts
functions/src/solicitacoesLista.ts
docs/prints-2026-12-16-solicitacoes/
```

---

## 7. Publicação

| Ação | Detalhe |
|------|---------|
| Branch | `main` |
| Commit de produto | `fddfb2f` |
| Hosting desta entrega | não publicado |
| Functions | `solicitacoesLista` precisa de deploy para os cards levarem interessado/fase/km |
| Regras | sem mudança |

Para ver as telas em https://base-infra.web.app é preciso `npm run firebase:deploy:hosting`. Para a lista leve, `firebase deploy --only functions`.

---

*Registro interno Borderless / Baseinfra — 16/12/2026.*
