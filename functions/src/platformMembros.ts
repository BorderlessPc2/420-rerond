import { getAuth, type Auth, type UserRecord } from "firebase-admin/auth";
import {
  type DocumentData,
  FieldValue,
  getFirestore,
  type Firestore,
  type QueryDocumentSnapshot,
} from "firebase-admin/firestore";
import { HttpsError, type CallableRequest } from "firebase-functions/v2/https";
import {
  MSG_CADASTRO_INCOMPLETO,
  MSG_CONTA_SEM_PERFIL,
  MSG_EMAIL_EM_USO,
  MSG_EXCLUIR_PROPRIA,
  MSG_NAO_ENCONTRADO,
  MSG_SALVAR,
  MSG_SUPER_ADMIN,
  MSG_UID,
  ValidacaoAcessoError,
  type AcessoInformado,
  type AcessoNormalizado,
  emailValido,
  gerarSenhaProvisoria,
  listasEfetivas,
  mensagemErroAuth,
  normalizarEmail,
  validarAtualizacao,
  validarCriacao,
  validarNomeExibicao,
  validarSenhaNova,
} from "./platformMembrosValidacao";
import { enviarConviteDefinirSenha } from "./services/conviteSenha";

const COLLECTION = "platformMembros";
const AUDITORIA = "platformAuditoria";

const BOOTSTRAP_SUPER_ADMIN_EMAILS = ["borderlessrerond@gmail.com"];

async function carregarMembro(uid: string) {
  const snap = await getFirestore().collection(COLLECTION).doc(uid).get();
  return snap.exists ? snap.data() : null;
}

export async function assertPodeEscrever(request: CallableRequest) {
  if (!request.auth) {
    throw new HttpsError("unauthenticated", "Autenticação obrigatória.");
  }
  const membro = await carregarMembro(request.auth.uid);
  if (membro?.ativo && membro.role === "leitura") {
    throw new HttpsError("permission-denied", "Este acesso é somente leitura.");
  }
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

/**
 * Espelha o acesso de leitura a `solicitacoes` nas rules:
 * legado (sem doc), admin/super, ou módulo em `modulos`.
 * Callers de lista leve: Solicitações, Dashboard e Métricas.
 */
export async function assertPodeLerListaSolicitacoes(
  request: CallableRequest,
  extras: string[] = [],
) {
  if (!request.auth) {
    throw new HttpsError("unauthenticated", "Autenticação obrigatória.");
  }
  const email = normalizarEmail(request.auth.token.email ?? "");
  if (BOOTSTRAP_SUPER_ADMIN_EMAILS.includes(email)) {
    return { uid: request.auth.uid, email };
  }
  const membro = await carregarMembro(request.auth.uid);
  if (!membro) {
    return { uid: request.auth.uid, email };
  }
  if (membro.ativo === false) {
    throw new HttpsError("permission-denied", "Conta inativa.");
  }
  if (membro.role === "super_admin" || membro.role === "admin") {
    return { uid: request.auth.uid, email };
  }
  const modulos = Array.isArray(membro.modulos) ? membro.modulos.map(String) : [];
  const permitidos = new Set(["solicitacoes", "dashboard", "metricas_ia", ...extras]);
  if (modulos.some((mod) => permitidos.has(mod))) {
    return { uid: request.auth.uid, email };
  }
  throw new HttpsError("permission-denied", "Sem permissão para acessar solicitações.");
}

function codigoAuth(err: unknown): string {
  if (typeof err === "object" && err && "code" in err) {
    return String((err as { code: string }).code);
  }
  return "";
}

function httpsDeAuth(err: unknown): HttpsError {
  if (err instanceof HttpsError) return err;
  if (err instanceof ValidacaoAcessoError) {
    return new HttpsError("invalid-argument", err.message);
  }
  const mapeado = mensagemErroAuth(codigoAuth(err));
  if (mapeado) return new HttpsError(mapeado.status, mapeado.message);
  return new HttpsError("internal", MSG_SALVAR);
}

async function buscarPorEmail(auth: Auth, email: string): Promise<UserRecord | null> {
  try {
    return await auth.getUserByEmail(email);
  } catch (err) {
    if (codigoAuth(err) === "auth/user-not-found") return null;
    throw httpsDeAuth(err);
  }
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
    db.collection(AUDITORIA).where("alvoUid", "==", uid).orderBy("criadoEm", "desc").limit(80).get(),
    db.collection(AUDITORIA).where("actorUid", "==", uid).orderBy("criadoEm", "desc").limit(80).get(),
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

async function gravarPerfilNovo(
  db: Firestore,
  auth: Auth,
  uid: string,
  input: AcessoNormalizado,
  criadoPor: string,
  criadoAgora: boolean,
) {
  try {
    await db.collection(COLLECTION).doc(uid).set({
      email: input.email,
      displayName: input.displayName,
      role: input.role,
      modulos: input.modulos,
      gestaoContratoIds: input.gestaoContratoIds,
      ativo: input.ativo,
      trocarSenha: true,
      criadoEm: FieldValue.serverTimestamp(),
      atualizadoEm: FieldValue.serverTimestamp(),
      criadoPor,
    });
  } catch (err) {
    if (!criadoAgora) throw httpsDeAuth(err);
    try {
      await auth.deleteUser(uid);
    } catch {
      throw new HttpsError("internal", MSG_CONTA_SEM_PERFIL);
    }
    throw new HttpsError("internal", MSG_CADASTRO_INCOMPLETO);
  }
}

export async function handleAdminPlatformMembro(
  request: CallableRequest<{ action: string; payload?: AcessoInformado }>,
) {
  const action = String(request.data?.action ?? "").trim();
  const db = getFirestore();
  const auth = getAuth();

  if (action === "confirmarTrocaSenha") {
    if (!request.auth) {
      throw new HttpsError("unauthenticated", "Autenticação obrigatória.");
    }
    let senha: string;
    let nome: string | undefined;
    try {
      senha = validarSenhaNova(request.data?.payload?.password);
      const informado = request.data?.payload?.displayName;
      if (typeof informado === "string") {
        nome = validarNomeExibicao(informado);
      }
    } catch (err) {
      throw httpsDeAuth(err);
    }
    const uid = request.auth.uid;
    const ref = db.collection(COLLECTION).doc(uid);
    const snap = await ref.get();
    if (!snap.exists) {
      throw new HttpsError("failed-precondition", MSG_SALVAR);
    }
    const dados = snap.data() ?? {};
    if (dados.ativo === false) {
      throw new HttpsError("permission-denied", "Conta inativa.");
    }
    const displayName = nome ?? String(dados.displayName ?? "").trim();
    try {
      await auth.updateUser(uid, { password: senha, ...(displayName ? { displayName } : {}) });
    } catch (err) {
      throw httpsDeAuth(err);
    }
    await ref.set({
      trocarSenha: false,
      ...(displayName ? { displayName } : {}),
      atualizadoEm: FieldValue.serverTimestamp(),
    }, { merge: true });
    try {
      await registrarAuditoria(db, {
        tipo: "senha_trocada",
        resumo: nome ? "Nome e senha definidos no primeiro acesso" : "Senha definida no primeiro acesso",
        alvoUid: uid,
        alvoEmail: normalizarEmail(String(dados.email ?? request.auth.token.email ?? "")),
        alvoNome: displayName,
        actorUid: uid,
        actorEmail: normalizarEmail(String(request.auth.token.email ?? dados.email ?? "")),
        actorNome: displayName || String(request.auth.token.name ?? ""),
      });
    } catch (err) {
      console.error("auditoria senha_trocada", err);
    }
    return { ok: true as const };
  }

  if (action === "atualizarMeuPerfil") {
    if (!request.auth) {
      throw new HttpsError("unauthenticated", "Autenticação obrigatória.");
    }
    let nome: string;
    try {
      nome = validarNomeExibicao(request.data?.payload?.displayName);
    } catch (err) {
      throw httpsDeAuth(err);
    }
    const uid = request.auth.uid;
    const ref = db.collection(COLLECTION).doc(uid);
    const snap = await ref.get();
    const dados = snap.data() ?? {};
    if (snap.exists && dados.ativo === false) {
      throw new HttpsError("permission-denied", "Conta inativa.");
    }
    try {
      await auth.updateUser(uid, { displayName: nome });
    } catch (err) {
      throw httpsDeAuth(err);
    }
    if (snap.exists) {
      await ref.set({
        displayName: nome,
        atualizadoEm: FieldValue.serverTimestamp(),
      }, { merge: true });
    }
    const email = normalizarEmail(String(dados.email ?? request.auth.token.email ?? ""));
    try {
      await registrarAuditoria(db, {
        tipo: "perfil_atualizado",
        resumo: "Nome do perfil atualizado",
        alvoUid: uid,
        alvoEmail: email,
        alvoNome: nome,
        actorUid: uid,
        actorEmail: email,
        actorNome: nome,
      });
    } catch (err) {
      console.error("auditoria perfil_atualizado", err);
    }
    return { ok: true as const, displayName: nome };
  }

  const actor = await assertPodeGerirMembros(request);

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

  if (action === "checarEmail") {
    const email = normalizarEmail(String(request.data?.payload?.email ?? ""));
    if (!emailValido(email)) {
      throw new HttpsError("invalid-argument", "E-mail inválido.");
    }
    const bruto = request.data?.payload as (AcessoInformado & { ignorarUid?: string }) | undefined;
    const ignorarUid = String(bruto?.ignorarUid ?? bruto?.uid ?? "").trim();
    const existente = await buscarPorEmail(auth, email);
    return { existe: Boolean(existente && existente.uid !== ignorarUid) };
  }

  if (action === "create") {
    let input: AcessoNormalizado;
    try {
      input = validarCriacao(request.data?.payload ?? {});
    } catch (err) {
      throw httpsDeAuth(err);
    }
    const senha = input.password ?? gerarSenhaProvisoria();
    const existente = await buscarPorEmail(auth, input.email);
    let uid: string;
    let criadoAgora = false;
    if (existente) {
      const snap = await db.collection(COLLECTION).doc(existente.uid).get();
      if (snap.exists) {
        throw new HttpsError("already-exists", MSG_EMAIL_EM_USO);
      }
      uid = existente.uid;
      try {
        await auth.updateUser(uid, {
          displayName: input.displayName,
          password: senha,
          disabled: !input.ativo,
          emailVerified: false,
        });
      } catch (err) {
        throw httpsDeAuth(err);
      }
    } else {
      try {
        const criado = await auth.createUser({
          email: input.email,
          password: senha,
          displayName: input.displayName,
          emailVerified: false,
          disabled: !input.ativo,
        });
        uid = criado.uid;
        criadoAgora = true;
      } catch (err) {
        throw httpsDeAuth(err);
      }
    }

    await gravarPerfilNovo(db, auth, uid, input, actor.uid, criadoAgora);
    try {
      await sincronizarClaims(uid, input.role);
    } catch (err) {
      console.error("claims acesso", err);
    }
    try {
      await registrarAuditoria(db, {
        tipo: "acesso_criado",
        resumo: `Conta criada com perfil ${input.role}`,
        alvoUid: uid,
        alvoEmail: input.email,
        alvoNome: input.displayName,
        actorUid: actor.uid,
        actorEmail: actor.email,
        actorNome: actorRotulo(request, actor.email),
        detalhes: {
          antes: null,
          depois: snapshotAcesso({
            role: input.role,
            modulos: input.modulos,
            gestaoContratoIds: input.gestaoContratoIds,
            ativo: input.ativo,
            displayName: input.displayName,
            email: input.email,
          }),
        },
      });
    } catch (err) {
      console.error("auditoria acesso_criado", err);
    }
    const conviteEnviado = input.ativo ? await enviarConviteDefinirSenha(input.email) : false;
    return {
      ok: true as const,
      uid,
      created: true as const,
      conviteEnviado,
      ...(conviteEnviado ? {} : { senhaProvisoria: senha }),
    };
  }

  if (action === "update") {
    const payload = request.data?.payload ?? {};
    const uidPedido = String(payload.uid ?? "").trim();
    if (!uidPedido) {
      throw new HttpsError("invalid-argument", MSG_UID);
    }
    const previa = await db.collection(COLLECTION).doc(uidPedido).get();
    const papelAtual = String(previa.data()?.role ?? "");
    if (papelAtual === "super_admin" && String(payload.role ?? "") !== "super_admin") {
      throw new HttpsError("permission-denied", MSG_SUPER_ADMIN);
    }
    let input: AcessoNormalizado & { uid: string };
    try {
      input = validarAtualizacao(payload);
    } catch (err) {
      throw httpsDeAuth(err);
    }
    if (input.role === "super_admin" && papelAtual !== "super_admin" && !BOOTSTRAP_SUPER_ADMIN_EMAILS.includes(actor.email)) {
      throw new HttpsError("permission-denied", "Apenas bootstrap pode criar super_admin.");
    }

    let authUser: UserRecord;
    try {
      authUser = await auth.getUser(input.uid);
    } catch (err) {
      if (codigoAuth(err) === "auth/user-not-found") {
        throw new HttpsError("not-found", MSG_NAO_ENCONTRADO);
      }
      throw httpsDeAuth(err);
    }

    const membroRef = db.collection(COLLECTION).doc(input.uid);
    const membroSnap = await membroRef.get();
    const antes = snapshotAcesso(membroSnap.data());
    const emailAtual = normalizarEmail(authUser.email ?? "");
    if (input.email !== emailAtual) {
      const outro = await buscarPorEmail(auth, input.email);
      if (outro && outro.uid !== input.uid) {
        throw new HttpsError("already-exists", MSG_EMAIL_EM_USO);
      }
    }

    const estavaAtivo = membroSnap.exists ? membroSnap.data()?.ativo !== false : !authUser.disabled;
    try {
      await auth.updateUser(input.uid, {
        displayName: input.displayName,
        email: input.email,
        disabled: !input.ativo,
        ...(input.password ? { password: input.password } : {}),
      });
    } catch (err) {
      throw httpsDeAuth(err);
    }
    if (estavaAtivo && !input.ativo) {
      await auth.revokeRefreshTokens(input.uid);
    }

    const listas = listasEfetivas(input, membroSnap.data());
    await membroRef.set({
      email: input.email,
      displayName: input.displayName,
      role: input.role,
      modulos: listas.modulos,
      gestaoContratoIds: listas.gestaoContratoIds,
      ativo: input.ativo,
      atualizadoEm: FieldValue.serverTimestamp(),
      ...(input.password ? { trocarSenha: true } : {}),
    }, { merge: true });

    try {
      await sincronizarClaims(input.uid, input.role);
    } catch (err) {
      console.error("claims acesso", err);
    }
    try {
      await registrarAuditoria(db, {
        tipo: "acesso_atualizado",
        resumo: estavaAtivo && !input.ativo
          ? "Conta inativada"
          : !estavaAtivo && input.ativo
            ? "Conta reativada"
            : `Permissões atualizadas (perfil ${input.role})`,
        alvoUid: input.uid,
        alvoEmail: input.email,
        alvoNome: input.displayName,
        actorUid: actor.uid,
        actorEmail: actor.email,
        actorNome: actorRotulo(request, actor.email),
        detalhes: {
          antes,
          depois: snapshotAcesso({
            role: input.role,
            modulos: listas.modulos,
            gestaoContratoIds: listas.gestaoContratoIds,
            ativo: input.ativo,
            displayName: input.displayName,
            email: input.email,
          }),
        },
      });
    } catch (err) {
      console.error("auditoria acesso_atualizado", err);
    }
    const conviteEnviado = input.password
      ? await enviarConviteDefinirSenha(input.email)
      : false;
    return {
      ok: true as const,
      uid: input.uid,
      senhaDefinida: Boolean(input.password),
      conviteEnviado,
    };
  }

  if (action === "reenviarConvite") {
    const uid = String(request.data?.payload?.uid ?? "").trim();
    if (!uid) {
      throw new HttpsError("invalid-argument", MSG_UID);
    }
    let authUser: UserRecord;
    try {
      authUser = await auth.getUser(uid);
    } catch (err) {
      if (codigoAuth(err) === "auth/user-not-found") {
        throw new HttpsError("not-found", MSG_NAO_ENCONTRADO);
      }
      throw httpsDeAuth(err);
    }
    const email = normalizarEmail(authUser.email ?? "");
    if (!emailValido(email)) {
      throw new HttpsError("failed-precondition", MSG_SALVAR);
    }
    const conviteEnviado = await enviarConviteDefinirSenha(email);
    return { ok: true as const, conviteEnviado };
  }

  if (action === "excluir") {
    const uid = String(request.data?.payload?.uid ?? "").trim();
    if (!uid) {
      throw new HttpsError("invalid-argument", MSG_UID);
    }
    if (uid === actor.uid) {
      throw new HttpsError("failed-precondition", MSG_EXCLUIR_PROPRIA);
    }
    const membroRef = db.collection(COLLECTION).doc(uid);
    const membroSnap = await membroRef.get();
    let authUser: UserRecord | null = null;
    try {
      authUser = await auth.getUser(uid);
    } catch (err) {
      if (codigoAuth(err) !== "auth/user-not-found") throw httpsDeAuth(err);
    }
    if (!authUser && !membroSnap.exists) {
      throw new HttpsError("not-found", MSG_NAO_ENCONTRADO);
    }
    const papelAlvo = String(membroSnap.data()?.role ?? "");
    if (papelAlvo === "super_admin") {
      throw new HttpsError("permission-denied", MSG_SUPER_ADMIN);
    }
    const alvoEmail = normalizarEmail(authUser?.email ?? String(membroSnap.data()?.email ?? ""));
    const alvoNome = String(authUser?.displayName ?? membroSnap.data()?.displayName ?? alvoEmail);
    if (authUser) {
      try {
        await auth.deleteUser(uid);
      } catch (err) {
        if (codigoAuth(err) !== "auth/user-not-found") throw httpsDeAuth(err);
      }
    }
    if (membroSnap.exists) {
      await membroRef.delete();
    }
    try {
      await registrarAuditoria(db, {
        tipo: "acesso_excluido",
        resumo: "Conta excluída",
        alvoUid: uid,
        alvoEmail,
        alvoNome,
        actorUid: actor.uid,
        actorEmail: actor.email,
        actorNome: actorRotulo(request, actor.email),
      });
    } catch (err) {
      console.error("auditoria acesso_excluido", err);
    }
    return { ok: true as const };
  }

  throw new HttpsError("invalid-argument", "Ação inválida.");
}