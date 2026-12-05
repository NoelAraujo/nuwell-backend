/**
 * Documento puro de rascunho de código.
 *
 * A autenticação do ator e a atomicidade da persistência são
 * responsabilidades do chamador. Este módulo apenas valida e aplica
 * comandos sobre o documento, sempre sem mutá-lo.
 */

const LIMITE_CODIGO = 16_384;
const TIPOS = new Set([
  "editar",
  "assumir",
  "devolver",
  "entregar",
  "reservar",
  "retomar",
  "liberar",
]);
const PAPEIS = new Set(["student", "teacher"]);

function falha(erro) {
  return { ok: false, erro };
}

function ehObjeto(valor) {
  return typeof valor === "object" && valor !== null && !Array.isArray(valor);
}

function identidadeDe(valor) {
  return typeof valor === "string" && valor.trim() ? valor.trim() : null;
}

function mesmoEditor(doc, comando) {
  // Documentos antigos podem não ter `assumidoPor`; nesse caso a comparação
  // fica entre nulos. A borda HTTP sempre injeta o `jti` do token, então isso
  // só preserva compatibilidade com documentos já gravados.
  return identidadeDe(doc.assumidoPor) === identidadeDe(comando.atorId);
}

function documentoValido(doc) {
  return (
    ehObjeto(doc) &&
    typeof doc.codigo === "string" &&
    Number.isSafeInteger(doc.revisao) &&
    doc.revisao >= 0 &&
    PAPEIS.has(doc.editor) &&
    typeof doc.entregue === "boolean" &&
    (doc.assumidoPor === undefined ||
      doc.assumidoPor === null ||
      typeof doc.assumidoPor === "string") &&
    (doc.leaseExpiraEm === undefined ||
      doc.leaseExpiraEm === null ||
      Number.isSafeInteger(doc.leaseExpiraEm))
  );
}

function comandoValido(comando) {
  if (!ehObjeto(comando)) return false;
  if (!TIPOS.has(comando.tipo)) return false;
  if (!PAPEIS.has(comando.papel)) return false;
  if (!Number.isSafeInteger(comando.revisao) || comando.revisao < 0)
    return false;

  if (comando.tipo === "editar") {
    if (typeof comando.codigo !== "string") return false;
    // .length conta unidades UTF-16, preservando o conteúdo original.
    if (comando.codigo.length > LIMITE_CODIGO) return false;
  }

  if (comando.tipo === "reservar") {
    if (!Number.isSafeInteger(comando.leaseExpiraEm)) return false;
  }

  if (
    comando.tipo === "liberar" &&
    comando.somenteSeExpirado !== undefined &&
    typeof comando.somenteSeExpirado !== "boolean"
  ) {
    return false;
  }

  return true;
}

function documentoBase(doc, agora) {
  return {
    codigo: doc.codigo,
    revisao: doc.revisao,
    editor: doc.editor,
    assumidoPor: identidadeDe(doc.assumidoPor),
    leaseExpiraEm: Number.isSafeInteger(doc.leaseExpiraEm)
      ? doc.leaseExpiraEm
      : null,
    entregue: doc.entregue,
    atualizadoEm: agora,
  };
}

function atualizarDocumento(doc, alteracoes, agora) {
  return {
    ...documentoBase(doc, agora),
    revisao: doc.revisao + 1,
    ...alteracoes,
  };
}

function atualizarSemNovaRevisao(doc, alteracoes, agora) {
  return {
    ...documentoBase(doc, agora),
    ...alteracoes,
  };
}

export function criarDocumentoCodigo(codigo, agora) {
  if (typeof codigo !== "string" || codigo.length > LIMITE_CODIGO) {
    throw new RangeError("Código inicial inválido.");
  }
  return {
    codigo,
    revisao: 0,
    editor: "student",
    assumidoPor: null,
    leaseExpiraEm: null,
    entregue: false,
    atualizadoEm: agora,
  };
}

export function alterarDocumentoCodigo(doc, comando, agora) {
  if (!documentoValido(doc) || !comandoValido(comando)) {
    return falha("invalid");
  }

  if (comando.revisao !== doc.revisao) {
    return falha("revision");
  }

  if (doc.entregue) {
    return falha("submitted");
  }

  switch (comando.tipo) {
    case "editar": {
      if (comando.papel !== doc.editor) {
        return falha("locked");
      }

      if (doc.editor === "teacher" && !mesmoEditor(doc, comando)) {
        return falha("locked");
      }

      return {
        ok: true,
        documento: atualizarDocumento(
          doc,
          {
            codigo: comando.codigo,
            // Uma edição confirmada pelo próprio professor também cancela a
            // tolerância de desconexão: o controle está em uso.
            leaseExpiraEm: null,
          },
          agora,
        ),
      };
    }

    case "assumir": {
      if (comando.papel !== "teacher") {
        return falha("role");
      }

      if (doc.editor === "teacher" && !mesmoEditor(doc, comando)) {
        return falha("locked");
      }

      return {
        ok: true,
        documento: atualizarDocumento(
          doc,
          {
            editor: "teacher",
            assumidoPor: identidadeDe(comando.atorId),
            leaseExpiraEm: null,
          },
          agora,
        ),
      };
    }

    case "devolver": {
      if (comando.papel !== "teacher") {
        return falha("role");
      }

      if (doc.editor !== "teacher" || !mesmoEditor(doc, comando)) {
        return falha("locked");
      }

      return {
        ok: true,
        documento: atualizarDocumento(
          doc,
          {
            editor: "student",
            assumidoPor: null,
            leaseExpiraEm: null,
          },
          agora,
        ),
      };
    }

    case "entregar": {
      if (comando.papel !== "student") {
        return falha("role");
      }

      if (doc.editor !== "student") {
        return falha("locked");
      }

      return {
        ok: true,
        documento: atualizarDocumento(doc, { entregue: true }, agora),
      };
    }

    // Interno: o socket do professor caiu. Mantém o mesmo editor e a mesma
    // revisão, apenas registra até quando o controle fica reservado.
    case "reservar": {
      if (comando.papel !== "teacher") {
        return falha("role");
      }

      if (doc.editor !== "teacher" || !mesmoEditor(doc, comando)) {
        return falha("locked");
      }

      if (comando.leaseExpiraEm <= agora) {
        return falha("invalid");
      }

      return {
        ok: true,
        documento: atualizarSemNovaRevisao(
          doc,
          { leaseExpiraEm: comando.leaseExpiraEm },
          agora,
        ),
      };
    }

    // Interno: o mesmo professor reconectou dentro da tolerância. Preserva o
    // controle e a revisão, só remove a reserva.
    case "retomar": {
      if (comando.papel !== "teacher") {
        return falha("role");
      }

      if (doc.editor !== "teacher" || !mesmoEditor(doc, comando)) {
        return falha("locked");
      }

      if (doc.leaseExpiraEm !== null && doc.leaseExpiraEm <= agora) {
        return falha("expired");
      }

      return {
        ok: true,
        documento: atualizarSemNovaRevisao(doc, { leaseExpiraEm: null }, agora),
      };
    }

    // Interno: devolve ao aluno. `somenteSeExpirado` é usado pelo timer para
    // não derrubar um controle que o professor retomou/renovou nesse meio-tempo.
    case "liberar": {
      if (comando.papel !== "teacher") {
        return falha("role");
      }

      if (doc.editor !== "teacher" || !mesmoEditor(doc, comando)) {
        return falha("locked");
      }

      if (comando.somenteSeExpirado === true) {
        const lease = Number.isSafeInteger(doc.leaseExpiraEm)
          ? doc.leaseExpiraEm
          : null;
        if (lease === null || lease > agora) {
          return falha("locked");
        }
      }

      return {
        ok: true,
        documento: atualizarDocumento(
          doc,
          {
            editor: "student",
            assumidoPor: null,
            leaseExpiraEm: null,
          },
          agora,
        ),
      };
    }

    default:
      return falha("invalid");
  }
}
