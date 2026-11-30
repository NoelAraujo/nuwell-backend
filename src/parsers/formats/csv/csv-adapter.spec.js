import { describe, expect, it } from "vitest";

import { csvAdapter } from "./csv-adapter.js";

async function normalizeCsv(rawContent, file = {}) {
  const ingestion = await csvAdapter.ingest({
    buffer: Buffer.from(rawContent, "utf8"),
  });
  const parsed = await csvAdapter.parse({ ingestion });
  return csvAdapter.normalize({
    parsed,
    file: {
      originalName: "velocidade-queda-livre.csv",
      extension: "csv",
      mimeType: "text/csv",
      ...file,
    },
  });
}

describe("csvAdapter", () => {
  it("normalizes csv uploads into markdown slides with table directives", async () => {
    const normalized = await normalizeCsv(
      "Tempo,Velocidade\n0.0,0.0\n0.5,4.91",
    );

    expect(normalized.title).toBe("velocidade-queda-livre.csv");
    expect(normalized.slides).toHaveLength(1);
    expect(normalized.slides[0].type).toBe("markdown");
    expect(normalized.slides[0].title).toBe("velocidade-queda-livre");
    expect(normalized.slides[0].content).toContain(":::table");
    expect(normalized.slides[0].content).toContain(
      "title: velocidade-queda-livre",
    );
    expect(normalized.slides[0].content).toContain("Tempo,Velocidade");
    expect(normalized.slides[0].content).toContain("0.5,4.91");
  });

  it("keeps a large csv in a single slide without chunking or numbered titles", async () => {
    const rows = ["Tempo,Velocidade"];
    for (let index = 0; index < 35; index += 1) {
      rows.push(`${index},${index * 2}`);
    }

    const normalized = await normalizeCsv(rows.join("\n"));

    expect(normalized.slides).toHaveLength(1);
    expect(normalized.slides[0].title).toBe("velocidade-queda-livre");
    // No pagination suffix like "(1/2)".
    expect(normalized.slides[0].title).not.toMatch(/\(\d+\/\d+\)/);
    expect(normalized.slides[0].content).toContain("Tempo,Velocidade");
    // Every data row is present in the single table (first, a middle one, and last).
    expect(normalized.slides[0].content).toContain("0,0");
    expect(normalized.slides[0].content).toContain("29,58");
    expect(normalized.slides[0].content).toContain("34,68");
  });

  it("accepts tsv uploads via extension and keeps tab separator", async () => {
    const normalized = await normalizeCsv("Tempo\tVelocidade\n0\t0\n1\t10", {
      originalName: "medidas.tsv",
      extension: "tsv",
      mimeType: "text/tab-separated-values",
    });

    expect(normalized.slides).toHaveLength(1);
    expect(normalized.slides[0].content).toContain("Tempo\tVelocidade");
    await expect(
      csvAdapter.probe({
        file: { extension: "tsv", mimeType: "text/tab-separated-values" },
      }),
    ).resolves.toBe(true);
  });
});
