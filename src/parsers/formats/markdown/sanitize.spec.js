import { describe, it, expect } from "vitest";
import sanitizeHtml from "sanitize-html";
import {
  sanitizeCompiledHtml,
  compileMarkdownToHtml,
} from "./markdown-compiler.js";
import { SANITIZER_OPTIONS } from "./markdown-sanitizer-policy.js";
import { Stash } from "../../shared/stash.js";

describe("Sanitize Compiled HTML", () => {
  it('sanitizes safe href and adds target="_blank"', () => {
    const html = '<a href="https://example.com">Link</a>';
    const result = sanitizeCompiledHtml(html);
    expect(result).toContain('href="https://example.com"');
    expect(result).toContain('target="_blank"');
    expect(result).toContain('rel="noopener noreferrer"');
  });

  it("sanitizes unsafe href to #", () => {
    const html = "<a href=\"javascript:alert('xss')\">XSS</a>";
    const result = sanitizeCompiledHtml(html);
    expect(result).toContain('href="#"');
    expect(result).not.toContain("javascript:alert");
  });

  it("preserves anchor links without target blank", () => {
    const html = '<a href="#section">Section</a>';
    const result = sanitizeCompiledHtml(html);
    expect(result).toContain('href="#section"');
    expect(result).not.toContain('target="_blank"');
  });

  it("sanitizes image source and ensures alt text", () => {
    const html = '<img src="image.jpg">';
    const result = sanitizeCompiledHtml(html);
    expect(result).toContain('src="image.jpg"');
    expect(result).toContain('alt="imagem"');
  });

  it("removes dangerous onerror handlers", () => {
    const html = '<img src="image.jpg" onerror="alert(\'xss\')">';
    const result = sanitizeCompiledHtml(html);
    expect(result).not.toContain("alert");
  });

  it("preserves math blocks intact", () => {
    const html = '<div class="md-math-display">$$E=mc^2$$</div>';
    const result = sanitizeCompiledHtml(html);
    expect(result).toContain("$$E=mc^2$$");
    expect(result).toContain("md-math-display");
  });

  it("full compilation path restricts XSS", () => {
    const markdown = '[xss](javascript:alert("1"))';
    const result = compileMarkdownToHtml(markdown);
    expect(result).toContain('href="#"');
    expect(result).not.toContain("javascript:");
  });

  it("preserves localasset://<uuid> (mídia que fica no navegador)", () => {
    const uuid = "11111111-1111-4111-8111-111111111111";
    const result = compileMarkdownToHtml(`![foto](localasset://${uuid})`);
    expect(result).toContain(`src="localasset://${uuid}"`);
    expect(result).not.toContain('src="#"');
  });

  it("preserves the legacy localasset://pasta/arquivo form", () => {
    const result = compileMarkdownToHtml(
      "![foto](localasset://images/foto.png)",
    );
    expect(result).toContain('src="localasset://images/foto.png"');
  });

  it("sanitizeCompiledHtml keeps localasset://<uuid> src intact", () => {
    const uuid = "22222222-2222-4222-8222-222222222222";
    const result = sanitizeCompiledHtml(
      `<img src="localasset://${uuid}" alt="x">`,
    );
    expect(result).toContain(`src="localasset://${uuid}"`);
    expect(result).not.toContain('src="#"');
  });

  it("preserves localasset://<uuid>/crop/... (recorte aplicado no navegador)", () => {
    const uuid = "33333333-3333-4333-8333-333333333333";
    const ref = `localasset://${uuid}/crop/0_105_0_29`;

    const markdown = compileMarkdownToHtml(`![foto](${ref})`);
    expect(markdown).toContain(`src="${ref}"`);
    expect(markdown).not.toContain('src="#"');

    const html = sanitizeCompiledHtml(`<img src="${ref}" alt="x">`);
    expect(html).toContain(`src="${ref}"`);
    expect(html).not.toContain('src="#"');
  });
});

describe("Sanitize Compiled HTML — PR #2 (Stash textual MDMATH)", () => {
  it("restore de dois blocos math devolve cada bloco byte-a-byte, incluindo \\frac, <, > e &", () => {
    // O stash textual substitui o `<div class="md-math-display">…</div>` por
    // `@@MDMATH_n@@` antes da sanitização. Para o restore devolver o conteúdo
    // literal, o marcador TEM que sobreviver ao `sanitize-html` (texto cru,
    // sem tag em volta nem em atributo `href`/`src`) e o restore TEM que
    // remontar os dois blocos na ordem em que apareceram.
    const a =
      '<div class="md-math-display">$$\n\\frac{1}{2} < x &amp; y > z\n$$</div>';
    const b = '<div class="md-math-display">$$\n\\alpha + \\beta\n$$</div>';
    const html = `<p>intro</p>${a}<p>meio</p>${b}<p>fim</p>`;
    const result = sanitizeCompiledHtml(html);
    expect(result).toContain(a);
    expect(result).toContain(b);
    expect(result).not.toContain("@@MDMATH_");
    // ordem preservada
    expect(result.indexOf(a)).toBeLessThan(result.indexOf(b));
  });

  it("math volta intacta enquanto `<script>` e `onclick=` continuam removidos", () => {
    const math =
      '<div class="md-math-display">$$\n\\sum_{i=1}^{n} i = \\frac{n(n+1)}{2}\n$$</div>';
    const html = `${math}<script>alert(1)</script><img src="x.jpg" onclick="alert(2)">`;
    const result = sanitizeCompiledHtml(html);
    expect(result).toContain("\\frac{n(n+1)}{2}");
    expect(result).toContain("md-math-display");
    expect(result).not.toContain("<script");
    expect(result).not.toContain("onclick");
    expect(result).not.toContain("alert(");
    expect(result).not.toContain("@@MDMATH_");
  });

  it("quando NÃO há math, saída é idêntica à que se obteria sem stash algum", async () => {
    // Pega-se um snapshot via sanitize-html direto com a mesma política
    // exportada; se a nova implementação introduzisse qualquer mutação
    // (espaços extras, troca de ordem, etc.) os dois divergiriam.
    const html =
      '<p>Hello <a href="https://example.com">world</a> <em>!</em></p>';
    const expected = sanitizeHtml(html, SANITIZER_OPTIONS);
    const got = sanitizeCompiledHtml(html);
    expect(got).toBe(expected);
    expect(got).not.toContain("@@MDMATH_");
  });

  it("math aninhada — o caso não existe neste compilador", () => {
    // Não existe caso de math DENTRO de math neste compilador: cada bloco
    // `<div class="md-math-display">…</div>` é folha da árvore HTML de saída
    // (vem de `parseMarkdownToItems`, não é aninhado por diretiva alguma) e o
    // conteúdo interno é só texto LaTeX cru, sem outro nível de stash.
    //
    // Mesmo assim, o `Stash.restore()` itera até `maxDepth=20`, então um
    // marcador `@@MDMATH_n@@` dentro do slot seria resolvido na segunda
    // passada se algum viesse a existir. Verificamos o contrato:
    const s = new Stash("MDMATH");
    const inner = s.put("\\alpha");
    const outer = s.put(`nested ${inner}`);
    const restored = s.restore(outer);
    expect(restored).toBe("nested \\alpha");
  });
});

describe("Classe da tabela compilada", () => {
  it("cabeçalho vazio é tabela de LAYOUT, não Tabela de Dados", () => {
    // Ex.: "Ingredientes | Preparação" é design do slide. O widget interativo
    // lê só `textContent` e perderia o `<ul>` da célula.
    const markdown = [
      "|  |  |",
      "| --- | --- |",
      "| Ingredientes | Preparação |",
      "| <ul><li>Item 1</li><li>Item 2</li></ul> | Digite o texto |",
    ].join("\n");

    const html = compileMarkdownToHtml(markdown);

    expect(html).not.toContain("md-table--interactive");
    expect(html).toContain("<ul><li>Item 1</li><li>Item 2</li></ul>");
  });

  it("tabela com cabeçalho preenchido e 2+ linhas continua interativa", () => {
    const markdown = [
      "| Area | Impacto |",
      "| --- | --- |",
      "| Eye contact | 80% |",
      "| Storytelling | 22x |",
    ].join("\n");

    const html = compileMarkdownToHtml(markdown);

    expect(html).toContain("md-table--interactive");
  });
});
