"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.assertPodeEscrever = assertPodeEscrever;
exports.assertPodeGerirMembros = assertPodeGerirMembros;
exports.assertPodeLerListaSolicitacoes = assertPodeLerListaSolicitacoes;
exports.handleAdminPlatformMembro = handleAdminPlatformMembro;
const auth_1 = require("firebase-admin/auth");
const firestore_1 = require("firebase-admin/firestore");
const https_1 = require("firebase-functions/v2/https");
const platformMembrosValidacao_1 = require("./platformMembrosValidacao");
const conviteSenha_1 = require("./services/conviteSenha");
const COLLECTION = "platformMembros";
const AUDITORIA = "platformAuditoria";
const BOOTSTRAP_SUPER_ADMIN_EMAILS = ["borderlessrerond@gmail.com"];
async function carregarMembro(uid) {
    const snap = await (0, firestore_1.getFirestore)().collection(COLLECTION).doc(uid).get();
    return snap.exists ? snap.data() : null;
}
async function assertPodeEscrever(request) {
    if (!request.auth) {
        throw new https_1.HttpsError("unauthenticated", "Autenticação obrigatória.");
    }
    const membro = await carregarMembro(request.auth.uid);
    if (membro?.ativo && membro.role === "leitura") {
        throw new https_1.HttpsError("permission-denied", "Este acesso é somente leitura.");
    }
}
async function assertPodeGerirMembros(request) {
    if (!request.auth) {
        throw new https_1.HttpsError("unauthenticated", "Autenticação obrigatória.");
    }
    const email = (0, platformMembrosValidacao_1.normalizarEmail)(request.auth.token.email ?? "");
    const membro = await carregarMembro(request.auth.uid);
    if (membro?.ativo && (membro.role === "super_admin" || membro.role === "admin")) {
        return { uid: request.auth.uid, email };
    }
    if (BOOTSTRAP_SUPER_ADMIN_EMAILS.includes(email)) {
        return { uid: request.auth.uid, email };
    }
    throw new https_1.HttpsError("permission-denied", "Sem permissão para gerir acessos.");
}
/**
 * Espelha o acesso de leitura a `solicitacoes` nas rules:
 * legado (sem doc), admin/super, ou módulo em `modulos`.
 * Callers de lista leve: Solicitações, Dashboard e Métricas.
 */
async function assertPodeLerListaSolicitacoes(request, extras = []) {
    if (!request.auth) {
        throw new https_1.HttpsError("unauthenticated", "Autenticação obrigatória.");
    }
    const email = (0, platformMembrosValidacao_1.normalizarEmail)(request.auth.token.email ?? "");
    if (BOOTSTRAP_SUPER_ADMIN_EMAILS.includes(email)) {
        return { uid: request.auth.uid, email };
    }
    const membro = await carregarMembro(request.auth.uid);
    if (!membro) {
        return { uid: request.auth.uid, email };
    }
    if (membro.ativo === false) {
        throw new https_1.HttpsError("permission-denied", "Conta inativa.");
    }
    if (membro.role === "super_admin" || membro.role === "admin") {
        return { uid: request.auth.uid, email };
    }
    const modulos = Array.isArray(membro.modulos) ? membro.modulos.map(String) : [];
    const permitidos = new Set(["solicitacoes", "dashboard", "metricas_ia", ...extras]);
    if (modulos.some((mod) => permitidos.has(mod))) {
        return { uid: request.auth.uid, email };
    }
    throw new https_1.HttpsError("permission-denied", "Sem permissão para acessar solicitações.");
}
function codigoAuth(err) {
    if (typeof err === "object" && err && "code" in err) {
        return String(err.code);
    }
    return "";
}
function httpsDeAuth(err) {
    if (err instanceof https_1.HttpsError)
        return err;
    if (err instanceof platformMembrosValidacao_1.ValidacaoAcessoError) {
        return new https_1.HttpsError("invalid-argument", err.message);
    }
    const mapeado = (0, platformMembrosValidacao_1.mensagemErroAuth)(codigoAuth(err));
    if (mapeado)
        return new https_1.HttpsError(mapeado.status, mapeado.message);
    return new https_1.HttpsError("internal", platformMembrosValidacao_1.MSG_SALVAR);
}
async function buscarPorEmail(auth, email) {
    try {
        return await auth.getUserByEmail(email);
    }
    catch (err) {
        if (codigoAuth(err) === "auth/user-not-found")
            return null;
        throw httpsDeAuth(err);
    }
}
async function sincronizarClaims(uid, role) {
    await (0, auth_1.getAuth)().setCustomUserClaims(uid, {
        platformRole: role,
        platformAccess: true,
    });
}
function snapshotAcesso(data) {
    if (!data)
        return null;
    return {
        role: data.role,
        modulos: Array.isArray(data.modulos) ? data.modulos : [],
        gestaoContratoIds: Array.isArray(data.gestaoContratoIds) ? data.gestaoContratoIds : [],
        ativo: data.ativo !== false,
        displayName: data.displayName,
        email: data.email,
    };
}
async function registrarAuditoria(db, entry) {
    await db.collection(AUDITORIA).add({
        ...entry,
        criadoEm: firestore_1.FieldValue.serverTimestamp(),
    });
}
function serializarTimestamp(value) {
    if (!value)
        return null;
    if (typeof value === "string")
        return value;
    const maybe = value;
    if (typeof maybe.toDate === "function") {
        return maybe.toDate().toISOString();
    }
    return null;
}
async function historicoUsuario(db, uid, email) {
    const [porAlvo, porAutor, movEmail, movUid] = await Promise.all([
        db.collection(AUDITORIA).where("alvoUid", "==", uid).limit(80).get(),
        db.collection(AUDITORIA).where("actorUid", "==", uid).limit(80).get(),
        db.collection("gestaoMovimentos").where("autor", "==", email).limit(40).get().catch(() => null),
        db.collection("gestaoMovimentos").where("autor", "==", uid).limit(40).get().catch(() => null),
    ]);
    const map = new Map();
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
    const movimentos = new Map();
    for (const snap of [movEmail, movUid]) {
        if (!snap)
            continue;
        for (const doc of snap.docs)
            movimentos.set(doc.id, doc);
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
function actorRotulo(request, email) {
    const name = String(request.auth?.token.name ?? "").trim();
    return name || email;
}
async function gravarPerfilNovo(db, auth, uid, input, criadoPor, criadoAgora) {
    try {
        await db.collection(COLLECTION).doc(uid).set({
            email: input.email,
            displayName: input.displayName,
            role: input.role,
            modulos: input.modulos,
            gestaoContratoIds: input.gestaoContratoIds,
            ativo: input.ativo,
            trocarSenha: true,
            criadoEm: firestore_1.FieldValue.serverTimestamp(),
            atualizadoEm: firestore_1.FieldValue.serverTimestamp(),
            criadoPor,
        });
    }
    catch (err) {
        if (!criadoAgora)
            throw httpsDeAuth(err);
        try {
            await auth.deleteUser(uid);
        }
        catch {
            throw new https_1.HttpsError("internal", platformMembrosValidacao_1.MSG_CONTA_SEM_PERFIL);
        }
        throw new https_1.HttpsError("internal", platformMembrosValidacao_1.MSG_CADASTRO_INCOMPLETO);
    }
}
async function handleAdminPlatformMembro(request) {
    const action = String(request.data?.action ?? "").trim();
    const db = (0, firestore_1.getFirestore)();
    const auth = (0, auth_1.getAuth)();
    if (action === "confirmarTrocaSenha") {
        if (!request.auth) {
            throw new https_1.HttpsError("unauthenticated", "Autenticação obrigatória.");
        }
        let senha;
        try {
            senha = (0, platformMembrosValidacao_1.validarSenhaNova)(request.data?.payload?.password);
        }
        catch (err) {
            throw httpsDeAuth(err);
        }
        const uid = request.auth.uid;
        const ref = db.collection(COLLECTION).doc(uid);
        const snap = await ref.get();
        if (!snap.exists) {
            throw new https_1.HttpsError("failed-precondition", platformMembrosValidacao_1.MSG_SALVAR);
        }
        try {
            await auth.updateUser(uid, { password: senha });
        }
        catch (err) {
            throw httpsDeAuth(err);
        }
        const dados = snap.data() ?? {};
        await ref.set({
            trocarSenha: false,
            atualizadoEm: firestore_1.FieldValue.serverTimestamp(),
        }, { merge: true });
        try {
            await registrarAuditoria(db, {
                tipo: "senha_trocada",
                resumo: "Senha definida no primeiro acesso",
                alvoUid: uid,
                alvoEmail: (0, platformMembrosValidacao_1.normalizarEmail)(String(dados.email ?? request.auth.token.email ?? "")),
                alvoNome: String(dados.displayName ?? ""),
                actorUid: uid,
                actorEmail: (0, platformMembrosValidacao_1.normalizarEmail)(String(request.auth.token.email ?? dados.email ?? "")),
                actorNome: String(dados.displayName ?? request.auth.token.name ?? ""),
            });
        }
        catch (err) {
            console.error("auditoria senha_trocada", err);
        }
        return { ok: true };
    }
    const actor = await assertPodeGerirMembros(request);
    if (action === "bootstrapSelf") {
        const email = actor.email;
        if (!BOOTSTRAP_SUPER_ADMIN_EMAILS.includes(email)) {
            throw new https_1.HttpsError("permission-denied", "E-mail não autorizado ao bootstrap.");
        }
        const ref = db.collection(COLLECTION).doc(actor.uid);
        const existing = await ref.get();
        if (existing.exists) {
            return { ok: true, action: "exists" };
        }
        await ref.set({
            email,
            displayName: request.auth?.token.name || "Administrador",
            role: "super_admin",
            modulos: [],
            gestaoContratoIds: [],
            ativo: true,
            criadoEm: firestore_1.FieldValue.serverTimestamp(),
            atualizadoEm: firestore_1.FieldValue.serverTimestamp(),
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
        return { ok: true, action: "created" };
    }
    if (action === "detalhe") {
        const payload = request.data?.payload;
        const uid = String(payload?.uid ?? "").trim();
        if (!uid) {
            throw new https_1.HttpsError("invalid-argument", "Informe o usuário.");
        }
        const authUser = await auth.getUser(uid).catch(() => null);
        if (!authUser) {
            throw new https_1.HttpsError("not-found", "Usuário não encontrado no Auth.");
        }
        const membroSnap = await db.collection(COLLECTION).doc(uid).get();
        const emailAlvo = (0, platformMembrosValidacao_1.normalizarEmail)(authUser.email ?? String(membroSnap.data()?.email ?? ""));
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
        const email = (0, platformMembrosValidacao_1.normalizarEmail)(String(request.data?.payload?.email ?? ""));
        if (!(0, platformMembrosValidacao_1.emailValido)(email)) {
            throw new https_1.HttpsError("invalid-argument", "E-mail inválido.");
        }
        const bruto = request.data?.payload;
        const ignorarUid = String(bruto?.ignorarUid ?? bruto?.uid ?? "").trim();
        const existente = await buscarPorEmail(auth, email);
        return { existe: Boolean(existente && existente.uid !== ignorarUid) };
    }
    if (action === "create") {
        let input;
        try {
            input = (0, platformMembrosValidacao_1.validarCriacao)(request.data?.payload ?? {});
        }
        catch (err) {
            throw httpsDeAuth(err);
        }
        const senha = input.password ?? (0, platformMembrosValidacao_1.gerarSenhaProvisoria)();
        const existente = await buscarPorEmail(auth, input.email);
        let uid;
        let criadoAgora = false;
        if (existente) {
            const snap = await db.collection(COLLECTION).doc(existente.uid).get();
            if (snap.exists) {
                throw new https_1.HttpsError("already-exists", platformMembrosValidacao_1.MSG_EMAIL_EM_USO);
            }
            uid = existente.uid;
            try {
                await auth.updateUser(uid, {
                    displayName: input.displayName,
                    password: senha,
                    disabled: !input.ativo,
                    emailVerified: false,
                });
            }
            catch (err) {
                throw httpsDeAuth(err);
            }
        }
        else {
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
            }
            catch (err) {
                throw httpsDeAuth(err);
            }
        }
        await gravarPerfilNovo(db, auth, uid, input, actor.uid, criadoAgora);
        try {
            await sincronizarClaims(uid, input.role);
        }
        catch (err) {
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
        }
        catch (err) {
            console.error("auditoria acesso_criado", err);
        }
        const conviteEnviado = input.ativo ? await (0, conviteSenha_1.enviarConviteDefinirSenha)(input.email) : false;
        return {
            ok: true,
            uid,
            created: true,
            conviteEnviado,
            ...(conviteEnviado ? {} : { senhaProvisoria: senha }),
        };
    }
    if (action === "update") {
        const payload = request.data?.payload ?? {};
        const uidPedido = String(payload.uid ?? "").trim();
        if (!uidPedido) {
            throw new https_1.HttpsError("invalid-argument", platformMembrosValidacao_1.MSG_UID);
        }
        const previa = await db.collection(COLLECTION).doc(uidPedido).get();
        const papelAtual = String(previa.data()?.role ?? "");
        if (papelAtual === "super_admin" && String(payload.role ?? "") !== "super_admin") {
            throw new https_1.HttpsError("permission-denied", platformMembrosValidacao_1.MSG_SUPER_ADMIN);
        }
        let input;
        try {
            input = (0, platformMembrosValidacao_1.validarAtualizacao)(payload);
        }
        catch (err) {
            throw httpsDeAuth(err);
        }
        if (input.role === "super_admin" && papelAtual !== "super_admin" && !BOOTSTRAP_SUPER_ADMIN_EMAILS.includes(actor.email)) {
            throw new https_1.HttpsError("permission-denied", "Apenas bootstrap pode criar super_admin.");
        }
        let authUser;
        try {
            authUser = await auth.getUser(input.uid);
        }
        catch (err) {
            if (codigoAuth(err) === "auth/user-not-found") {
                throw new https_1.HttpsError("not-found", platformMembrosValidacao_1.MSG_NAO_ENCONTRADO);
            }
            throw httpsDeAuth(err);
        }
        const membroRef = db.collection(COLLECTION).doc(input.uid);
        const membroSnap = await membroRef.get();
        const antes = snapshotAcesso(membroSnap.data());
        const emailAtual = (0, platformMembrosValidacao_1.normalizarEmail)(authUser.email ?? "");
        if (input.email !== emailAtual) {
            const outro = await buscarPorEmail(auth, input.email);
            if (outro && outro.uid !== input.uid) {
                throw new https_1.HttpsError("already-exists", platformMembrosValidacao_1.MSG_EMAIL_EM_USO);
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
        }
        catch (err) {
            throw httpsDeAuth(err);
        }
        if (estavaAtivo && !input.ativo) {
            await auth.revokeRefreshTokens(input.uid);
        }
        const listas = (0, platformMembrosValidacao_1.listasEfetivas)(input, membroSnap.data());
        await membroRef.set({
            email: input.email,
            displayName: input.displayName,
            role: input.role,
            modulos: listas.modulos,
            gestaoContratoIds: listas.gestaoContratoIds,
            ativo: input.ativo,
            atualizadoEm: firestore_1.FieldValue.serverTimestamp(),
            ...(input.password ? { trocarSenha: true } : {}),
        }, { merge: true });
        try {
            await sincronizarClaims(input.uid, input.role);
        }
        catch (err) {
            console.error("claims acesso", err);
        }
        try {
            await registrarAuditoria(db, {
                tipo: "acesso_atualizado",
                resumo: `Permissões atualizadas (perfil ${input.role})`,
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
        }
        catch (err) {
            console.error("auditoria acesso_atualizado", err);
        }
        const conviteEnviado = input.password
            ? await (0, conviteSenha_1.enviarConviteDefinirSenha)(input.email)
            : false;
        return {
            ok: true,
            uid: input.uid,
            senhaDefinida: Boolean(input.password),
            conviteEnviado,
        };
    }
    if (action === "reenviarConvite") {
        const uid = String(request.data?.payload?.uid ?? "").trim();
        if (!uid) {
            throw new https_1.HttpsError("invalid-argument", platformMembrosValidacao_1.MSG_UID);
        }
        let authUser;
        try {
            authUser = await auth.getUser(uid);
        }
        catch (err) {
            if (codigoAuth(err) === "auth/user-not-found") {
                throw new https_1.HttpsError("not-found", platformMembrosValidacao_1.MSG_NAO_ENCONTRADO);
            }
            throw httpsDeAuth(err);
        }
        const email = (0, platformMembrosValidacao_1.normalizarEmail)(authUser.email ?? "");
        if (!(0, platformMembrosValidacao_1.emailValido)(email)) {
            throw new https_1.HttpsError("failed-precondition", platformMembrosValidacao_1.MSG_SALVAR);
        }
        const conviteEnviado = await (0, conviteSenha_1.enviarConviteDefinirSenha)(email);
        return { ok: true, conviteEnviado };
    }
    if (action === "excluir") {
        const uid = String(request.data?.payload?.uid ?? "").trim();
        if (!uid) {
            throw new https_1.HttpsError("invalid-argument", platformMembrosValidacao_1.MSG_UID);
        }
        if (uid === actor.uid) {
            throw new https_1.HttpsError("failed-precondition", platformMembrosValidacao_1.MSG_EXCLUIR_PROPRIA);
        }
        const membroRef = db.collection(COLLECTION).doc(uid);
        const membroSnap = await membroRef.get();
        let authUser = null;
        try {
            authUser = await auth.getUser(uid);
        }
        catch (err) {
            if (codigoAuth(err) !== "auth/user-not-found")
                throw httpsDeAuth(err);
        }
        if (!authUser && !membroSnap.exists) {
            throw new https_1.HttpsError("not-found", platformMembrosValidacao_1.MSG_NAO_ENCONTRADO);
        }
        const papelAlvo = String(membroSnap.data()?.role ?? "");
        if (papelAlvo === "super_admin") {
            throw new https_1.HttpsError("permission-denied", platformMembrosValidacao_1.MSG_SUPER_ADMIN);
        }
        const alvoEmail = (0, platformMembrosValidacao_1.normalizarEmail)(authUser?.email ?? String(membroSnap.data()?.email ?? ""));
        const alvoNome = String(authUser?.displayName ?? membroSnap.data()?.displayName ?? alvoEmail);
        if (authUser) {
            try {
                await auth.deleteUser(uid);
            }
            catch (err) {
                if (codigoAuth(err) !== "auth/user-not-found")
                    throw httpsDeAuth(err);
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
        }
        catch (err) {
            console.error("auditoria acesso_excluido", err);
        }
        return { ok: true };
    }
    throw new https_1.HttpsError("invalid-argument", "Ação inválida.");
}
//# sourceMappingURL=platformMembros.js.map