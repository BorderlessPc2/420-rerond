# Spec — Cronograma: consistência de UX (sem mudar regra de negócio)

**Data:** 19/12/2026  
**Branch:** `fix/cronograma-ux-consistencia`  
**Depende de:** avisos por importância (17/12), cronograma semanal (02/12)

## Fora (não mudar)

- Níveis de importância: crítica = vencido, alta = hoje ou marco `cobrar_concessionaria`, média ≤ 7 dias, baixa depois.
- Quem lê/grava Firestore, coleções, tipos de marco, fila por semana.
- O que entra ou sai do panorama (protocolo aberto, ponto sem realizado, marco com data).

## Problemas confirmados

1. Sábado e domingo têm eventos na agenda e somem na faixa e no recorte (só `diasUteis`). Cadastro no fim de semana some da tela.
2. `?semana=` só vale no primeiro mount; voltar no browser não troca a semana.
3. No contrato, marco “cobrar” usa regex no título; o panorama usa `tipo === 'cobrar_concessionaria'`.
4. Filtro de importância da fila olha só `previsao`; o quadro olha o evento do dia.
5. `hoje` via `toISOString()` (UTC) e congelado; `resumoSemana` ainda chama `classificarPrazo` sem esse `hoje`.
6. Data de marco grava no `onChange` da máscara, sem Salvar (o previsto tem Salvar).
7. Clicar no dia enquanto a pessoa edita a data do formulário apaga o valor.
8. Panorama: quatro colunas vazias; sem empty state; “Limpar filtros” só lá.

## Dentro desta entrega

### Data local

`dataLocalIso()` (ano/mês/dia do relógio local). Usar como default de `classificarPrazo`, `classificarImportanciaPorData`, `inicioSemana` e nas telas de cronograma / panorama.

### Semana do contrato

- Faixa: cinco dias úteis + faixa compacta de sáb/dom (`.gestao-cronograma-fds`). Clicar seleciona o recorte.
- Recorte e PDF incluem fds se houver evento.
- `useEffect` sincroniza `semana` da URL com o estado.
- Evento de marco carrega `marcoTipo`. Importância urgente só se `marcoTipo === 'cobrar_concessionaria'`.
- Fila visível: busca no título do protocolo **ou** título de marco; importância combina previsão **ou** marcos do protocolo (mesma função do quadro).
- **Limpar filtros** quando tipo, importância ou busca estiverem ativos.
- Formulário de evento: se a data ainda é a do dia ativo anterior, seguir o novo dia clicado; se a pessoa mudou a data, não sobrescrever.
- Data de marco confirmado: rascunho local + **Salvar**, igual ao previsto.

### Panorama

- Empty state único quando o recorte filtrado está vazio.
- Sempre mostrar “Esta semana”; semanas seguintes só se tiverem item.
- `geradoEm` do PDF e `hoje` do `montarCronogramaUniversal` usam data local.

## Testes

- Agenda de marco inclui `marcoTipo`.
- `importanciaDoEvento` com tipo cobrar = alta mesmo com título sem a palavra “cobrar”.
- Fila: protocolo com previsão baixa e marco cobrar combina filtro `alta`.
- `resumoSemana` usa o `hoje` passado.
- `dataLocalIso` de um `Date` local conhecido.

## Fora desta entrega

- Unificar “protocolo com `realizadoEm` e status aberto” entre fila e panorama (muda o que conta como aberto).
- Notificações, Gantt, persistir filtros na URL além de `semana`.
