import { describe, expect, it } from "vitest";
import {
  buildPrepFingerprint,
  parsePrepManifest,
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

describe("prepSliceStoragePath", () => {
  it("grava fatias só no path do job", () => {
    expect(prepSliceStoragePath("solicitacoes", "s1", "j1", 3)).toBe(
      "solicitacoes/s1/analiseJobs/j1/prep/3.pdf",
    );
  });
});
