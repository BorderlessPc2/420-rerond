import { describe, expect, it } from "vitest";
import {
  MSG_CONTRATO,
  MSG_EMAIL_EM_USO,
  MSG_EMAIL_INVALIDO,
  MSG_MODULO,
  MSG_NOME,
  MSG_NOME_LONGO,
  MSG_SENHA,
  MSG_SUPER_ADMIN,
  MSG_UID,
  ValidacaoAcessoError,
  gerarSenhaProvisoria,
  listasEfetivas,
  mensagemErroAuth,
  MSG_EXCLUIR_PROPRIA,
  validarAtualizacao,
  validarCriacao,
  validarNomeExibicao,
  validarSenhaNova,
} from "./platformMembrosValidacao";

const membroValido = {
  email: " Ana@Empresa.com ",
  displayName: "Ana Lima",
  role: "membro",
  modulos: ["gestao_contratos", "gestao_contratos", "inexistente"],
  gestaoContratoIds: ["pax", "pax", ""],
  ativo: true,
};

describe("validarCriacao", () => {
  it("normaliza e-mail e módulos do membro", () => {
    const acesso = validarCriacao(membroValido);
    expect(acesso.email).toBe("ana@empresa.com");
    expect(acesso.modulos).toEqual(["gestao_contratos"]);
    expect(acesso.gestaoContratoIds).toEqual(["pax"]);
    expect(acesso.password).toBeUndefined();
  });

  it("zera listas quando o papel é administrador", () => {
    const acesso = validarCriacao({
      ...membroValido,
      role: "admin",
      modulos: ["dashboard"],
      gestaoContratoIds: ["pax"],
    });
    expect(acesso.modulos).toEqual([]);
    expect(acesso.gestaoContratoIds).toEqual([]);
  });

  it("aceita somente leitura com o mesmo escopo do membro", () => {
    const acesso = validarCriacao({ ...membroValido, role: "leitura" });
    expect(acesso.role).toBe("leitura");
    expect(acesso.modulos).toEqual(["gestao_contratos"]);
    expect(acesso.gestaoContratoIds).toEqual(["pax"]);
  });

  it("recusa membro sem módulo e gestão sem contrato", () => {
    expect(() => validarCriacao({ ...membroValido, modulos: [] })).toThrow(MSG_MODULO);
    expect(() => validarCriacao({ ...membroValido, gestaoContratoIds: [] })).toThrow(MSG_CONTRATO);
  });

  it("recusa e-mail, nome, senha curta e super administrador", () => {
    expect(() => validarCriacao({ ...membroValido, email: "ana@" })).toThrow(MSG_EMAIL_INVALIDO);
    expect(() => validarCriacao({ ...membroValido, displayName: "  " })).toThrow(MSG_NOME);
    expect(() => validarCriacao({ ...membroValido, password: "1234567" })).toThrow(MSG_SENHA);
    expect(() => validarCriacao({ ...membroValido, role: "super_admin" })).toThrow(ValidacaoAcessoError);
  });

  it("aceita senha de 8 caracteres", () => {
    expect(validarCriacao({ ...membroValido, password: "12345678" }).password).toBe("12345678");
  });
});

describe("validarAtualizacao", () => {
  it("exige uid e, no membro, o escopo", () => {
    expect(() => validarAtualizacao(membroValido)).toThrow(MSG_UID);
    const acesso = validarAtualizacao({ ...membroValido, uid: " uid-1 " });
    expect(acesso.uid).toBe("uid-1");
  });

  it("não exige módulos ao promover para administrador", () => {
    const acesso = validarAtualizacao({
      ...membroValido,
      uid: "uid-1",
      role: "admin",
      modulos: [],
      gestaoContratoIds: [],
    });
    expect(acesso.role).toBe("admin");
  });

  it("aceita super administrador já existente", () => {
    expect(validarAtualizacao({ ...membroValido, uid: "uid-1", role: "super_admin" }).role).toBe("super_admin");
  });
});

describe("senha e erros de auth", () => {
  it("gera senha provisória no formato combinado", () => {
    expect(gerarSenhaProvisoria()).toMatch(/^Rx[A-Za-z0-9_-]{12}!$/);
  });

  it("exige senha nova entre 8 e 128", () => {
    expect(validarSenhaNova("12345678")).toBe("12345678");
    expect(() => validarSenhaNova("1234567")).toThrow(MSG_SENHA);
  });

  it("aceita o nome do perfil e recusa vazio ou longo", () => {
    expect(validarNomeExibicao("  Ana Lima  ")).toBe("Ana Lima");
    expect(() => validarNomeExibicao("  ")).toThrow(MSG_NOME);
    expect(() => validarNomeExibicao("a".repeat(121))).toThrow(MSG_NOME_LONGO);
  });

  it("traduz códigos do Auth", () => {
    expect(mensagemErroAuth("auth/email-already-exists")).toEqual({
      status: "already-exists",
      message: MSG_EMAIL_EM_USO,
    });
    expect(mensagemErroAuth("auth/user-not-found")?.message).toBe("Usuário não encontrado.");
    expect(mensagemErroAuth("auth/internal")).toBeNull();
  });

  it("guarda a frase de super administrador", () => {
    expect(MSG_SUPER_ADMIN).toBe("Esta conta permanece como super administrador.");
  });

  it("guarda a frase de exclusão da própria conta", () => {
    expect(MSG_EXCLUIR_PROPRIA).toBe("Você não pode excluir a própria conta.");
  });
});

describe("listasEfetivas", () => {
  it("grava os módulos enviados na edição de somente leitura", () => {
    const listas = listasEfetivas(
      { role: "leitura", modulos: ["gestao_contratos", "solicitacoes"], gestaoContratoIds: ["pax"] },
      { modulos: ["dashboard"], gestaoContratoIds: [] },
    );
    expect(listas.modulos).toEqual(["gestao_contratos", "solicitacoes"]);
    expect(listas.gestaoContratoIds).toEqual(["pax"]);
  });

  it("não usa o payload de módulos quando o papel é administrador", () => {
    const listas = listasEfetivas(
      { role: "admin", modulos: ["gestao_contratos"], gestaoContratoIds: ["pax"] },
      { modulos: ["dashboard"], gestaoContratoIds: ["outro"] },
    );
    expect(listas.modulos).toEqual(["dashboard"]);
    expect(listas.gestaoContratoIds).toEqual(["outro"]);
  });
});
