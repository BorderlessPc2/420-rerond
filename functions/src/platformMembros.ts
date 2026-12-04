import { getAuth } from "firebase-admin/auth";
import {
  type DocumentData,
  FieldValue,
  getFirestore,
  type Firestore,
  type QueryDocumentSnapshot,
} from "firebase-admin/firestore";
import { HttpsError, type CallableRequest } from "firebase-functions/v2/https";
import { randomBytes } from "node:crypto";

const COLLECTION = "platformMembros";
const AUDITORIA = "platformAuditoria";

const BOOTSTRAP_SUPER_ADMIN_EMAILS = ["borderlessrerond@gmail.com"];

const MODULOS_VALIDOS = new Set([
  "dashboard",
  "gestao_contratos",
  "solicitacoes",
  "nova_solicitacao",
  "clientes",
  "processos",
  "ensinar_ia",
  "metricas_ia",
  "configuracoes",
  "concessionarias",
]);

const ROLES_VALIDOS = new Set(["super_admin", "admin", "membro"]);

export type UpsertMembroInput = {
  email: string;
  displayName: string;
  role: string;
  modulos: string[];
  gestaoContratoIds: string[];
  ativo: boolean;
  password?: string;
};

function normalizarEmail(email: string): string {
  return email.trim().toLowerCase();
}

async function carregarMembro(uid: string) {
  const snap = await getFirestore().collection(COLLECTION).doc(uid).get();
  return snap.exists ? snap.data() : null;
}

export async function assertPodeGerirMembros(request: CallableRequest) {
  if (!request.auth) {
    throw new HttpsError("unauthenticated", "Autenticação obrigatória.");
  }
  const email = normalizarEmail(request.auth.token.email ?? "");
  const membro = await carregarMembro(request.auth.uid);
  if (membro?.ativo && (membro.role === "super_admin" || membro.role === "admin")) {
    return { uid: request.auth.uid, email };
  }
  if (BOOTSTRAP_SUPER_ADMIN_EMAILS.includes(email)) {
    return { uid: request.auth.uid, email };
  }
  throw new HttpsError("permission-denied", "Sem permissão para gerir acessos.");
}

function senhaProvisoria(): string {
  return `Rx${randomBytes(9).toString("base64url")}!`;
}

function validarUpsert(input: UpsertMembroInput): UpsertMembroInput {
  const email = normalizarEmail(input.email);
  if (!email.includes("@")) {
    throw new HttpsError("invalid-argument", "E-mail inválido.");
  }
  const displayName = String(input.displayName ?? "").trim().slice(0, 120);
  if (!displayName) {
    throw new HttpsError("invalid-argument", "Informe o nome.");
  }
  const role = String(input.role ?? "membro");
  if (!ROLES_VALIDOS.has(role)) {
    throw new HttpsError("invalid-argument", "Perfil inválido.");
  }
  const modulos = Array.isArray(input.modulos)
    ? [...new Set(input.modulos.map((m) => String(m).trim()).filter((m) => MODULOS_VALIDOS.has(m)))]
    : [];
  const gestaoContratoIds = Array.isArray(input.gestaoContratoIds)
    ? [...new Set(input.gestaoContratoIds.map((id) => String(id).trim()).filter(Boolean).slice(0, 80))]
    : [];
  if (role === "membro" && modulos.includes("gestao_contratos") && gestaoContratoIds.length === 0) {
    throw new HttpsError(
      "invalid-argument",
      "Selecione pelo menos um contrato para gestão restrita.",
    );
  }
  return {
    email,
    displayName,
    role,
    modulos,
    gestaoContratoIds,
    ativo: input.ativo !== false,
    password: input.password?.trim() || undefined,
  };
}

async function sincronizarClaims(uid: string, role: string) {
  await getAuth().setCustomUserClaims(uid, {
    platformRole: role,
    platformAccess: true,
  });
}

function snapshotAcesso(data: DocumentData | undefined) {
  if (!data) return null;
  return {
    role: data.role,
    modulos: Array.isArray(data.modulos) ? data.modulos : [],
    gestaoContratoIds: Array.isArray(data.gestaoContratoIds) ? data.gestaoContratoIds : [],
    ativo: data.ativo !== false,
    displayName: data.displayName,
    email: data.email,
  };
}

async function registrarAuditoria(
  db: Firestore,
  entry: {
    tipo: string;
    resumo: string;
    alvoUid: string;
    alvoEmail: string;
    alvoNome: string;
    actorUid: string;
    actorEmail: string;
    actorNome?: string;
    detalhes?: Record<string, unknown>;
  },
) {
  await db.collection(AUDITORIA).add({
    ...entry,
    criadoEm: FieldValue.serverTimestamp(),
  });
}

function serializarTimestamp(value: unknown): string | null {
  if (!value) return null;
  if (typeof value === "string") return value;
  const maybe = value as { toDate?: () => Date };
  if (typeof maybe.toDate === "function") {
    return maybe.toDate().toISOString();
  }
  return null;
}

async function historicoUsuario(db: Firestore, uid: string, email: string) {
  const [porAlvo, porAutor, movEmail, movUid] = await Promise.all([
    db.collection(AUDITORIA).where("alvoUid", "==", uid).limit(80).get(),
    db.collection(AUDITORIA).where("actorUid", "==", uid).limit(80).get(),
    db.collection("gestaoMovimentos").where("autor", "==", email).limit(40).get().catch(() => null),
    db.collection("gestaoMovimentos").where("autor", "==", uid).limit(40).get().catch(() => null),
  ]);

  const map = new Map<string, Record<string, unknown>>();
  for (const snap of [porAlvo, porAutor]) {
    for (const doc of snap.docs) {
      const data = doc.data();
      map.set(doc.id, {
        id: doc.id,
        tipo: data.tipo,
        resumo: data.resumo,
        criadoEm: serializarTimestamp(data.criadoEm),
        actorEmail: data.actorEmail,
        actorNome: data.actorNome,
        detalhes: data.detalhes,
      });
    }
  }

  const movimentos = new Map<string, QueryDocumentSnapshot>();
  for (const snap of [movEmail, movUid]) {
    if (!snap) continue;
    for (const doc of snap.docs) movimentos.set(doc.id, doc);
  }
  for (const doc of movimentos.values()) {
    const m = doc.data();
    map.set(`mov-${doc.id}`, {
      id: `mov-${doc.id}`,
      tipo: "gestao_movimentacao",
      resumo: `Movimentação "${String(m.tipo ?? "evento")}" registrada`,
      criadoEm: typeof m.em === "string" ? `${m.em}T12:00:00.000Z` : serializarTimestamp(m.createdAt),
      actorEmail: email,
      actorNome: undefined,
      detalhes: {
        movimentoId: doc.id,
        protocoloId: m.protocoloId,
        contratoId: m.contratoId,
        etapa: m.etapa,
        status: m.status,
      },
    });
  }

  return [...map.values()].sort((a, b) => {
    const da = String(a.criadoEm ?? "");
    const dbIso = String(b.criadoEm ?? "");
    return dbIso.localeCompare(da);
  });
}

function actorRotulo(request: CallableRequest, email: string): string {
  const name = String(request.auth?.token.name ?? "").trim();
  return name || email;
}

export async function handleAdminPlatformMembro(
  request: CallableRequest<{ action: string; payload?: UpsertMembroInput | { uid?: string } }>,
) {
  const actor = await assertPodeGerirMembros(request);
  const action = String(request.data?.action ?? "").trim();
  const db = getFirestore();
  const auth = getAuth();

  if (action === "bootstrapSelf") {
    const email = actor.email;
    if (!BOOTSTRAP_SUPER_ADMIN_EMAILS.includes(email)) {
      throw new HttpsError("permission-denied", "E-mail não autorizado ao bootstrap.");
    }
    const ref = db.collection(COLLECTION).doc(actor.uid);
    const existing = await ref.get();
    if (existing.exists) {
      return { ok: true, action: "exists" as const };
    }
    await ref.set({
      email,
      displayName: request.auth?.token.name || "Administrador",
      role: "super_admin",
      modulos: [],
      gestaoContratoIds: [],
      ativo: true,
      criadoEm: FieldValue.serverTimestamp(),
      atualizadoEm: FieldValue.serverTimestamp(),
      criadoPor: actor.uid,
    });
    await sincronizarClaims(actor.uid, "super_admin");
    await registrarAuditoria(db, {
      tipo: "acesso_bootstrap",
      resumo: "Bootstrap do super administrador da plataforma",
      alvoUid: actor.uid,
      alvoEmail: email,
      alvoNome: String(request.auth?.token.name || "Administrador"),
      actorUid: actor.uid,
      actorEmail: email,
    });
    return { ok: true, action: "created" as const };
  }

  if (action === "detalhe") {
    const payload = request.data?.payload as { uid?: string } | undefined;
    const uid = String(payload?.uid ?? "").trim();
    if (!uid) {
      throw new HttpsError("invalid-argument", "Informe o usuário.");
    }
    const authUser = await auth.getUser(uid).catch(() => null);
    if (!authUser) {
      throw new HttpsError("not-found", "Usuário não encontrado no Auth.");
    }
    const membroSnap = await db.collection(COLLECTION).doc(uid).get();
    const emailAlvo = normalizarEmail(authUser.email ?? String(membroSnap.data()?.email ?? ""));
    const historico = await historicoUsuario(db, uid, emailAlvo);
    return {
      membro: membroSnap.exists
        ? { uid, ...membroSnap.data() }
        : {
            uid,
            email: emailAlvo,
            displayName: authUser.displayName ?? emailAlvo,
            role: "membro",
            modulos: [],
            gestaoContratoIds: [],
            ativo: !authUser.disabled,
          },
      auth: {
        photoURL: authUser.photoURL ?? null,
        email: authUser.email ?? emailAlvo,
        displayName: authUser.displayName ?? membroSnap.data()?.displayName ?? emailAlvo,
        disabled: authUser.disabled,
        lastSignInTime: authUser.metadata.lastSignInTime ?? null,
        creationTime: authUser.metadata.creationTime ?? null,
      },
      historico,
    };
  }

  if (action === "list") {
    const snap = await db.collection(COLLECTION).limit(200).get();
    return {
      membros: snap.docs.map((doc) => ({ uid: doc.id, ...doc.data() })),
    };
  }

  if (action === "upsert") {
    const input = validarUpsert(request.data?.payload as UpsertMembroInput);
    if (input.role === "super_admin" && !BOOTSTRAP_SUPER_ADMIN_EMAILS.includes(actor.email)) {
      throw new HttpsError("permission-denied", "Apenas bootstrap pode criar super_admin.");
    }

    let user = await auth.getUserByEmail(input.email).catch(() => null);
    let senhaGerada: string | undefined;
    if (!user) {
      senhaGerada = input.password || senhaProvisoria();
      user = await auth.createUser({
        email: input.email,
        password: senhaGerada,
        displayName: input.displayName,
        emailVerified: true,
      });
    } else {
      await auth.updateUser(user.uid, {
        displayName: input.displayName,
        disabled: !input.ativo,
        ...(input.password ? { password: input.password } : {}),
      });
    }

    const membroRef = db.collection(COLLECTION).doc(user.uid);
    const membroSnap = await membroRef.get();
    const antes = snapshotAcesso(membroSnap.data());
    const primeiroRegistro = !membroSnap.exists;
    await membroRef.set(
      {
        email: input.email,
        displayName: input.displayName,
        role: input.role,
        modulos: input.modulos,
        gestaoContratoIds: input.gestaoContratoIds,
        ativo: input.ativo,
        atualizadoEm: FieldValue.serverTimestamp(),
        criadoPor: actor.uid,
        ...(!membroSnap.exists ? { criadoEm: FieldValue.serverTimestamp() } : {}),
      },
      { merge: true },
    );

    await sincronizarClaims(user.uid, input.role);

    const depois = snapshotAcesso({
      role: input.role,
      modulos: input.modulos,
      gestaoContratoIds: input.gestaoContratoIds,
      ativo: input.ativo,
      displayName: input.displayName,
      email: input.email,
    });
    const actorNome = actorRotulo(request, actor.email);
    await registrarAuditoria(db, {
      tipo: primeiroRegistro ? "acesso_criado" : "acesso_atualizado",
      resumo: primeiroRegistro
        ? `Conta criada com perfil ${input.role}`
        : `Permissões atualizadas (perfil ${input.role})`,
      alvoUid: user.uid,
      alvoEmail: input.email,
      alvoNome: input.displayName,
      actorUid: actor.uid,
      actorEmail: actor.email,
      actorNome,
      detalhes: { antes, depois },
    });

    return {
      ok: true,
      uid: user.uid,
      senhaProvisoria: senhaGerada,
      created: Boolean(senhaGerada),
    };
  }

  throw new HttpsError("invalid-argument", "Ação inválida.");
}