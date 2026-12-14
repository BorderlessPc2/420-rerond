import { randomBytes } from "node:crypto";

export const MSG_EMAIL_INVALIDO = "E-mail inválido.";
export const MSG_EMAIL_EM_USO = "Já existe uma conta com este e-mail.";
export const MSG_NOME = "Informe o nome.";
export const MSG_NOME_LONGO = "O nome pode ter no máximo 120 caracteres.";
export const MSG_SENHA = "A senha precisa ter entre 8 e 128 caracteres.";
export const MSG_MODULO = "Selecione pelo menos um módulo.";
export const MSG_CONTRATO = "Selecione pelo menos um contrato para a gestão.";
export const MSG_UID = "Informe o usuário.";
export const MSG_NAO_ENCONTRADO = "Usuário não encontrado.";
export const MSG_SUPER_ADMIN = "Esta conta permanece como super administrador.";
export const MSG_PERFIL = "Perfil inválido.";
export const MSG_SALVAR = "Não foi possível salvar o acesso.";
export const MSG_CADASTRO_INCOMPLETO = "Não foi possível concluir o cadastro. A conta não foi criada.";
export const MSG_CONTA_SEM_PERFIL = "A conta ficou sem perfil. Tente criar de novo com o mesmo e-mail.";
export const MSG_EXCLUIR_PROPRIA = "Você não pode excluir a própria conta.";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export const MODULOS_VALIDOS = [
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
] as const;

const MODULOS = new Set<string>(MODULOS_VALIDOS);

export class ValidacaoAcessoError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ValidacaoAcessoError";
  }
}

export type PapelAcesso = "super_admin" | "admin" | "membro" | "leitura";

export type AcessoInformado = {
  email?: string;
  displayName?: string;
  role?: string;
  modulos?: unknown;
  gestaoContratoIds?: unknown;
  ativo?: boolean;
  password?: string;
  uid?: string;
};

export type AcessoNormalizado = {
  email: string;
  displayName: string;
  role: PapelAcesso;
  modulos: string[];
  gestaoContratoIds: string[];
  ativo: boolean;
  password?: string;
};

export function normalizarEmail(email: string): string {
  return email.trim().toLowerCase();
}

export function emailValido(email: string): boolean {
  return EMAIL_RE.test(email);
}

export function gerarSenhaProvisoria(): string {
  return `Rx${randomBytes(9).toString("base64url")}!`;
}

export function mensagemErroAuth(code: string): { status: "already-exists" | "invalid-argument" | "not-found"; message: string } | null {
  if (code === "auth/email-already-exists") {
    return { status: "already-exists", message: MSG_EMAIL_EM_USO };
  }
  if (code === "auth/invalid-email") {
    return { status: "invalid-argument", message: MSG_EMAIL_INVALIDO };
  }
  if (code === "auth/weak-password") {
    return { status: "invalid-argument", message: MSG_SENHA };
  }
  if (code === "auth/user-not-found") {
    return { status: "not-found", message: MSG_NAO_ENCONTRADO };
  }
  return null;
}

function senhaOpcional(password: string | undefined): string | undefined {
  const texto = password?.trim() ?? "";
  if (!texto) return undefined;
  if (texto.length < 8 || texto.length > 128) {
    throw new ValidacaoAcessoError(MSG_SENHA);
  }
  return texto;
}

function listas(input: AcessoInformado): { modulos: string[]; gestaoContratoIds: string[] } {
  const modulos = Array.isArray(input.modulos)
    ? [...new Set(input.modulos.map((item) => String(item).trim()).filter((item) => MODULOS.has(item)))]
    : [];
  const gestaoContratoIds = Array.isArray(input.gestaoContratoIds)
    ? [...new Set(input.gestaoContratoIds.map((item) => String(item).trim()).filter(Boolean))].slice(0, 80)
    : [];
  return { modulos, gestaoContratoIds };
}

export function papelComEscopo(role: PapelAcesso): boolean {
  return role === "membro" || role === "leitura";
}

export function listasEfetivas(
  input: Pick<AcessoNormalizado, "role" | "modulos" | "gestaoContratoIds">,
  existente?: { modulos?: unknown; gestaoContratoIds?: unknown } | null,
): { modulos: string[]; gestaoContratoIds: string[] } {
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

function exigirEscopoMembro(acesso: AcessoNormalizado) {
  if (acesso.modulos.length === 0) {
    throw new ValidacaoAcessoError(MSG_MODULO);
  }
  if (acesso.modulos.includes("gestao_contratos") && acesso.gestaoContratoIds.length === 0) {
    throw new ValidacaoAcessoError(MSG_CONTRATO);
  }
}

function normalizarBase(input: AcessoInformado, papeis: readonly PapelAcesso[]): AcessoNormalizado {
  const email = normalizarEmail(String(input.email ?? ""));
  if (!emailValido(email)) {
    throw new ValidacaoAcessoError(MSG_EMAIL_INVALIDO);
  }
  const displayName = String(input.displayName ?? "").trim();
  if (!displayName) {
    throw new ValidacaoAcessoError(MSG_NOME);
  }
  if (displayName.length > 120) {
    throw new ValidacaoAcessoError(MSG_NOME_LONGO);
  }
  const role = String(input.role ?? "");
  if (!papeis.includes(role as PapelAcesso)) {
    throw new ValidacaoAcessoError(MSG_PERFIL);
  }
  const { modulos, gestaoContratoIds } = listas(input);
  return {
    email,
    displayName,
    role: role as PapelAcesso,
    modulos,
    gestaoContratoIds,
    ativo: input.ativo !== false,
    password: senhaOpcional(input.password),
  };
}

export function validarCriacao(input: AcessoInformado): AcessoNormalizado {
  const acesso = normalizarBase(input, ["admin", "membro", "leitura"]);
  if (acesso.role === "admin") {
    return { ...acesso, modulos: [], gestaoContratoIds: [] };
  }
  if (papelComEscopo(acesso.role)) exigirEscopoMembro(acesso);
  return acesso;
}

export function validarAtualizacao(input: AcessoInformado): AcessoNormalizado & { uid: string } {
  const uid = String(input.uid ?? "").trim();
  if (!uid) {
    throw new ValidacaoAcessoError(MSG_UID);
  }
  const acesso = normalizarBase(input, ["super_admin", "admin", "membro", "leitura"]);
  if (papelComEscopo(acesso.role)) {
    exigirEscopoMembro(acesso);
  }
  return { ...acesso, uid };
}

export function validarNomeExibicao(nome: string | undefined): string {
  const displayName = String(nome ?? "").trim();
  if (!displayName) {
    throw new ValidacaoAcessoError(MSG_NOME);
  }
  if (displayName.length > 120) {
    throw new ValidacaoAcessoError(MSG_NOME_LONGO);
  }
  return displayName;
}

export function validarSenhaNova(password: string | undefined): string {
  const texto = password?.trim() ?? "";
  if (texto.length < 8 || texto.length > 128) {
    throw new ValidacaoAcessoError(MSG_SENHA);
  }
  return texto;
}
