import { describe, it, expect } from "vitest";
import {
  htmlToMarkdown,
  convertHtmlTableToMarkdown,
  convertRevealMathToMarkdown,
  extractAndTokenizeSvg,
  restoreSvgTokens,
  extractCodeBlocksFromHtml,
  extensionFromLanguage,
} from "../parsers/formats/reveal-html/html-to-markdown.js";

describe("Reveal HTML to Markdown — Characterization & Unit Tests", () => {
  describe("extensionFromLanguage", () => {
    it("maps common languages to file extensions", () => {
      expect(extensionFromLanguage("python")).toBe("py");
      expect(extensionFromLanguage("JavaScript")).toBe("js");
      expect(extensionFromLanguage("typescript")).toBe("ts");
      expect(extensionFromLanguage("csharp")).toBe("cs");
      expect(extensionFromLanguage("unknown-lang")).toBe("txt");
      expect(extensionFromLanguage("")).toBe("txt");
    });
  });

  describe("extractCodeBlocksFromHtml", () => {
    it("extracts pre code blocks with language and cleans HTML", () => {
      const html = `<p>Intro</p><pre><code class="language-python">print("hello")</code></pre><p>Outro</p>`;
      const { htmlWithoutCodeBlocks, codeBlocks } =
        extractCodeBlocksFromHtml(html);

      expect(codeBlocks).toHaveLength(1);
      expect(codeBlocks[0]).toEqual({
        language: "python",
        extension: "py",
        code: 'print("hello")',
      });
      expect(htmlWithoutCodeBlocks).not.toContain("language-python");
      expect(htmlWithoutCodeBlocks).toContain("<p>Intro</p>");
      expect(htmlWithoutCodeBlocks).toContain("<p>Outro</p>");
    });

    it("keeps math code blocks inline instead of extracting", () => {
      const html = `<pre><code class="language-latex">\\frac{1}{2}</code></pre>`;
      const { htmlWithoutCodeBlocks, codeBlocks } =
        extractCodeBlocksFromHtml(html);
      expect(codeBlocks).toHaveLength(0);
      expect(htmlWithoutCodeBlocks).toContain("\\frac{1}{2}");
    });
  });

  describe("convertHtmlTableToMarkdown", () => {
    it("converts standard HTML table to Markdown table", () => {
      const html = `<table>
        <tr><th>Header 1</th><th>Header 2</th></tr>
        <tr><td>Cell A</td><td>Cell B</td></tr>
      </table>`;
      const md = convertHtmlTableToMarkdown(html);
      expect(md).toContain("| Header 1 | Header 2 |");
      expect(md).toContain("| --- | --- |");
      expect(md).toContain("| Cell A | Cell B |");
    });

    it("escapes pipe characters in cells", () => {
      const html = `<table>
        <tr><th>Col</th></tr>
        <tr><td>A | B</td></tr>
      </table>`;
      const md = convertHtmlTableToMarkdown(html);
      expect(md).toContain("A \\| B");
    });
  });

  describe("convertRevealMathToMarkdown", () => {
    it("converts inline math \\( ... \\) to $...$", () => {
      expect(convertRevealMathToMarkdown("O valor é \\(x + y\\).")).toBe(
        "O valor é $x + y$.",
      );
    });

    it("converts display math \\[ ... \\] to $$ ... $$", () => {
      const result = convertRevealMathToMarkdown("Equação: \\[E = mc^2\\]");
      expect(result).toContain("$$");
      expect(result).toContain("E = mc^2");
    });

    it("converts align environments to aligned inside $$", () => {
      const result = convertRevealMathToMarkdown(
        "\\begin{align*}a &= b\\\\ c &= d\\end{align*}",
      );
      expect(result).toContain("$$\n\\begin{aligned}");
      expect(result).toContain("\\end{aligned}\n$$");
    });
  });

  describe("extractAndTokenizeSvg & restoreSvgTokens", () => {
    it("tokenizes SVG elements and restores them accurately", () => {
      const svg =
        '<svg viewBox="0 0 10 10"><circle cx="5" cy="5" r="5"/></svg>';
      const input = `<p>Before</p>${svg}<p>After</p>`;
      const { tokenized, svgBlocks } = extractAndTokenizeSvg(input);

      expect(svgBlocks).toEqual([svg]);
      expect(tokenized).toContain("@@REVEALSVG0@@");
      expect(tokenized).not.toContain("<svg");

      const restored = restoreSvgTokens(tokenized, svgBlocks);
      expect(restored).toContain(svg);
    });
  });

  describe("htmlToMarkdown full pipeline", () => {
    it("converts headings, paragraphs and inline styles", () => {
      const html = `
        <h1>Título 1</h1>
        <h2>Título 2</h2>
        <p>Texto com <strong>negrito</strong>, <em>itálico</em> e <code>código</code>.</p>
        <a href="https://example.com">Link Aqui</a>
      `;
      const md = htmlToMarkdown(html);
      expect(md).toContain("# Título 1");
      expect(md).toContain("## Título 2");
      expect(md).toContain("**negrito**");
      expect(md).toContain("*itálico*");
      expect(md).toContain("`código`");
      expect(md).toContain("[Link Aqui](https://example.com)");
    });

    it("converts lists", () => {
      const html = `
        <ul>
          <li>Item 1</li>
          <li>Item 2</li>
        </ul>
      `;
      const md = htmlToMarkdown(html);
      expect(md).toContain("- Item 1");
      expect(md).toContain("- Item 2");
    });

    it("converts images, videos and canvas", () => {
      const html = `
        <img src="pic.jpg" alt="Foto" />
        <video src="clip.mp4"></video>
        <canvas></canvas>
      `;
      const md = htmlToMarkdown(html);
      expect(md).toContain("![Foto](pic.jpg)");
      expect(md).toContain(":::video\nsource: clip.mp4\n:::");
      expect(md).toContain("*[Canvas: conteúdo dinâmico — requer JavaScript]*");
    });

    it("removes scripts, styles and speaker notes", () => {
      const html = `
        <p>Visível</p>
        <script>alert(1);</script>
        <style>.bad { color: red; }</style>
        <aside class="notes">Nota secreta do professor</aside>
      `;
      const md = htmlToMarkdown(html);
      expect(md).toContain("Visível");
      expect(md).not.toContain("alert");
      expect(md).not.toContain(".bad");
      expect(md).not.toContain("Nota secreta");
    });

    it("converts Reveal multi-column layouts to Markdown tables", () => {
      const html = `
        <div class="columns">
          <div class="column"><p>Esquerda</p></div>
          <div class="column"><p>Direita</p></div>
        </div>
      `;
      const md = htmlToMarkdown(html);
      expect(md).toContain("| Coluna 1 | Coluna 2 |");
      expect(md).toContain("Esquerda");
      expect(md).toContain("Direita");
    });

    it("preserves fenced code blocks with language", () => {
      const html = `
        <pre><code class="language-javascript">console.log("ok");</code></pre>
      `;
      const md = htmlToMarkdown(html);
      expect(md).toContain('```javascript\nconsole.log("ok");\n```');
    });

    it("preserves SVGs untouched", () => {
      const html = `<p>Icon:</p><svg width="24" height="24"><path d="M0 0h24v24H0z"/></svg>`;
      const md = htmlToMarkdown(html);
      expect(md).toContain(
        '<svg width="24" height="24"><path d="M0 0h24v24H0z"/></svg>',
      );
    });
  });
});
