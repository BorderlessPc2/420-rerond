import { describe, expect, it } from "vitest";
import { buildPrepFingerprint } from "./prepManifest";
import {
  countSourcePdfDownloads,
  fingerprintUrlsFromPlan,
  mergeStageMs,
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
