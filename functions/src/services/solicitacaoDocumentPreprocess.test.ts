import { describe, expect, it } from "vitest";
import { parseSolicitacaoStoragePath } from "./solicitacaoDocumentPreprocess";

describe("parseSolicitacaoStoragePath", () => {
  it("indexa só PDF direto da solicitação", () => {
    expect(parseSolicitacaoStoragePath("solicitacoes/s1/memorial.pdf")).toEqual({
      solicitacaoId: "s1",
      isPdf: true,
    });
  });

  it("ignora fatia de prep e PDF de relatório", () => {
    expect(parseSolicitacaoStoragePath("solicitacoes/s1/analiseJobs/j1/prep/0.pdf")).toBeNull();
    expect(parseSolicitacaoStoragePath("solicitacoes/s1/relatorios/parecer.pdf")).toBeNull();
  });
});
