import { getFirestore } from "firebase-admin/firestore";
import {
  EMBEDDING_MODEL,
  buildFeedbackEmbeddingText,
  createEmbedding,
  rankBySimilarity,
} from "./embeddingService";
import { rankByContext } from "./contextSelection/rankByContext";

export type FeedbackValidacaoStatus =
  | "rascunho"
  | "pendente"
  | "aprovado"
  | "rejeitado";

export type FeedbackAprendizadoFirestore = {
  id: string;
  tipoAnaliseId?: string | null;
  organizacaoId?: string | null;
  concessionariaId?: string | null;
  regraOuItem: string;
  original: string;
  correcao: string;
  justificativa: string;
  status: FeedbackValidacaoStatus;
  updatedAtMs: number;
  createdAtMs: number;
  embedding?: number[] | null;
  embeddingModel?: string | null;
  ativo: boolean;
};

const COLLECTION =
  process.env.FIRESTORE_FEEDBACKS_COLLECTION?.trim() || "feedbacksAprendizado";

const DEFAULT_MAX_ITEMS = 12;
const DEFAULT_MAX_CHARS_FIELD = 700;
const DEFAULT_MAX_BLOCK_CHARS = 14000;

function truncate(value: string, max: number): string {
  const trimmed = value.trim();
  if (trimmed.length <= max) return trimmed;
  return `${trimmed.slice(0, max - 1)}…`;
}

function toMs(value: unknown): number {
  if (!value) return 0;
  if (typeof value === "object" && value !== null && "toMillis" in value) {
    const fn = (value as { toMillis?: () => number }).toMillis;
    if (typeof fn === "function") return fn.call(value) ?? 0;
  }
  return 0;
}

function parseDoc(
  id: string,
  raw: Record<string, unknown>,
): FeedbackAprendizadoFirestore | null {
  const status = String(raw.status ?? "") as FeedbackValidacaoStatus;
  if (status !== "aprovado" || raw.ativo !== true) return null;

  const tipoAnaliseId =
    typeof raw.tipoAnaliseId === "string" ? raw.tipoAnaliseId.trim() : "";
  const organizacaoId =
    typeof raw.organizacaoId === "string" ? raw.organizacaoId.trim() : "";
  const concessionariaId =
    typeof raw.concessionariaId === "string" ? raw.concessionariaId.trim() : "";
  if (!tipoAnaliseId || !organizacaoId) return null;

  const regraOuItem = String(raw.regraOuItem ?? "").trim();
  const original = String(raw.original ?? "").trim();
  const correcao = String(raw.correcao ?? "").trim();
  const justificativa = String(raw.justificativa ?? "").trim();
  if (!regraOuItem || !original || !correcao || !justificativa) return null;

  const embedding = Array.isArray(raw.embedding)
    ? (raw.embedding as unknown[]).map(Number).filter((n) => Number.isFinite(n))
    : null;

  return {
    id,
    tipoAnaliseId,
    organizacaoId:
      typeof raw.organizacaoId === "string" && raw.organizacaoId.trim()
        ? raw.organizacaoId.trim()
        : null,
    concessionariaId:
      typeof raw.concessionariaId === "string" && raw.concessionariaId.trim()
        ? raw.concessionariaId.trim()
        : null,
    regraOuItem,
    original,
    correcao,
    justificativa,
    status,
    updatedAtMs: toMs(raw.updatedAt) || toMs(raw.createdAt),
    createdAtMs: toMs(raw.createdAt),
    embedding: embedding && embedding.length > 0 ? embedding : null,
    embeddingModel:
      typeof raw.embeddingModel === "string" ? raw.embeddingModel : null,
    ativo: raw.ativo === true,
  };
}

async function ensureEmbeddings(
  items: FeedbackAprendizadoFirestore[],
): Promise<FeedbackAprendizadoFirestore[]> {
  const db = getFirestore();
  return Promise.all(
    items.map(async (item) => {
      if (
        item.embedding?.length &&
        (!item.embeddingModel || item.embeddingModel === EMBEDDING_MODEL)
      ) {
        return item;
      }
      try {
        const text = buildFeedbackEmbeddingText(item);
        const embedding = await createEmbedding(text);
        await db.collection(COLLECTION).doc(item.id).set(
          {
            embedding,
            embeddingModel: EMBEDDING_MODEL,
            embeddingUpdatedAt: new Date(),
          },
          { merge: true },
        );
        return { ...item, embedding, embeddingModel: EMBEDDING_MODEL };
      } catch (err) {
        console.warn(
          `Falha ao gerar embedding do feedback ${item.id}; usando ranking lexical explícito:`,
          err,
        );
        return item;
      }
    }),
  );
}

/**
 * Carrega feedbacks aprovados para injeção no prompt.
 * Salvaguardas: só aprovado; exige tipoAnaliseId; escopo org (null = genérico do tipo);
 * ranking semântico opcional (RAG) com fallback por recência.
 */
export async function listFeedbacksAprovadosParaAnalise(params: {
  tipoAnaliseId: string;
  organizacaoId?: string | null;
  concessionariaId?: string | null;
  maxItems?: number;
  queryText?: string | null;
}): Promise<FeedbackAprendizadoFirestore[]> {
  const tipoId = params.tipoAnaliseId.trim();
  if (!tipoId) return [];

  const maxItems = Math.max(1, Math.min(params.maxItems ?? DEFAULT_MAX_ITEMS, 20));
  const orgId = params.organizacaoId?.trim() || null;
  const concessionariaId = params.concessionariaId?.trim() || null;

  try {
    const db = getFirestore();
    let snap;
    try {
      snap = await db
        .collection(COLLECTION)
        .where("status", "==", "aprovado")
        .where("tipoAnaliseId", "==", tipoId)
        .limit(80)
        .get();
    } catch (indexErr) {
      console.warn(
        "Query de feedbacks sem índice; usando leitura ampla:",
        indexErr instanceof Error ? indexErr.message : indexErr,
      );
      snap = await db
        .collection(COLLECTION)
        .where("status", "==", "aprovado")
        .limit(80)
        .get();
    }

    let candidates = snap.docs
      .map((doc) => parseDoc(doc.id, doc.data() as Record<string, unknown>))
      .filter((item): item is FeedbackAprendizadoFirestore => Boolean(item))
      .filter((item) => item.tipoAnaliseId === tipoId)
      .filter((item) => {
        if (!item.organizacaoId) return true;
        if (!orgId) return false;
        return item.organizacaoId === orgId;
      })
      .sort((a, b) => b.updatedAtMs - a.updatedAtMs || b.createdAtMs - a.createdAtMs);

    const queryText = params.queryText?.trim();
    if (!queryText) {
      return candidates.slice(0, maxItems);
    }

    const contextRanked = rankByContext({
      items: candidates.map((item) => ({
        ...item,
        text: buildFeedbackEmbeddingText(item),
      })),
      tipoAnaliseId: tipoId,
      organizacaoId: orgId,
      concessionariaId,
      query: queryText,
      maxItems: Math.min(candidates.length, Math.max(maxItems * 3, maxItems)),
    });

    try {
      const withEmb = await ensureEmbeddings(contextRanked);
      if (withEmb.length <= maxItems) return withEmb;
      const queryEmbedding = await createEmbedding(queryText);
      return rankBySimilarity(
        withEmb,
        queryEmbedding,
        (item) => item.embedding,
        maxItems,
      );
    } catch (ragErr) {
      console.warn("RAG feedbacks falhou; fallback por recência:", ragErr);
      return contextRanked.slice(0, maxItems);
    }
  } catch (err) {
    console.warn("Falha ao carregar feedbacksAprendizado aprovados:", err);
    return [];
  }
}

export function buildFeedbackAprendizadoPromptBlock(
  items: FeedbackAprendizadoFirestore[],
  options?: { maxCharsPerField?: number; maxBlockChars?: number },
): string {
  if (!items.length) return "";

  const maxField = options?.maxCharsPerField ?? DEFAULT_MAX_CHARS_FIELD;
  const maxBlock = options?.maxBlockChars ?? DEFAULT_MAX_BLOCK_CHARS;

  const linhas: string[] = [
    "═══════════════════════════════════════",
    "APRENDIZADO VALIDADO (FEEDBACKS APROVADOS — MESMO TIPO)",
    "═══════════════════════════════════════",
    "Use somente como correção de interpretação para ESTE tipo de análise.",
    "NÃO generalize para outros tipos. NÃO invente normas. Em conflito com",
    "normas/PDFs anexados ou com o checklist do tipo, prevalecem normas + evidência documental.",
    "Feedback pendente/rejeitado/rascunho NÃO deve ser considerado (já filtrado).",
    "",
  ];

  items.forEach((item, index) => {
    linhas.push(
      `${index + 1}) Item/regra: ${truncate(item.regraOuItem, maxField)}`,
      `   - Errado (evitar): ${truncate(item.original, maxField)}`,
      `   - Correto (preferir): ${truncate(item.correcao, maxField)}`,
      `   - Justificativa: ${truncate(item.justificativa, maxField)}`,
      "",
    );
  });

  let block = linhas.join("\n").trim();
  if (block.length > maxBlock) {
    block = `${block.slice(0, maxBlock - 1)}…`;
  }
  return block;
}
