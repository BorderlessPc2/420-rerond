# Relatório de implementação — 08/12/2026

Documento interno: **o que foi feito**, **por que foi necessário** e **o que mudou na operação**. Complementa commits `3d4ece3`, `b17f83f`, `fb826d7` na `main`.

---

## O que foi implementado e por quê

Esta seção responde diretamente à necessidade de documentar **entregas com justificativa**, não só lista de arquivos.

### 1. Importação em lote da planilha Midialand (Gestão de Contratos)

| O quê | Por quê |
|-------|---------|
| **Leitura correta da planilha** com 290 pontos em ~30 protocolos (aba Importação, colunas de protocolo + ponto). | Objetivo do dia: carregar o contrato **Midialand** com os pontos do arquivo `Importacao_Pontos_Midialand_2026-11-24.xlsx` sem erro linha a linha nem mapa vazio. |
| **Conversão UTM (colunas X/Y) → latitude/longitude (WGS84)** usando zona UTM inferida pela UF do ponto. | A planilha **não usa** `latitude`/`longitude`; usa coordenadas de projeto em UTM. O sistema antigo ou ignorava X/Y (pontos sem mapa) ou, se tratasse X como grau, rejeitava **todas as 290 linhas** (“Coordenadas inválidas”). |
| **Normalização de `precisao`** (ex.: “Confirmada” → `confirmada`). | Planilha exportada com texto capitalizado; regras Firestore e validação só aceitam `confirmada` \| `aproximada` em minúsculas. |
| **Ignorar colunas fantasma `__EMPTY` do Excel** e priorizar aba “Importação”. | Exportação Excel gerava dezenas de colunas vazias que poluíam cabeçalhos e podiam confundir o detector de perfil da planilha. |
| **Carga efetiva no Firestore**: 30 protocolos + 290 pontos vinculados, todos com coordenada. | Antes existiam **290 pontos órfãos** (`protocoloId: null`) e **0 protocolos** — operação impossível de acompanhar por protocolo/mapa. Foi necessário limpar órfãos e reimportar com a lógica corrigida. |
| **Script `import:gestao-planilha`** (Admin SDK) além da UI. | Permite importar/validar em massa com service account, independente do login na app; usado para garantir a carga Midialand e repetir com `--dry-run` / idempotência. |

**Resultado verificado:** contrato `FvVpj6naZdMkkUaHPvd7` (nome “Midialand”) — 30 protocolos, 290 pontos, 100% com `protocoloId` e lat/lon. Na UI, a lista de Protocolos que você viu (PPUs, contagens de pontos, “Não iniciado”) é essa estrutura.

**Por que `pontosIgnorados: 290` na segunda importação:** regra de negócio intencional — não duplicar código de ponto já existente no mesmo protocolo; não é falha.

---

### 2. Refatoração do motor de importação (`gestaoImportacaoCore`)

| O quê | Por quê |
|-------|---------|
| Separar **parser/validação** (`gestaoImportacaoCore`) da **gravação Firestore** (`gestaoImportacao`). | O script CLI e os testes precisam da mesma regra da UI, **sem** carregar `import.meta.env` do Vite (que quebrava execução no Node). |
| Testes automatizados para UTM e agrupamento por protocolo. | Evitar regressão: qualquer mudança em cabeçalho ou coordenada volta a derrubar 290 linhas sem aviso claro. |

---

### 3. Correção de build e deploy do frontend

| O quê | Por quê |
|-------|---------|
| Consertar JSX quebrado após migração parcial para `SelectDropdown` (modais de ponto, contratos, métricas IA, etc.). | **`npm run build` falhava** → impossível publicar a correção de importação UTM na URL de produção; usuário continuaria com versão antiga na web. |
| Corrigir componente `selectDropdown` (markup inválido). | Erro de sintaxe em cascata em todo o `tsc -b`. |

**Por quê isso importa para Midialand:** sem deploy de hosting, só o script CLI teria coordenadas corretas; a tela “Importar planilha” continuaria com comportamento antigo.

---

### 4. Índice documental de PDFs (Cloud Functions + Storage)

| O quê | Por quê |
|-------|---------|
| **`preprocessSolicitacaoDocument`**: ao finalizar upload de PDF em `solicitacoes/{id}/...`, extrair texto, fatiar em chunks e gravar em subcoleção `documentIndex`. | Análise IA usa RAG sobre documentos do cliente. Reprocessar PDF inteiro a cada job é lento e caro; **índice no upload** reutiliza chunks nas análises seguintes. |
| Trigger na região **`us-east1`** (mesma do bucket Storage). | Deploy já tinha falhado com erro *“function in southamerica-east1 cannot listen to bucket in us-east1”* — exigência de infra, não opcional. |
| **`reindexSolicitacaoDocumentos`** (callable) + **`onSolicitacaoArquivosMetaUpdated`**. | PDFs antigos ou metadados alterados sem novo upload não passam pelo Storage trigger; reindex manual e ao mudar `arquivosMeta` mantém índice alinhado aos anexos reais. |
| Serviços `documentIndexService` / `solicitacaoDocumentPreprocess` em TypeScript no repositório. | Garantir `functions` buildável no CI/deploy (não depender só de `.js` órfão em `lib/`). |

---

### 5. `tipoRelatorioPadrao` nos tipos de análise

| O quê | Por quê |
|-------|---------|
| Campo no seed/serviço de tipos (`pit`, `obra_per`, `obra_nao_per`). | Reduz inferência errada de PIT/PER quando o formulário não traz `tipoRelatorio` explícito: o tipo de análise cadastrado (ex. PAC, PPU) passa a ter **mapeamento padrão** documentado. |

---

### 6. Operação, Git e deploy

| O quê | Por quê |
|-------|---------|
| Commits na `main`, push, **hosting** + **functions** publicados. | Fechar o ciclo: código, documentação e produção alinhados para Midialand (UI) e pipeline de documentos (backend). |
| Este relatório. | Registrar **motivo de negócio e causa raiz** para auditoria, onboarding e próximos contratos com planilhas no mesmo formato (UTM + modelo completo). |

---

## Linha do tempo do problema Midialand (causa → efeito)

1. **Planilha** enviada no formato do fornecedor (X/Y UTM, `precisao` capitalizada, muitas colunas `__EMPTY`).
2. **Importação anterior** gravou pontos sem protocolo (órfãos) ou falhou na validação de coordenadas.
3. **Correção de software** (UTM, planilha, testes) + **limpeza de órfãos** + **importação admin**.
4. **Deploy hosting** para a mesma lógica na UI.
5. **Validação**: 30 grupos na tela Protocolos; mapa com coordenadas WGS84.

---

## Referência técnica (onde está no código)

| Capacidade | Arquivos principais |
|------------|---------------------|
| UTM → WGS84 | `src/services/gestaoCoordenadasPlanilha.ts` |
| Parser importação | `src/services/gestaoImportacaoCore.ts` |
| Gravação Firestore (UI) | `src/services/gestaoImportacao.ts` |
| CLI importação | `scripts/importarPlanilhaGestao.ts` |
| Índice PDF | `functions/src/services/documentIndexService.ts`, `solicitacaoDocumentPreprocess.ts` |
| Triggers/callables | `functions/src/index.ts` |

---

## Comandos operacionais

```powershell
cd C:\borderless\projetos\420-rerond

# Validar planilha (sem gravar)
npm run import:gestao-planilha -- --arquivo "...\Importacao_Pontos_Midialand_2026-11-24.xlsx" --contrato-id FvVpj6naZdMkkUaHPvd7 --dry-run

# Listar contratos
npm run import:gestao-planilha -- --list-contratos
```

Requisito CLI: `firebase-service-account.json` (ou `GOOGLE_APPLICATION_CREDENTIALS`).

---

## Pendências conscientes

1. **Dois contratos “Midialand”** no Firestore; carga oficial em `FvVpj6naZdMkkUaHPvd7`. Decidir renomear para “Midialand 2026” ou desativar `mtikXnO56GIu3whUGQY1` (vazio).
2. **Reindex em massa** (`functions/lib/scripts/reindexAllSolicitacoes.js`) — útil para backfill de solicitações antigas; não é o mesmo fluxo da importação Midialand.
3. Não commitar: `erros-importacao-contratos.xlsx`, `functions/.env.rerond-c747b`, service account.

---

## Git e URLs

| Item | Valor |
|------|--------|
| Repositório | https://github.com/BorderlessPc2/420-rerond |
| Commits | `3d4ece3`, `b17f83f`, `fb826d7` |
| App | https://rerond-c747b.web.app |

---

*Borderless / Rerond — 08/12/2026. Documento focado em **implementação + justificativa**; detalhes de arquivo e testes permanecem no histórico Git.*