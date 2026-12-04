"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.assertPodeGerirMembros = assertPodeGerirMembros;
exports.handleAdminPlatformMembro = handleAdminPlatformMembro;
const auth_1 = require("firebase-admin/auth");
const firestore_1 = require("firebase-admin/firestore");
const https_1 = require("firebase-functions/v2/https");
const node_crypto_1 = require("node:crypto");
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
function normalizarEmail(email) {
    return email.trim().toLowerCase();
}
async function carregarMembro(uid) {
    const snap = await (0, firestore_1.getFirestore)().collection(COLLECTION).doc(uid).get();
    return snap.exists ? snap.data() : null;
}
async function assertPodeGerirMembros(request) {
    if (!request.auth) {
        throw new https_1.HttpsError("unauthenticated", "Autenticação obrigatória.");
    }
    const email = normalizarEmail(request.auth.token.email ?? "");
    const membro = await carregarMembro(request.auth.uid);
    if (membro?.ativo && (membro.role === "super_admin" || membro.role === "admin")) {
        return { uid: request.auth.uid, email };
    }
    if (BOOTSTRAP_SUPER_ADMIN_EMAILS.includes(email)) {
        return { uid: request.auth.uid, email };
    }
    throw new https_1.HttpsError("permission-denied", "Sem permissão para gerir acessos.");
}
function senhaProvisoria() {
    return `Rx${(0, node_crypto_1.randomBytes)(9).toString("base64url")}!`;
}
function validarUpsert(input) {
    const email = normalizarEmail(input.email);
    if (!email.includes("@")) {
        throw new https_1.HttpsError("invalid-argument", "E-mail inválido.");
    }
    const displayName = String(input.displayName ?? "").trim().slice(0, 120);
    if (!displayName) {
        throw new https_1.HttpsError("invalid-argument", "Informe o nome.");
    }
    const role = String(input.role ?? "membro");
    if (!ROLES_VALIDOS.has(role)) {
        throw new https_1.HttpsError("invalid-argument", "Perfil inválido.");
    }
    const modulos = Array.isArray(input.modulos)
        ? [...new Set(input.modulos.map((m) => String(m).trim()).filter((m) => MODULOS_VALIDOS.has(m)))]
        : [];
    const gestaoContratoIds = Array.isArray(input.gestaoContratoIds)
        ? [...new Set(input.gestaoContratoIds.map((id) => String(id).trim()).filter(Boolean).slice(0, 80))]
        : [];
    if (role === "membro" && modulos.includes("gestao_contratos") && gestaoContratoIds.length === 0) {
        throw new https_1.HttpsError("invalid-argument", "Selecione pelo menos um contrato para gestão restrita.");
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
async function handleAdminPlatformMembro(request) {
    const actor = await assertPodeGerirMembros(request);
    const action = String(request.data?.action ?? "").trim();
    const db = (0, firestore_1.getFirestore)();
    const auth = (0, auth_1.getAuth)();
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
        const input = validarUpsert(request.data?.payload);
        if (input.role === "super_admin" && !BOOTSTRAP_SUPER_ADMIN_EMAILS.includes(actor.email)) {
            throw new https_1.HttpsError("permission-denied", "Apenas bootstrap pode criar super_admin.");
        }
        let user = await auth.getUserByEmail(input.email).catch(() => null);
        let senhaGerada;
        if (!user) {
            senhaGerada = input.password || senhaProvisoria();
            user = await auth.createUser({
                email: input.email,
                password: senhaGerada,
                displayName: input.displayName,
                emailVerified: true,
            });
        }
        else {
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
        await membroRef.set({
            email: input.email,
            displayName: input.displayName,
            role: input.role,
            modulos: input.modulos,
            gestaoContratoIds: input.gestaoContratoIds,
            ativo: input.ativo,
            atualizadoEm: firestore_1.FieldValue.serverTimestamp(),
            criadoPor: actor.uid,
            ...(!membroSnap.exists ? { criadoEm: firestore_1.FieldValue.serverTimestamp() } : {}),
        }, { merge: true });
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
    throw new https_1.HttpsError("invalid-argument", "Ação inválida.");
}
//# sourceMappingURL=platformMembros.js.map