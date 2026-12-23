import { describe, expect, it } from "vitest";
import { buildPrepFingerprint } from "./prepManifest";
import {
  countSourcePdfDownloads,
  fingerprintUrlsFromPlan,
  mergeStageMs,
  prepSizesCoverPlan,
  reuseNormaCustomPdf,
} from "./analisePrepReuse";

describe("fingerprintUrlsFromPlan", () => {
  it("não inclui URL fora do plano de download", () => {
    const urls = fingerprintUrlsFromPlan([
      { url: "vol1", sizeBytes: 10 },
    ]);
    const withOtherVolume = buildPrepFingerprint({
      urls: [
        { url: "vol1", sizeBytes: 10 },
        { url: "vol2", sizeBytes: 99 },
      ],
    });
    const onlyPlan = buildPrepFingerprint({ urls });
    expect(onlyPlan).not.toBe(withOtherVolume);
    expect(urls).toEqual([{ url: "vol1", sizeBytes: 10 }]);
  });
});

describe("mergeStageMs", () => {
  it("soma os estágios das continuações", () => {
    expect(mergeStageMs({ download: 10, rag: 5 }, { download: 3, analyze: 20 })).toEqual({
      download: 13,
      rag: 5,
      analyze: 20,
    });
  });
});

describe("countSourcePdfDownloads", () => {
  it("conta PDFs de origem, não fatias", () => {
    expect(
      countSourcePdfDownloads([
        { sourceFilename: "grande.pdf" },
        { sourceFilename: "grande.pdf" },
        { sourceFilename: "art.pdf" },
      ]),
    ).toBe(2);
  });
});

describe("prepSizesCoverPlan", () => {
  it("cobre o plano quando cada URL já tem tamanho resolvido", () => {
    expect(
      prepSizesCoverPlan(
        [{ url: "a.pdf" }, { url: "b.pdf" }],
        { "a.pdf": 10, "b.pdf": 20 },
      ),
    ).toBe(true);
  });

  it("não cobre se faltar tamanho de alguma URL", () => {
    expect(
      prepSizesCoverPlan(
        [{ url: "a.pdf" }, { url: "b.pdf" }],
        { "a.pdf": 10 },
      ),
    ).toBe(false);
  });
});

describe("reuseNormaCustomPdf", () => {
  it("reusa quando URL e tamanho batem", () => {
    expect(
      reuseNormaCustomPdf(
        { id: "n1", arquivoUrl: "https://x/n1.pdf" },
        [{ id: "n1", url: "https://x/n1.pdf", sizeBytes: 40 }],
        40,
      ),
    ).toBe(true);
  });

  it("não reusa se a URL ou o tamanho mudou", () => {
    const stored = [{ id: "n1", url: "https://x/n1.pdf", sizeBytes: 40 }];
    expect(reuseNormaCustomPdf({ id: "n1", arquivoUrl: "https://x/n2.pdf" }, stored, 40)).toBe(false);
    expect(reuseNormaCustomPdf({ id: "n1", arquivoUrl: "https://x/n1.pdf" }, stored, 41)).toBe(false);
  });
});
