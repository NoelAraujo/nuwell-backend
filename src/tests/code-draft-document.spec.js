import { describe, expect, it } from "vitest";
import {
  alterarDocumentoCodigo,
  criarDocumentoCodigo,
} from "../services/codeDraftDocument.js";

describe("rascunho de código", () => {
  it("transfere a edição, conserva o formato e entrega a revisão corrigida", () => {
    const inicial = criarDocumentoCodigo("def f():\n    pass\n", 1);
    const aplicar = (doc, tipo, papel, codigo) =>
      alterarDocumentoCodigo(
        doc,
        { tipo, papel, codigo, revisao: doc.revisao },
        2,
      );

    const assumido = aplicar(inicial, "assumir", "teacher").documento;
    expect(aplicar(assumido, "editar", "student", "")).toEqual({
      ok: false,
      erro: "locked",
    });
    const correção = "def f():\n\treturn 0\n";
    const corrigido = aplicar(
      assumido,
      "editar",
      "teacher",
      correção,
    ).documento;
    const devolvido = aplicar(corrigido, "devolver", "teacher").documento;
    const entregue = aplicar(devolvido, "entregar", "student").documento;

    expect(inicial.revisao).toBe(0);
    expect(entregue).toMatchObject({
      codigo: correção,
      revisao: 4,
      editor: "student",
      entregue: true,
    });
    expect(aplicar(entregue, "editar", "student", "novo")).toEqual({
      ok: false,
      erro: "submitted",
    });
  });

  it("recusa revisões antigas, tomada de controle pelo aluno e texto acima do limite", () => {
    const doc = criarDocumentoCodigo("pass\n", 1);
    const comando = {
      revisao: 0,
      tipo: "editar",
      papel: "student",
      codigo: "return 0",
    };
    const editado = alterarDocumentoCodigo(doc, comando, 2).documento;
    expect(alterarDocumentoCodigo(editado, comando, 3)).toEqual({
      ok: false,
      erro: "revision",
    });
    expect(
      alterarDocumentoCodigo(doc, { ...comando, tipo: "assumir" }, 2),
    ).toEqual({ ok: false, erro: "role" });
    expect(
      alterarDocumentoCodigo(
        doc,
        { ...comando, codigo: "a".repeat(16_385) },
        2,
      ),
    ).toEqual({ ok: false, erro: "invalid" });
    expect(
      alterarDocumentoCodigo(doc, { ...comando, codigo: "" }, 2).documento
        .codigo,
    ).toBe("");
  });
});
