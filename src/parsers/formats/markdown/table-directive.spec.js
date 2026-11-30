import { describe, it, expect } from "vitest";
import {
  replaceTableDirectivesSync,
  replaceTableDirectivesAsync,
} from "./table-directive.js";

describe("Table Directive Parser", () => {
  describe("replaceTableDirectivesSync", () => {
    it("parses simple markdown table directive", () => {
      const input = `Some text
:::table title=Dados
| Header 1 | Header 2 |
|----------|----------|
| Data 1   | Data 2   |
:::
More text`;
      const result = replaceTableDirectivesSync(input);
      expect(result).toContain("csv-table-widget");
      expect(result).toContain('data-csv-table-title="Dados"');
    });

    it("handles table directive with CSV content", () => {
      const input = `:::table title=MyTable
col1,col2,col3
val1,val2,val3
val4,val5,val6
:::`;
      const result = replaceTableDirectivesSync(input);
      expect(result).toContain("csv-table-widget");
      expect(result).toContain('data-csv-table-separator=","');
    });

    it("detects TSV (tab-separated) content", () => {
      const input = `:::table
col1\tcol2\tcol3
val1\tval2\tval3
:::`;
      const result = replaceTableDirectivesSync(input);
      expect(result).toContain('data-csv-table-separator="\t"');
    });

    it("handles empty directive gracefully", () => {
      const input = `:::table
:::`;
      const result = replaceTableDirectivesSync(input);
      expect(result).toContain("A diretiva :::table precisa");
    });

    it("preserves text outside directives", () => {
      const input = `Start\n:::table title=T\ncol1,col2\nval1,val2\n:::\nEnd`;
      const result = replaceTableDirectivesSync(input);
      expect(result).toContain("Start");
      expect(result).toContain("End");
    });

    it("handles multiple directives", () => {
      const input = `:::table
a,b
1,2
:::
Some text
:::table
x,y
3,4
:::`;
      const result = replaceTableDirectivesSync(input);
      expect((result.match(/csv-table-widget/g) || []).length).toBe(2);
    });

    it("handles quoted values in header", () => {
      const input = `:::table title="My Title"
a,b
1,2
:::`;
      const result = replaceTableDirectivesSync(input);
      expect(result).toContain("My Title");
    });

    it("extracts config from directive body", () => {
      const input = `:::table
title: Body Title
col1,col2
val1,val2
:::`;
      const result = replaceTableDirectivesSync(input);
      expect(result).toContain("Body Title");
    });

    it("handles inline markdown tables", () => {
      const input = `:::table
| Name | Age |
|------|-----|
| John | 30  |
| Jane | 25  |
:::`;
      const result = replaceTableDirectivesSync(input);
      expect(result).toContain("csv-table-widget");
      expect(result).toContain('data-csv-table-separator=","');
    });

    it("missing referenced source shows error", () => {
      const input = `:::table source=nonexistent.csv
:::`;
      const result = replaceTableDirectivesSync(input);
      expect(result).toContain("nao encontrada");
    });

    it("trims whitespace from table content", () => {
      const input = `:::table
    col1,col2   
    val1,val2   
:::`;
      const result = replaceTableDirectivesSync(input);
      expect(result).toContain("csv-table-widget");
    });

    it("handles CRLF line endings", () => {
      const input = `:::table\r\ncol1,col2\r\nval1,val2\r\n:::`;
      const result = replaceTableDirectivesSync(input);
      expect(result).toContain("csv-table-widget");
    });
  });

  describe("replaceTableDirectivesAsync", () => {
    it("resolves external table sources via callback", async () => {
      const input = `:::table source=data.csv
:::`;
      const options = {
        resolveTableSource: async (ref) => {
          if (ref === "data.csv") {
            return { text: "a,b\n1,2", filename: "data.csv", separator: "," };
          }
          return null;
        },
      };
      const result = await replaceTableDirectivesAsync(input, options);
      expect(result).toContain("csv-table-widget");
      expect(result).toContain("YSxiCjEsMg=="); // Base64 encoding of a,b\n1,2
    });

    it("falls back to error message if source not resolved", async () => {
      const input = `:::table source=missing.csv
:::`;
      const options = {
        resolveTableSource: async () => null,
      };
      const result = await replaceTableDirectivesAsync(input, options);
      expect(result).toContain("Tabela referenciada nao encontrada");
    });
  });
});
