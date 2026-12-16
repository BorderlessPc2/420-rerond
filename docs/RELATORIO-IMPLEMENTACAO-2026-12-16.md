# Relatório de implementação — 16/12/2026

Registro do que entrou no cronograma neste dia: a leitura das próximas semanas ficou mais clara, a semana de um contrato ganhou um recorte por dia, e os dois painéis exportam PDF.

Produto: https://base-infra.web.app  
Projeto Firebase: `rerond-c747b`  
Branch: `main`  
Commit de produto: preenchido no commit de documentação seguinte.

O código está no repositório. **Hosting e regras não foram republicados com esta entrega.** Quem abrir o site publicado continua na versão anterior até o próximo deploy de hosting.

---

## 1. Resumo

| Entrega | Onde a pessoa vê | O que mudou |
|---------|------------------|-------------|
| Próximas semanas | `/gestao-contratos`, antes da lista | Números de atraso, desta semana e das próximas; filtro Protocolos, Pontos e Marcos; data na frente do item; **Exportar PDF** |
| Semana do contrato | `/gestao-contratos/:id/cronograma` | Fila, previsto e atraso em números; dia de hoje marcado; cada dia abre um recorte; **Exportar PDF** da semana aberta |
| Regras | Firestore | Revisadas. Nenhuma regra nova. As leituras continuam com `contratoId` |

Verificação: `npx tsc -p tsconfig.app.json --noEmit` sem erro. Vitest do panorama e dos dois PDFs: 3 testes passando.

---

## 2. Próximas semanas

O bloco deixa de ser quatro cartões com a data escondida no fim da linha.

- Três números: em atraso, nesta semana, nas próximas. Atraso com item fica em âmbar.
- Filtros **Tudo**, **Protocolos**, **Pontos** e **Marcos**. O PDF usa o mesmo recorte, com a lista inteira, não só os cinco primeiros.
- Cada linha começa pela data (`16/12`), depois o título, o contrato e o tipo.
- Mais de cinco itens no mesmo bloco abre com **Ver mais**.
- **Exportar PDF** gera `cronograma-contratos-AAAA-MM-DD.pdf` no navegador, com pdf-lib. Não grava arquivo no servidor.

---

## 3. Semana de um contrato

No cronograma do contrato:

- Três números: na fila, com previsto nesta semana, em atraso.
- Os cinco dias úteis mostram a quantidade e até três itens. Dia vazio diz **Livre**.
- O dia de hoje fica em destaque. Clicar no dia abre o **recorte**: previsto e marco, com link para o protocolo.
- Protocolo atrasado na fila continua com o fundo âmbar.
- **Exportar PDF** gera a semana que está na tela: dias úteis e a fila visível (a busca vale para o arquivo).

---

## 4. Regras

`platformGestaoContrato` segue igual: legado, perfil elevado, ou conta ativa com o módulo `gestao_contratos` e o id em `gestaoContratoIds`.

Protocolos, pontos, movimentos e marcos só leem se o documento pertence a um contrato que a pessoa pode abrir. Uma lista sem filtro, ou filtrada só por `protocoloId`, continua recusada.

O panorama chama `listProtocolos`, `listPontos` e `listarMarcosContrato` com `where contratoId == id`. A fila da semana lê `gestaoContratos/{id}/cronogramaSemanas/{semana}`, que a regra libera para quem abre aquele contrato. O PDF não consulta o Firestore.

Nada disso exigiu alterar `firestore.rules`. As regras **não foram publicadas** de novo.

---

## 5. Três telas

Prints do Vite local, 16/12/2026, viewport 1440×900. Dados de exemplo (ECO101 e PAX). Não são o site publicado.

### 01 — Próximas semanas

![Próximas semanas com atraso, filtros e exportar PDF](prints-2026-12-16/01-proximas-semanas.png)

### 02 — Semana do contrato

![Quadro da semana com hoje selecionado e exportar PDF](prints-2026-12-16/02-semana-contrato.png)

### 03 — Recorte do dia

![Itens de hoje, com previsto e marco](prints-2026-12-16/03-recorte-do-dia.png)

---

## 6. Arquivos principais

```
src/components/gestao/GestaoCronogramaUniversal.tsx
src/services/gestaoCronogramaUniversal.ts
src/services/gestaoCronogramaUniversal.test.ts
src/services/relatorio/gerarPdfCronograma.ts
src/services/relatorio/gerarPdfCronograma.test.ts
src/views/GestaoCronograma.tsx
src/views/GestaoContratos.css
docs/prints-2026-12-16/
```

---

## 7. Publicação

| Ação | Detalhe |
|------|---------|
| Branch | `main` |
| Hosting desta entrega | não publicado |
| Regras | revisadas, sem mudança, não republicadas |
| Functions | não entram nesta entrega |

Para ver as telas em https://base-infra.web.app é preciso `npm run firebase:deploy:hosting`.

---

*Registro interno Borderless / Baseinfra — 16/12/2026.*
