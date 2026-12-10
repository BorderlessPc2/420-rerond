"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.ValidacaoAcessoError = exports.MODULOS_VALIDOS = exports.MSG_EXCLUIR_PROPRIA = exports.MSG_CONTA_SEM_PERFIL = exports.MSG_CADASTRO_INCOMPLETO = exports.MSG_SALVAR = exports.MSG_PERFIL = exports.MSG_SUPER_ADMIN = exports.MSG_NAO_ENCONTRADO = exports.MSG_UID = exports.MSG_CONTRATO = exports.MSG_MODULO = exports.MSG_SENHA = exports.MSG_NOME_LONGO = exports.MSG_NOME = exports.MSG_EMAIL_EM_USO = exports.MSG_EMAIL_INVALIDO = void 0;
exports.normalizarEmail = normalizarEmail;
exports.emailValido = emailValido;
exports.gerarSenhaProvisoria = gerarSenhaProvisoria;
exports.mensagemErroAuth = mensagemErroAuth;
exports.papelComEscopo = papelComEscopo;
exports.listasEfetivas = listasEfetivas;
exports.validarCriacao = validarCriacao;
exports.validarAtualizacao = validarAtualizacao;
exports.validarSenhaNova = validarSenhaNova;
const node_crypto_1 = require("node:crypto");
exports.MSG_EMAIL_INVALIDO = "E-mail inválido.";
exports.MSG_EMAIL_EM_USO = "Já existe uma conta com este e-mail.";
exports.MSG_NOME = "Informe o nome.";
exports.MSG_NOME_LONGO = "O nome pode ter no máximo 120 caracteres.";
exports.MSG_SENHA = "A senha precisa ter entre 8 e 128 caracteres.";
exports.MSG_MODULO = "Selecione pelo menos um módulo.";
exports.MSG_CONTRATO = "Selecione pelo menos um contrato para a gestão.";
exports.MSG_UID = "Informe o usuário.";
exports.MSG_NAO_ENCONTRADO = "Usuário não encontrado.";
exports.MSG_SUPER_ADMIN = "Esta conta permanece como super administrador.";
exports.MSG_PERFIL = "Perfil inválido.";
exports.MSG_SALVAR = "Não foi possível salvar o acesso.";
exports.MSG_CADASTRO_INCOMPLETO = "Não foi possível concluir o cadastro. A conta não foi criada.";
exports.MSG_CONTA_SEM_PERFIL = "A conta ficou sem perfil. Tente criar de novo com o mesmo e-mail.";
exports.MSG_EXCLUIR_PROPRIA = "Você não pode excluir a própria conta.";
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
exports.MODULOS_VALIDOS = [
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
];
const MODULOS = new Set(exports.MODULOS_VALIDOS);
class ValidacaoAcessoError extends Error {
    constructor(message) {
        super(message);
        this.name = "ValidacaoAcessoError";
    }
}
exports.ValidacaoAcessoError = ValidacaoAcessoError;
function normalizarEmail(email) {
    return email.trim().toLowerCase();
}
function emailValido(email) {
    return EMAIL_RE.test(email);
}
function gerarSenhaProvisoria() {
    return `Rx${(0, node_crypto_1.randomBytes)(9).toString("base64url")}!`;
}
function mensagemErroAuth(code) {
    if (code === "auth/email-already-exists") {
        return { status: "already-exists", message: exports.MSG_EMAIL_EM_USO };
    }
    if (code === "auth/invalid-email") {
        return { status: "invalid-argument", message: exports.MSG_EMAIL_INVALIDO };
    }
    if (code === "auth/weak-password") {
        return { status: "invalid-argument", message: exports.MSG_SENHA };
    }
    if (code === "auth/user-not-found") {
        return { status: "not-found", message: exports.MSG_NAO_ENCONTRADO };
    }
    return null;
}
function senhaOpcional(password) {
    const texto = password?.trim() ?? "";
    if (!texto)
        return undefined;
    if (texto.length < 8 || texto.length > 128) {
        throw new ValidacaoAcessoError(exports.MSG_SENHA);
    }
    return texto;
}
function listas(input) {
    const modulos = Array.isArray(input.modulos)
        ? [...new Set(input.modulos.map((item) => String(item).trim()).filter((item) => MODULOS.has(item)))]
        : [];
    const gestaoContratoIds = Array.isArray(input.gestaoContratoIds)
        ? [...new Set(input.gestaoContratoIds.map((item) => String(item).trim()).filter(Boolean))].slice(0, 80)
        : [];
    return { modulos, gestaoContratoIds };
}
function papelComEscopo(role) {
    return role === "membro" || role === "leitura";
}
function listasEfetivas(input, existente) {
    if (papelComEscopo(input.role)) {
        return { modulos: input.modulos, gestaoContratoIds: input.gestaoContratoIds };
    }
    return {
        modulos: Array.isArray(existente?.modulos) ? existente.modulos.map(String) : [],
        gestaoContratoIds: Array.isArray(existente?.gestaoContratoIds)
            ? existente.gestaoContratoIds.map(String)
            : [],
    };
}
function exigirEscopoMembro(acesso) {
    if (acesso.modulos.length === 0) {
        throw new ValidacaoAcessoError(exports.MSG_MODULO);
    }
    if (acesso.modulos.includes("gestao_contratos") && acesso.gestaoContratoIds.length === 0) {
        throw new ValidacaoAcessoError(exports.MSG_CONTRATO);
    }
}
function normalizarBase(input, papeis) {
    const email = normalizarEmail(String(input.email ?? ""));
    if (!emailValido(email)) {
        throw new ValidacaoAcessoError(exports.MSG_EMAIL_INVALIDO);
    }
    const displayName = String(input.displayName ?? "").trim();
    if (!displayName) {
        throw new ValidacaoAcessoError(exports.MSG_NOME);
    }
    if (displayName.length > 120) {
        throw new ValidacaoAcessoError(exports.MSG_NOME_LONGO);
    }
    const role = String(input.role ?? "");
    if (!papeis.includes(role)) {
        throw new ValidacaoAcessoError(exports.MSG_PERFIL);
    }
    const { modulos, gestaoContratoIds } = listas(input);
    return {
        email,
        displayName,
        role: role,
        modulos,
        gestaoContratoIds,
        ativo: input.ativo !== false,
        password: senhaOpcional(input.password),
    };
}
function validarCriacao(input) {
    const acesso = normalizarBase(input, ["admin", "membro", "leitura"]);
    if (acesso.role === "admin") {
        return { ...acesso, modulos: [], gestaoContratoIds: [] };
    }
    if (papelComEscopo(acesso.role))
        exigirEscopoMembro(acesso);
    return acesso;
}
function validarAtualizacao(input) {
    const uid = String(input.uid ?? "").trim();
    if (!uid) {
        throw new ValidacaoAcessoError(exports.MSG_UID);
    }
    const acesso = normalizarBase(input, ["super_admin", "admin", "membro", "leitura"]);
    if (papelComEscopo(acesso.role)) {
        exigirEscopoMembro(acesso);
    }
    return { ...acesso, uid };
}
function validarSenhaNova(password) {
    const texto = password?.trim() ?? "";
    if (texto.length < 8 || texto.length > 128) {
        throw new ValidacaoAcessoError(exports.MSG_SENHA);
    }
    return texto;
}
//# sourceMappingURL=platformMembrosValidacao.js.map