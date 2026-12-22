import { describe, expect, it } from "vitest";
import {
  buildPrepFingerprint,
  mergePrepManifestSlices,
  parsePrepManifest,
  parsePrepSlices,
  prepManifestMatches,
  prepSliceStoragePath,
} from "./prepManifest";

describe("buildPrepFingerprint", () => {
  it("é estável independente da ordem das URLs", () => {
    const a = buildPrepFingerprint({
      urls: [
        { url: "b", sizeBytes: 2 },
        { url: "a", sizeBytes: 1 },
      ],
      etapaTipo: "volume",
      etapaVolumeId: "v1",
      tipoRelatorio: "pit",
    });
    const b = buildPrepFingerprint({
      urls: [
        { url: "a", sizeBytes: 1 },
        { url: "b", sizeBytes: 2 },
      ],
      etapaTipo: "volume",
      etapaVolumeId: "v1",
      tipoRelatorio: "pit",
    });
    expect(a).toBe(b);
  });

  it("muda quando o tamanho do arquivo muda", () => {
    const a = buildPrepFingerprint({ urls: [{ url: "a", sizeBytes: 1 }] });
    const b = buildPrepFingerprint({ urls: [{ url: "a", sizeBytes: 2 }] });
    expect(a).not.toBe(b);
  });
});

describe("parsePrepManifest", () => {
  it("aceita manifesto íntegro e recusa fingerprint vazio", () => {
    const parsed = parsePrepManifest({
      fingerprint: "abc",
      tipoRelatorio: "pit",
      slices: [{ filename: "a.pdf", storagePath: "p/0.pdf" }],
    });
    expect(parsed?.tipoRelatorio).toBe("pit");
    expect(prepManifestMatches(parsed, "abc")).toBe(true);
    expect(parsePrepManifest({ fingerprint: "", tipoRelatorio: "pit" })).toBeNull();
  });
});

describe("parsePrepSlices", () => {
  it("lê fatias mesmo sem tipoRelatorio no write parcial", () => {
    const slices = parsePrepSlices({
      fingerprint: "abc",
      slices: [{ filename: "a-parte-1.pdf", storagePath: "solicitacoes/s1/analiseJobs/j1/prep/0.pdf" }],
    });
    expect(slices).toHaveLength(1);
    expect(slices[0]?.storagePath).toContain("/prep/0.pdf");
  });
});

describe("mergePrepManifestSlices", () => {
  it("o write final preserva as fatias do write parcial", () => {
    const partial = {
      fingerprint: "abc",
      slices: [{ filename: "grande-parte-1.pdf", storagePath: "p/0.pdf", partCount: 2 }],
    };
    const merged = mergePrepManifestSlices(
      {
        fingerprint: "abc",
        tipoRelatorio: "pit",
        normaIds: [],
        pdfsOmitidos: [],
        splitNotices: [],
        documentRagBlock: "",
        documentRagChunkIds: [],
        slices: [],
      },
      partial,
    );
    expect(parsePrepManifest(merged)?.slices).toHaveLength(1);
  });
});

describe("prepSliceStoragePath", () => {
  it("grava fatias só no path do job", () => {
    expect(prepSliceStoragePath("solicitacoes", "s1", "j1", 3)).toBe(
      "solicitacoes/s1/analiseJobs/j1/prep/3.pdf",
    );
  });
});
