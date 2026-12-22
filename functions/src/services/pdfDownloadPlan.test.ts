import { describe, expect, it } from "vitest";
import {
  candidatesForSizeResolve,
  metaSizeBytes,
  planPdfDownloads,
  storagePathFromArquivoUrl,
} from "./pdfDownloadPlan";

describe("planPdfDownloads", () => {
  it("não baixa PDF de outro volume", () => {
    const plan = planPdfDownloads(
      [
        { url: "a", filename: "memorial.pdf", volumeId: "vol-1", sizeBytes: 1000, tipoDocumento: "memorial_descritivo" },
        { url: "b", filename: "art.pdf", volumeId: "vol-2", sizeBytes: 1000, tipoDocumento: "art" },
      ],
      { volumeId: "vol-1", maxCount: 18, maxBytesPerFile: 35 * 1024 * 1024 },
    );
    expect(plan.toDownload.map((item) => item.filename)).toEqual(["memorial.pdf"]);
    expect(plan.skippedOtherVolume.map((item) => item.filename)).toEqual(["art.pdf"]);
  });

  it("omite arquivo acima do teto de tamanho antes do download", () => {
    const plan = planPdfDownloads(
      [
        { url: "a", filename: "ok.pdf", sizeBytes: 1_000_000 },
        { url: "b", filename: "grande.pdf", sizeBytes: 40 * 1024 * 1024 },
      ],
      { maxCount: 18, maxBytesPerFile: 35 * 1024 * 1024 },
    );
    expect(plan.toDownload.map((item) => item.filename)).toEqual(["ok.pdf"]);
    expect(plan.omittedByLimit.some((motivo) => motivo.includes("grande.pdf"))).toBe(true);
  });

  it("mantém arquivo sem tamanho para download posterior", () => {
    const plan = planPdfDownloads(
      [{ url: "a", filename: "sem-tamanho.pdf" }],
      { maxCount: 18, maxBytesPerFile: 35 * 1024 * 1024 },
    );
    expect(plan.toDownload).toHaveLength(1);
  });

  it("PDF sem volumeId entra na análise de volume", () => {
    const plan = planPdfDownloads(
      [
        { url: "a", filename: "legado.pdf", sizeBytes: 1000 },
        { url: "b", filename: "outro.pdf", volumeId: "vol-2", sizeBytes: 1000 },
      ],
      { volumeId: "vol-1", maxCount: 18, maxBytesPerFile: 35 * 1024 * 1024 },
    );
    expect(plan.toDownload.map((item) => item.filename)).toEqual(["legado.pdf"]);
    expect(plan.skippedOtherVolume.map((item) => item.filename)).toEqual(["outro.pdf"]);
  });

  it("arquivo sem tamanho disputa o teto pela prioridade técnica", () => {
    const plan = planPdfDownloads(
      [
        { url: "a", filename: "cronograma.pdf", tipoDocumento: "cronograma", sizeBytes: 1000 },
        { url: "b", filename: "memorial.pdf", tipoDocumento: "memorial_descritivo" },
      ],
      { maxCount: 1, maxBytesPerFile: 35 * 1024 * 1024 },
    );
    expect(plan.toDownload.map((item) => item.filename)).toEqual(["memorial.pdf"]);
    expect(plan.omittedByLimit.some((motivo) => motivo.includes("cronograma.pdf"))).toBe(true);
  });
});

describe("candidatesForSizeResolve", () => {
  it("não pede metadata de PDF de outro volume", () => {
    const selected = candidatesForSizeResolve(
      [
        { url: "a", filename: "memorial.pdf", volumeId: "vol-1" },
        { url: "b", filename: "art.pdf", volumeId: "vol-2" },
      ],
      "vol-1",
    );
    expect(selected.map((item) => item.url)).toEqual(["a"]);
  });
});

describe("metaSizeBytes", () => {
  it("lê tamanhoBytes do meta da solicitação", () => {
    expect(metaSizeBytes({ tamanhoBytes: 2048 })).toBe(2048);
    expect(metaSizeBytes({ sizeBytes: 99 })).toBe(99);
    expect(metaSizeBytes({})).toBeUndefined();
  });
});

describe("storagePathFromArquivoUrl", () => {
  it("extrai path de URL Firebase e gs://", () => {
    expect(
      storagePathFromArquivoUrl(
        "https://firebasestorage.googleapis.com/v0/b/bucket/o/solicitacoes%2Fx%2Fa.pdf?alt=media",
      ),
    ).toBe("solicitacoes/x/a.pdf");
    expect(storagePathFromArquivoUrl("gs://bucket/solicitacoes/x/a.pdf")).toBe("solicitacoes/x/a.pdf");
  });
});
