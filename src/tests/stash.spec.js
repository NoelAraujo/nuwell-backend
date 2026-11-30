// filepath: src/tests/stash.spec.js
/**
 * Tests for the generic Stash used to protect regions of parser text.
 * Each test pins a behavior that a real consumer depends on — see the
 * "4 obrigatórios" table in docs/parser-v2/SKILL.md §4.3.
 */
import { describe, it, expect } from "vitest";
import { Stash, marker } from "../parsers/shared/stash.js";

describe("Stash — marker + restore", () => {
  it("marker keeps the '@@TAG_i@@' format the parsers already emit", () => {
    expect(marker("MATH", 0)).toBe("@@MATH_0@@");
    expect(marker("HTMLTAG", 12)).toBe("@@HTMLTAG_12@@");
  });

  it("restores a single put()", () => {
    const s = new Stash("MATH");
    const m = s.put("\\frac{1}{2}");
    expect(s.restore("texto " + m + " fim")).toBe("texto \\frac{1}{2} fim");
  });

  it("does not pad the tag ('MATH' stays 'MATH')", () => {
    // Bug do rascunho anterior: marker() aplicava padEnd(16) mas this.tag
    // ficava curto; restore() comparava tag === this.tag e falhava em silêncio.
    const s = new Stash("MATH");
    const m = s.put("X");
    expect(marker(s.tag, 0)).toBe(m);
    expect(s.restore(m)).toBe("X");
  });

  it("does NOT swallow markers belonging to a different stash", () => {
    const a = new Stash("MATH");
    const b = new Stash("HTMLTAG");
    const ma = a.put("\\alpha");
    const mb = b.put("<b>x</b>");
    const text = `[${ma}]|[${mb}]`;
    expect(a.restore(text)).toBe(`[\\alpha]|[${mb}]`);
    expect(b.restore(text)).toBe(`[${ma}]|[<b>x</b>]`);
  });

  it("does NOT match a tag that merely prefixes another", () => {
    // HTMLTAG vs HTMLBLOCK: HTMLTAG_0 não pode casar em HTMLBLOCK.
    const tag = new Stash("HTMLTAG");
    const block = new Stash("HTMLBLOCK");
    const mt = tag.put("<i>");
    const mb = block.put("<pre>");
    expect(tag.restore(`${mt}${mb}`)).toBe(`<i>${mb}`);
    expect(block.restore(`${mt}${mb}`)).toBe(`${mt}<pre>`);
  });

  it("resolves nested markers of the SAME stash up to maxDepth", () => {
    // Espelha latex-math.js:383-395: um valor guardado pode conter outro marcador.
    const s = new Stash("MATH");
    const inner = s.put("E=mc^2");
    const outer = s.put(`$\\displaystyle ${inner}$`);
    expect(s.restore(outer)).toBe("$\\displaystyle E=mc^2$");
  });

  it("supports lazy (function) values without TypeError on restore", () => {
    // Bug do rascunho: `items[i]?.()` estourava quando o item era string —
    // `?.` só protege null/undefined.
    const s = new Stash("TIKZ");
    expect(s.restore(s.put(() => "T"))).toBe("T");
    expect(s.restore(s.put("S"))).toBe("S");
  });

  it("round-trips with multiple puts in order", () => {
    const s = new Stash("MATH");
    const markers = [s.put("a"), s.put("b"), s.put("c")];
    expect(s.restore(markers.join("|"))).toBe("a|b|c");
    expect(s.size).toBe(3);
  });

  it("keeps an out-of-range marker intact instead of emitting 'undefined'", () => {
    const s = new Stash("MATH");
    s.put("a");
    expect(s.restore("@@MATH_9@@")).toBe("@@MATH_9@@");
  });

  it("rejects an invalid tag at construction", () => {
    expect(() => new Stash("")).toThrow(TypeError);
    expect(() => new Stash("bad-tag")).toThrow(TypeError);
    expect(() => new Stash(null)).toThrow(TypeError);
  });

  it("stops at maxDepth on a self-referential value instead of hanging", () => {
    const s = new Stash("MATH", { maxDepth: 3 });
    s.items.push("@@MATH_0@@"); // slot 0 aponta para si mesmo
    expect(s.restore("@@MATH_0@@")).toBe("@@MATH_0@@");
  });

  it("returns input unchanged when there are no markers", () => {
    const s = new Stash("MATH");
    expect(s.restore("nada aqui")).toBe("nada aqui");
    expect(s.restore("")).toBe("");
  });

  it("handles null/undefined input safely", () => {
    const s = new Stash("MATH");
    expect(s.restore(null)).toBe("");
    expect(s.restore(undefined)).toBe("");
  });
});
