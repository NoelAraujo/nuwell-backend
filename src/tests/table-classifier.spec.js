import { describe, expect, it } from "vitest";

import {
  analyzeTable,
  classifyTable,
  isNumericCell,
  splitTableTitleRow,
} from "../parsers/formats/shared/table-classifier.js";

describe("table-classifier: célula numérica", () => {
  it("aceita medição com unidade, potência e separador pt-BR", () => {
    for (const value of [
      "0,814",
      "1,2",
      "10.12",
      "-1,5",
      "+3",
      "0",
      "10%",
      "10²",
      "10^5",
      "1.2 μm²",
      "150.75 kA/m",
      "0,120 mm",
      "992,8 Ω",
      "1.500 Ω",
      "1,2x10^3",
      "1.2e3",
      "5,04",
    ]) {
      expect(isNumericCell(value), value).toBe(true);
    }
  });

  it("rejeita texto que só começa com número", () => {
    // O número precisa dominar a célula: `2 maçãs` é texto, `2 cm` é medida.
    for (const value of [
      "2 maçãs",
      "Resistor 1",
      "Corrente (mA)",
      "Farinha e leite",
      "Asse por 30 minutos",
      "",
      "—",
    ]) {
      expect(isNumericCell(value), value).toBe(false);
    }
  });

  it("ignora tags HTML vindas do parser", () => {
    expect(isNumericCell('<span style="x">1,2</span>')).toBe(true);
  });
});

describe("table-classifier: linha de nome", () => {
  it("uma célula preenchida no topo é NOME, não cabeçalho", () => {
    const result = splitTableTitleRow([
      ["LED Azul", ""],
      ["Corrente (mA)", "Tensão (V)"],
      ["0,000", "2,14"],
      ["0,014", "2,37"],
    ]);

    expect(result.title).toBe("LED Azul");
    expect(result.header).toEqual(["Corrente (mA)", "Tensão (V)"]);
    expect(result.body).toEqual([
      ["0,000", "2,14"],
      ["0,014", "2,37"],
    ]);
  });

  it("cabeçalho de verdade (2+ células) não vira nome", () => {
    const result = splitTableTitleRow([
      ["Região", "Largura"],
      ["1", "1 cm"],
      ["2", "2 cm"],
    ]);

    expect(result.title).toBeNull();
    expect(result.header).toEqual(["Região", "Largura"]);
  });

  it("tabela curta não arrisca a heurística de nome", () => {
    const result = splitTableTitleRow([
      ["Altura", "0,120 mm"],
      ["Corrente", "180 mA"],
    ]);

    expect(result.title).toBeNull();
  });
});

describe("table-classifier: dado vs layout", () => {
  it("tabela de medidas é dado", () => {
    const { isDataTable, numericColumns } = analyzeTable([
      ["Resistor 1", ""],
      ["Corrente (mA)", "Tensão (V)"],
      ["0,814", "1,2"],
      ["2,46", "3,7"],
      ["3,46", "5,2"],
    ]);

    expect(isDataTable).toBe(true);
    expect(numericColumns).toEqual([0, 1]);
  });

  it("tabela de design (texto) é layout", () => {
    const { isDataTable, reason } = analyzeTable([
      ["Ingredientes", "Preparação"],
      ["Farinha e leite", "Misture tudo"],
      ["Açúcar", "Asse por trinta minutos"],
      ["Manteiga", "Deixe esfriar"],
    ]);

    expect(isDataTable).toBe(false);
    expect(reason).toContain("sem coluna numérica");
  });

  it("tabela de uma coluna é layout", () => {
    expect(
      analyzeTable([["Campo Elétrico"], ["100 V/m"], ["200 V/m"]]).isDataTable,
    ).toBe(false);
  });

  it("linhas de larguras diferentes são layout (não dá para dizer a coluna)", () => {
    expect(
      analyzeTable([
        ["Resistores utilizados", "Resistência esperada"],
        ["1,2 e 5", "992,8 Ω"],
        ["Resistência Obtida"],
        ["996,28 Ω"],
      ]).isDataTable,
    ).toBe(false);
  });

  it("tabela com imagem ou aninhada nunca é dado", () => {
    expect(
      classifyTable({
        header: ["Gráfico", "Valor"],
        body: [
          ['<img src="a.png" />', "1"],
          ["", "2"],
        ],
      }).isDataTable,
    ).toBe(false);

    expect(
      classifyTable({
        header: ["A", "B"],
        body: [
          [
            '<table class="md-table md-table--nested"><tr><td>1</td></tr></table>',
            "2",
          ],
          ["3", "4"],
        ],
      }).isDataTable,
    ).toBe(false);
  });

  it("tabela lotada de números passa mesmo sem cabeçalho preenchido", () => {
    expect(
      classifyTable({
        header: ["", ""],
        body: [
          ["1,2", "3,4"],
          ["5,6", "7,8"],
          ["9,1", "2,3"],
        ],
      }).isDataTable,
    ).toBe(true);
  });

  it("cabeçalho vazio com conteúdo textual continua layout", () => {
    expect(
      classifyTable({
        header: ["", ""],
        body: [
          ["Farinha", "Misture"],
          ["Açúcar", "Asse"],
        ],
      }).isDataTable,
    ).toBe(false);
  });

  it("alinhamento à direita reforça o sinal de formatação", () => {
    // Coluna só "meio numérica" (2 de 4 medições, o resto travessão): sem
    // formatação fica abaixo do corte; com a coluna alinhada à direita/centro —
    // assinatura de coluna de medida — entra como dado.
    const table = {
      header: ["Amostra", "Resultado"],
      body: [
        ["Ensaio de tração", "1"],
        ["Ensaio de compressão", "—"],
        ["Ensaio de torção", "3"],
        ["Ensaio de dureza", "—"],
      ],
    };

    expect(classifyTable(table).isDataTable).toBe(false);
    expect(
      classifyTable({ ...table, columnAlignments: [null, "right"] })
        .isDataTable,
    ).toBe(true);
  });
});
