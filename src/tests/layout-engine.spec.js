import { describe, expect, it } from "vitest";

import {
  chromeKeys,
  decorationAssets,
  prepareSlides,
  renderDeckMarkdown,
  renderSlideMarkdown,
} from "../parsers/formats/shared/layout-engine.js";

// Frames sintéticos em PX (o motor converte para cm internamente).
const PX_CM = 96 / 2.54;
const cm = (value) => value * PX_CM;

function textBlock(text, { bold = false, sizePx = 24, kind = "para" } = {}) {
  return { kind, text, bold, sizePx, level: 0, numbered: false };
}

function frame({ x = 1, y = 1, w = 10, h = 4, klass = "", blocks = [] } = {}) {
  return {
    x: cm(x),
    y: cm(y),
    w: cm(w),
    h: cm(h),
    klass,
    source: "test",
    blocks,
  };
}

function slide(frames, name = "slide") {
  return { name, frames, widthPx: cm(25.4), heightPx: cm(19.05) };
}

describe("layout-engine", () => {
  it("converte duas colunas de texto lado a lado numa tabela", () => {
    const md = renderSlideMarkdown(
      slide([
        frame({
          x: 1.5,
          y: 5,
          w: 10,
          h: 6,
          blocks: [textBlock("Coluna esquerda")],
        }),
        frame({
          x: 13,
          y: 5,
          w: 10,
          h: 6,
          blocks: [textBlock("Coluna direita")],
        }),
      ]),
    );

    expect(md).toContain("| --- | --- |");
    expect(md).toContain("Coluna esquerda");
    expect(md).toContain("Coluna direita");
    // mesma linha: um único corpo com as duas células
    const rows = md.split("\n").filter((line) => line.startsWith("|"));
    expect(rows).toHaveLength(3);
  });

  it("itens numa célula da grade viram <ul> (não '- item<br>')", () => {
    // O widget de tabela lê só `textContent`; `- Item 1<br>- Item 2` aparecia
    // colado ("- Item 1- Item 2- ..."). Uma lista real sobrevive.
    const md = renderSlideMarkdown(
      slide([
        frame({
          x: 1.5,
          y: 1,
          w: 20,
          h: 2,
          klass: "title",
          blocks: [textBlock("Ingredientes", { sizePx: 40 })],
        }),
        frame({
          x: 1.5,
          y: 5,
          w: 10,
          h: 6,
          blocks: [
            { kind: "item", text: "Item 1", level: 0, numbered: false },
            { kind: "item", text: "Item 2", level: 0, numbered: false },
            { kind: "item", text: "Item 3", level: 0, numbered: false },
          ],
        }),
        frame({
          x: 13,
          y: 5,
          w: 10,
          h: 6,
          blocks: [textBlock("Digite o texto aqui")],
        }),
      ]),
    );

    expect(md).toContain(
      "<ul><li>Item 1</li><li>Item 2</li><li>Item 3</li></ul>",
    );
    expect(md).not.toContain("- Item 1<br>");
  });

  it("usa `presentation:class` para o título e preserva a ordem dos blocos", () => {
    const md = renderSlideMarkdown(
      slide([
        frame({
          x: 1,
          y: 1,
          w: 20,
          h: 2,
          klass: "title",
          blocks: [textBlock("TÍTULO")],
        }),
        frame({ x: 1, y: 5, w: 10, h: 6, blocks: [textBlock("Esquerda")] }),
        frame({ x: 13, y: 5, w: 10, h: 6, blocks: [textBlock("Direita")] }),
      ]),
    );

    expect(md.startsWith("## TÍTULO")).toBe(true);
    expect(md).toContain("| --- | --- |");
  });

  it("quebra título quebrado em várias caixas por linha visual", () => {
    const md = renderSlideMarkdown(
      slide([
        frame({
          x: 1,
          y: 2,
          w: 8,
          h: 4,
          klass: "title",
          blocks: [textBlock("JAPANESE", { sizePx: 90 })],
        }),
        frame({
          x: 1,
          y: 6.5,
          w: 8,
          h: 3,
          klass: "title",
          blocks: [textBlock("FLAVOURS", { sizePx: 50 })],
        }),
      ]),
    );
    expect(md).toContain("## JAPANESE FLAVOURS");
  });

  it("promove a linha de rótulos a cabeçalho de tabela", () => {
    const md = renderSlideMarkdown(
      slide([
        frame({
          x: 1,
          y: 5,
          w: 6,
          h: 4,
          klass: "outline",
          blocks: [
            textBlock("Genetic Links"),
            textBlock("A family history increases risk"),
          ],
        }),
        frame({
          x: 8,
          y: 5,
          w: 6,
          h: 4,
          klass: "outline",
          blocks: [
            textBlock("Hormonal Factors"),
            textBlock("Hormonal changes influence onset"),
          ],
        }),
      ]),
    );

    const [header, , body] = md
      .split("\n")
      .filter((line) => line.startsWith("|"));
    expect(header).toContain("Genetic Links");
    expect(header).toContain("Hormonal Factors");
    expect(body).toContain("A family history increases risk");
  });

  it("forma bullet de par rótulo (negrito) + descrição", () => {
    const md = renderSlideMarkdown(
      slide([
        frame({
          x: 1,
          y: 3,
          w: 20,
          h: 8,
          klass: "outline",
          blocks: [
            textBlock("Studies show that 35% of retention comes from visuals."),
            textBlock("Use high-quality images", { bold: true }),
            textBlock("Avoid stock photos that feel overused and distracting."),
          ],
        }),
      ]),
    );

    expect(md).toContain(
      "- **Use high-quality images** — Avoid stock photos that feel overused and distracting.",
    );
  });

  it("destaca subtítulo de corpo (fonte maior e sem padrão repetido)", () => {
    const md = renderSlideMarkdown(
      slide([
        frame({
          x: 1,
          y: 1,
          w: 20,
          h: 2,
          klass: "title",
          blocks: [textBlock("TRATAMENTO", { sizePx: 90 })],
        }),
        frame({
          x: 1,
          y: 8,
          w: 10,
          h: 2,
          blocks: [textBlock("Controlling the Condition", { sizePx: 30 })],
        }),
        frame({
          x: 1,
          y: 11,
          w: 10,
          h: 6,
          blocks: [
            textBlock("Medications are used to suppress the immune system.", {
              sizePx: 20,
            }),
          ],
        }),
      ]),
    );

    expect(md).toContain("### Controlling the Condition");
    expect(md).toContain("## TRATAMENTO");
  });

  it("NÃO destaca rótulos repetidos de grade (mesmo tamanho em 3 cartões)", () => {
    const label = (text) =>
      frame({
        x: 1,
        y: 1,
        w: 5,
        h: 1.5,
        klass: "outline",
        blocks: [textBlock(text, { sizePx: 34 })],
      });
    const md = renderSlideMarkdown(
      slide([label("SUSHI"), label("RAMEN"), label("UDON")]),
    );
    expect(md).not.toContain("### ");
  });

  it("mantém listas numeradas", () => {
    const md = renderSlideMarkdown(
      slide([
        frame({
          x: 1,
          y: 5,
          w: 20,
          h: 8,
          klass: "outline",
          blocks: [
            {
              kind: "item",
              text: "Introducing yourself",
              numbered: true,
              sizePx: 20,
            },
            {
              kind: "item",
              text: "Engaging the audience",
              numbered: true,
              sizePx: 20,
            },
          ],
        }),
      ]),
    );
    expect(md).toContain("1. Introducing yourself");
    expect(md).toContain("2. Engaging the audience");
  });

  it("remove chrome do template repetido na mesma faixa y", () => {
    const withFooter = (i) =>
      slide(
        [
          frame({
            x: 1,
            y: 1,
            w: 20,
            h: 2,
            klass: "title",
            blocks: [textBlock(`Aula ${i}`)],
          }),
          frame({
            x: 15,
            y: 26,
            w: 8,
            h: 1,
            blocks: [textBlock("www.exemplo.com")],
          }),
          frame({
            x: 15,
            y: 10,
            w: 8,
            h: 1,
            blocks: [textBlock(`conteúdo real do slide ${i}`)],
          }),
        ],
        `slide${i}`,
      );

    const slides = [withFooter(1), withFooter(2), withFooter(3)];
    const { placed } = chromeKeys(slides);
    expect(placed.has(`www.exemplo.com\u0000${Math.round(cm(26))}`)).toBe(true);

    const [prepared] = prepareSlides(slides);
    const texts = prepared.frames.flatMap((f) => f.blocks.map((b) => b.text));
    expect(texts).not.toContain("www.exemplo.com");
    expect(texts).toContain("conteúdo real do slide 1");
  });

  it("remove imagem de decoração repetida em metade dos slides", () => {
    const withTexture = (i) =>
      slide(
        [
          frame({
            x: 0,
            y: 0,
            w: 25,
            h: 19,
            blocks: [{ kind: "image", text: "Pictures/textura.jpg" }],
          }),
          frame({
            x: 1,
            y: 1,
            w: 20,
            h: 3,
            klass: "title",
            blocks: [textBlock(`Título ${i}`)],
          }),
          frame({
            x: 1,
            y: 6,
            w: 10,
            h: 4,
            blocks: [{ kind: "image", text: `Pictures/foto${i}.jpg` }],
          }),
        ],
        `slide${i}`,
      );

    const slides = [
      withTexture(1),
      withTexture(2),
      withTexture(3),
      withTexture(4),
    ];
    expect(decorationAssets(slides).has("Pictures/textura.jpg")).toBe(true);
    expect(decorationAssets(slides).has("Pictures/foto1.jpg")).toBe(false);

    const [prepared] = prepareSlides(slides);
    const images = prepared.frames.flatMap((f) =>
      f.blocks.filter((b) => b.kind === "image").map((b) => b.text),
    );
    expect(images).not.toContain("Pictures/textura.jpg");
    expect(images).toContain("Pictures/foto1.jpg");
  });

  it("renderiza tabela real (table:table) preservada", () => {
    const md = renderSlideMarkdown(
      slide([
        frame({
          x: 1,
          y: 1,
          w: 20,
          h: 2,
          klass: "title",
          blocks: [textBlock("DADOS")],
        }),
        frame({
          x: 1,
          y: 5,
          w: 20,
          h: 8,
          klass: "table",
          blocks: [
            {
              kind: "table",
              rows: [
                ["Area", "Impacto"],
                ["Eye contact", "80%"],
              ],
            },
          ],
        }),
      ]),
    );

    expect(md).toContain("| Area | Impacto |");
    expect(md).toContain("| Eye contact | 80% |");
  });

  it("renderiza o deck inteiro com os filtros aplicados", () => {
    const md = renderDeckMarkdown(
      prepareSlides([
        slide(
          [
            frame({
              x: 1,
              y: 1,
              w: 20,
              h: 3,
              klass: "title",
              blocks: [textBlock("Um")],
            }),
          ],
          "s1",
        ),
        slide(
          [
            frame({
              x: 1,
              y: 1,
              w: 20,
              h: 3,
              klass: "title",
              blocks: [textBlock("Dois")],
            }),
          ],
          "s2",
        ),
      ]),
    );
    expect(md).toHaveLength(2);
    expect(md[0]).toContain("## Um");
    expect(md[1]).toContain("## Dois");
  });

  it("aplica a rotação da imagem como transform no <img>", () => {
    const md = renderSlideMarkdown(
      slide([
        frame({
          x: 2,
          y: 2,
          w: 8,
          h: 6,
          blocks: [
            {
              kind: "image",
              text: "Pictures/foto.jpg",
              widthPx: 300,
              heightPx: 220,
              rotation: -6.5,
            },
          ],
        }),
      ]),
    );

    expect(md).toContain("transform:rotate(-6.5deg)");
  });

  it("imagens sobrepostas viram bloco posicionado com z-index (exceção à tabela)", () => {
    const first = {
      ...frame({
        x: 2,
        y: 3,
        w: 8,
        h: 6,
        blocks: [{ kind: "image", text: "a.png", widthPx: 300, heightPx: 220 }],
      }),
      order: 0,
    };
    const second = {
      ...frame({
        x: 6,
        y: 5,
        w: 8,
        h: 6,
        blocks: [{ kind: "image", text: "b.png", widthPx: 300, heightPx: 220 }],
      }),
      order: 1,
    };

    const md = renderSlideMarkdown(slide([first, second]));

    expect(md).toContain("md-overlay");
    expect(md).toContain("position:absolute");
    expect(md).toContain("z-index:1");
    expect(md).toContain("z-index:2");
    // As imagens saíram da grade.
    expect(md).not.toContain("| --- |");
    // z-index pela ordem do documento: o segundo por cima.
    expect(md.indexOf("a.png")).toBeLessThan(md.indexOf("b.png"));
    // A largura acompanha o zoom do viewer, limitada à coluna.
    const overlayTag = md.match(/<div class="md-overlay[^>]*>/)?.[0] || "";
    expect(overlayTag).toContain("var(--slides-zoom, 1)");
    expect(overlayTag).toContain("100%");
  });

  it("colagem vira uma célula; imagem separada continua no fluxo", () => {
    // A colagem (dupla sobreposta) é agrupada num bloco; a imagem distante
    // segue como frame normal, sem ser arrastada para dentro do bloco.
    const a = {
      ...frame({
        x: 6,
        y: 2,
        w: 6,
        h: 4,
        blocks: [{ kind: "image", text: "a.png", widthPx: 300, heightPx: 200 }],
      }),
      order: 0,
    };
    const b = {
      ...frame({
        x: 9,
        y: 4,
        w: 6,
        h: 4,
        blocks: [{ kind: "image", text: "b.png", widthPx: 300, heightPx: 200 }],
      }),
      order: 1,
    };
    const distante = {
      ...frame({
        x: 1,
        y: 12,
        w: 6,
        h: 4,
        blocks: [{ kind: "image", text: "c.png", widthPx: 300, heightPx: 200 }],
      }),
      order: 2,
    };

    const md = renderSlideMarkdown(slide([a, b, distante]));
    const overlay = md.match(/<div class="md-overlay[\s\S]*<\/div>/)?.[0] || "";

    expect(overlay).toContain("a.png");
    expect(overlay).toContain("b.png");
    expect(overlay).not.toContain("c.png");
    // A imagem separada continua no markdown (fora do bloco posicionado).
    expect(md).toContain("c.png");
  });

  it("marcador de lista + texto viram lista numerada, não tabela", () => {
    // Canva/PowerPoint: cada item é o frame do número + o frame do texto.
    // Sem juntar, o motor via duas colunas e montava uma "tabela de dados".
    const marker = (text, y) =>
      frame({ x: 3, y, w: 1, h: 1, blocks: [textBlock(text)] });
    const body = (y) =>
      frame({ x: 5, y, w: 12, h: 2, blocks: [textBlock("Lorem ipsum dolor")] });

    const md = renderSlideMarkdown(
      slide([marker("1.", 5), body(4.8), marker("2.", 8), body(7.8)]),
    );

    expect(md).toContain("1. Lorem ipsum dolor");
    expect(md).toContain("2. Lorem ipsum dolor");
    expect(md).not.toContain("| --- |");
  });

  it("marcador de bullet vira lista não ordenada", () => {
    const title = frame({
      x: 3,
      y: 1,
      w: 12,
      h: 2,
      klass: "title",
      blocks: [textBlock("Título", { sizePx: 40 })],
    });
    const marker = frame({ x: 3, y: 5, w: 1, h: 1, blocks: [textBlock("•")] });
    const body = frame({
      x: 5,
      y: 4.8,
      w: 12,
      h: 2,
      blocks: [textBlock("Item")],
    });

    const md = renderSlideMarkdown(slide([title, marker, body]));

    expect(md).toContain("- Item");
    expect(md).not.toContain("| --- |");
  });

  it("imagens lado a lado continuam virando tabela", () => {
    const md = renderSlideMarkdown(
      slide([
        frame({
          x: 1,
          y: 4,
          w: 10,
          h: 6,
          blocks: [
            { kind: "image", text: "a.png", widthPx: 300, heightPx: 220 },
          ],
        }),
        frame({
          x: 13,
          y: 4,
          w: 10,
          h: 6,
          blocks: [
            { kind: "image", text: "b.png", widthPx: 300, heightPx: 220 },
          ],
        }),
      ]),
    );

    expect(md).toContain("| --- |");
    expect(md).not.toContain("md-overlay");
  });

  it("não escreve transform quando a rotação é zero", () => {
    const md = renderSlideMarkdown(
      slide([
        frame({
          x: 2,
          y: 2,
          w: 8,
          h: 6,
          blocks: [
            {
              kind: "image",
              text: "Pictures/foto.jpg",
              widthPx: 300,
              heightPx: 220,
              rotation: 0,
            },
          ],
        }),
      ]),
    );

    expect(md).not.toContain("transform:rotate");
  });

  it("círculo na colagem mantém caixa explícita e max-height:none", () => {
    // A caixa tem de ser o frame (width% + height%) para o `aspect-ratio:1/1`
    // da máscara fechar o círculo; `max-height:none` impede o clamp global do
    // `.slide-surface img` de deformar a caixa.
    const a = {
      ...frame({
        x: 2,
        y: 2,
        w: 6,
        h: 6,
        blocks: [
          {
            kind: "image",
            text: "a.png",
            widthPx: 300,
            heightPx: 300,
            mask: "circle",
          },
        ],
      }),
      order: 0,
    };
    const b = {
      ...frame({
        x: 7,
        y: 5,
        w: 6,
        h: 6,
        blocks: [
          {
            kind: "image",
            text: "b.png",
            widthPx: 300,
            heightPx: 300,
            mask: "circle",
          },
        ],
      }),
      order: 1,
    };

    const md = renderSlideMarkdown(slide([a, b]));
    const overlay = md.match(/<div class="md-overlay[\s\S]*<\/div>/)?.[0] || "";
    const imgA = overlay.match(/<img[^>]*a\.png[^>]*>/)?.[0] || "";

    expect(imgA).toContain("border-radius:50%");
    expect(imgA).toMatch(/height:\s*[\d.]+%/);
    expect(imgA).toContain("max-height:none");
  });

  it("imagem que é preview da tabela (mesma caixa) é descartada", () => {
    // LibreOffice/ODP grava a tabela como `table:table` E uma imagem dela no
    // mesmo lugar; sem isto o slide mostra a tabela duas vezes.
    const tableFrame = frame({
      x: 2,
      y: 3,
      w: 15,
      h: 8,
      blocks: [
        {
          kind: "table",
          rows: [
            ["Area", "Impacto"],
            ["Eye contact", "80%"],
          ],
        },
      ],
    });
    const previewImage = frame({
      x: 2,
      y: 3,
      w: 15,
      h: 8,
      blocks: [
        {
          kind: "image",
          text: "media/image3.png",
          widthPx: 400,
          heightPx: 200,
        },
      ],
    });

    const prepared = prepareSlides([slide([tableFrame, previewImage])]);
    const blocks = prepared[0].frames.flatMap((item) => item.blocks);

    expect(blocks.filter((block) => block.kind === "table")).toHaveLength(1);
    expect(blocks.filter((block) => block.kind === "image")).toHaveLength(0);
  });

  it("imagem ao lado da tabela é mantida", () => {
    const tableFrame = frame({
      x: 2,
      y: 3,
      w: 8,
      h: 6,
      blocks: [{ kind: "table", rows: [["a", "b"]] }],
    });
    const image = frame({
      x: 13,
      y: 3,
      w: 8,
      h: 6,
      blocks: [
        { kind: "image", text: "media/foto.png", widthPx: 300, heightPx: 200 },
      ],
    });

    const prepared = prepareSlides([slide([tableFrame, image])]);
    const blocks = prepared[0].frames.flatMap((item) => item.blocks);

    expect(blocks.filter((block) => block.kind === "image")).toHaveLength(1);
  });

  it("tabela dentro da célula da grade vira HTML aninhado, sem vazar `|`", () => {
    // Regressão do "Resultados Prática 1.odp": com a tabela achatada em
    // `| a | b |<br>| --- | --- |`, os `|` internos quebravam a linha da tabela
    // externa em dezenas de colunas e o dado transbordava para a direita.
    const md = renderSlideMarkdown(
      slide([
        frame({
          x: 2,
          y: 3,
          w: 11,
          h: 12,
          blocks: [
            {
              kind: "image",
              text: "media/circuito.png",
              widthPx: 420,
              heightPx: 300,
            },
          ],
        }),
        frame({
          x: 14,
          y: 3,
          w: 9,
          h: 12,
          blocks: [
            {
              kind: "table",
              rows: [
                ["Resistor 1", ""],
                ["Corrente (mA)", "Tensão (V)"],
                ["0,814", "1,2"],
                ["2,46", "3,7"],
                ["3,46", "5,2"],
              ],
            },
          ],
        }),
      ]),
    );

    // A tabela de dados vive DENTRO da célula da grade…
    expect(md).toContain('<table class="md-table md-table--nested');
    expect(md).toContain("<td>0,814</td>");
    // …e nenhuma linha da tabela externa carrega `|` vindos da interna.
    const outerRows = md.split("\n").filter((line) => line.startsWith("|"));
    expect(outerRows).toHaveLength(3);
    for (const row of outerRows) {
      expect(row.split("|")).toHaveLength(4);
    }
  });

  it("tabela numérica dentro da grade vira dado (widget) com o nome em <caption>", () => {
    // "Tabela lotada de números" é tabela de DADOS: o classificador promove a
    // tabela aninhada a `md-table--interactive` (o viewer a transforma em
    // widget dentro da célula) e a linha de nome mesclada deixa de ser
    // cabeçalho — vira `<caption>`, senão o widget chamaria a primeira coluna
    // de "Resistor 1".
    const md = renderSlideMarkdown(
      slide([
        frame({
          x: 2,
          y: 3,
          w: 11,
          h: 12,
          blocks: [
            {
              kind: "image",
              text: "media/circuito.png",
              widthPx: 420,
              heightPx: 300,
            },
          ],
        }),
        frame({
          x: 14,
          y: 3,
          w: 9,
          h: 12,
          blocks: [
            {
              kind: "table",
              rows: [
                ["LED Azul", ""],
                ["Corrente (mA)", "Tensão (V)"],
                ["0,000", "2,14"],
                ["0,014", "2,37"],
                ["0,047", "2,44"],
              ],
            },
          ],
        }),
      ]),
    );

    expect(md).toContain("md-table--nested md-table--interactive");
    expect(md).toContain("<caption>LED Azul</caption>");
    expect(md).toContain("<th>Corrente (mA)</th>");
    expect(md).not.toContain("<th>LED Azul</th>");
  });

  it("tabela de layout (texto, sem números) NÃO é promovida a dado", () => {
    const md = renderSlideMarkdown(
      slide([
        frame({
          x: 2,
          y: 3,
          w: 11,
          h: 12,
          blocks: [
            {
              kind: "image",
              text: "media/foto.png",
              widthPx: 420,
              heightPx: 300,
            },
          ],
        }),
        frame({
          x: 14,
          y: 3,
          w: 9,
          h: 12,
          blocks: [
            {
              kind: "table",
              rows: [
                ["Ingredientes", "Preparação"],
                ["Farinha e leite", "Misture tudo"],
                ["Açúcar", "Asse por 30 minutos"],
                ["Manteiga", "Deixe esfriar"],
              ],
            },
          ],
        }),
      ]),
    );

    expect(md).toContain('class="md-table md-table--nested"');
    expect(md).not.toContain("md-table--interactive");
  });

  it("tabelas empilhadas não se fundem numa só", () => {
    // Sem a linha em branco o compilador continuava lendo `|` e a segunda
    // tabela virava linhas extras da primeira (colunas erradas).
    const md = renderSlideMarkdown(
      slide([
        frame({
          x: 2,
          y: 3,
          w: 20,
          h: 6,
          blocks: [
            {
              kind: "table",
              rows: [
                ["Região", "Largura", "Área", "Densidade"],
                ["1", "1 cm", "1.2 μm²", "150.75 kA/m"],
              ],
            },
          ],
        }),
        frame({
          x: 2,
          y: 11,
          w: 20,
          h: 5,
          blocks: [
            {
              kind: "table",
              rows: [
                ["Altura", "0,120 mm"],
                ["Corrente", "180 mA"],
              ],
            },
          ],
        }),
      ]),
    );

    expect(md).toContain("| Região | Largura | Área | Densidade |");
    expect(md).toContain("| Altura | 0,120 mm |");
    // as duas tabelas ficam separadas por uma linha em branco
    expect(md).toMatch(
      /\| 1 \| 1 cm \| 1\.2 μm² \| 150\.75 kA\/m \|\n\n\| Altura/,
    );
  });
});
