# Relatório de implementação — 17/12/2026

Registro do que entrou no cronograma neste dia: avisos por importância no dashboard inicial, filtros mais fáceis, e um fluxo visível para cadastrar eventos da semana.

Produto: https://base-infra.web.app  
Projeto Firebase: `rerond-c747b`  
Branch: `main`  
Commit de produto: preenchido no commit de documentação seguinte.

---

## 1. Resumo

| Entrega | Onde a pessoa vê | O que mudou |
|---------|------------------|-------------|
| Avisos por importância | `/gestao-contratos`, no topo do cronograma | Lista o que pede ação agora (crítica e alta), com selo e filtro |
| Filtros | Dashboard e semana do contrato | Busca, tipo, importância e contrato |
| Evento da semana | `/gestao-contratos/:id/cronograma` | Formulário no topo: protocolo, tipo, data e adicionar |
| Recorte do dia | Mesmo cronograma | Chip e recorte mostram a importância do prazo |

Revisão depois da entrega: `npx tsc -p tsconfig.app.json --noEmit` sem erro. Vitest do prazo, panorama, marcos, fila e PDF: 23 testes passando. Nada de regra Firestore nova.

Correção na revisão: itens de cada semana voltam a aparecer em ordem de data. O atraso do dashboard passou a contar a partir de **hoje**, não da segunda-feira — prazo vencido no meio da semana entra em aviso.

---

## 2. Importância

| Nível | Quando |
|-------|--------|
| Crítica | Data já passou |
| Alta | Vence hoje, ou marco de cobrar concessionária ainda não vencido |
| Média | Até 7 dias |
| Baixa | Depois disso |

O dashboard junta crítica e alta em **Avisos**. As quatro semanas mostram o restante a partir de hoje.

---

## 3. Dashboard inicial

- Busca por protocolo, ponto, marco ou contrato.
- Filtros **Tudo / Protocolos / Pontos / Marcos** e **Todas / Crítica / Alta / Média / Baixa**.
- Totais: críticos, alta prioridade, nesta semana, nas próximas.
- **Exportar PDF** usa o mesmo recorte filtrado.

---

## 4. Semana de um contrato

- **Cadastrar evento da semana** grava um marco no protocolo escolhido e abre o dia.
- Filtros de tipo e importância valem para o quadro e para a fila.
- Cada chip e o recorte do dia trazem o selo de importância.

---

## 5. Três telas

Prints do Vite local, 17/12/2026, viewport 1440×900. Dados de exemplo (ECO101 e PAX). O app exige login; estes prints não são sessão real nem o site publicado.

### 01 — Avisos no dashboard

![Avisos críticos e de alta prioridade, com filtros](prints-2026-12-17/01-avisos-dashboard.png)

### 02 — Cadastro e quadro da semana

![Formulário de evento da semana, filtros e dias](prints-2026-12-17/02-cadastro-semana.png)

### 03 — Recorte do dia com importância

![Hoje selecionado, previsto e marco com selo Alta](prints-2026-12-17/03-recorte-importancia.png)

---

## 6. Arquivos principais

```
src/utils/gestaoPrioridades.ts
src/services/gestaoCronogramaUniversal.ts
src/components/gestao/GestaoCronogramaUniversal.tsx
src/views/GestaoCronograma.tsx
src/views/GestaoContratos.css
docs/prints-2026-12-17/
```

---

## 7. Publicação

| Ação | Detalhe |
|------|---------|
| Branch | `main` |
| Commit de produto | no commit seguinte |
| Hosting | `npm run firebase:deploy:hosting` nesta entrega |
| Regras | sem mudança |
| Functions | não entram nesta entrega |

---

*Registro interno Borderless / Baseinfra — 17/12/2026.*
