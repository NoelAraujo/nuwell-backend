import crypto from "crypto";

/**
 * Middleware para envelopar as respostas HTTP no formato Canonical Payload:
 * { success: boolean, data: any, requestId: string }
 *
 * Intercepta res.json e res.send.
 */
export const canonicalPayload = (req, res, next) => {
  if (req.id) {
    res.setHeader("X-Request-Id", req.id);
  }

  const originalJson = res.json;
  const originalSend = res.send;

  // Intercepta res.json()
  res.json = function (body) {
    if (res.locals.hasSentCanonical) {
      return originalJson.call(this, body);
    }
    res.locals.hasSentCanonical = true;

    // Se a resposta já tem a forma canônica
    if (body && typeof body === "object" && "success" in body) {
      if (req.method === "GET" && body.success) {
        try {
          const stableSerialized = JSON.stringify(
            body.data !== undefined ? body.data : body,
          );
          const etag = `W/"${crypto.createHash("md5").update(stableSerialized).digest("hex").slice(0, 16)}"`;
          res.setHeader("ETag", etag);

          const ifNoneMatch = req.headers["if-none-match"];
          if (
            ifNoneMatch &&
            (ifNoneMatch === "*" ||
              ifNoneMatch
                .split(",")
                .map((s) => s.trim())
                .some(
                  (tag) => tag === etag || tag === etag.replace(/^W\//, ""),
                ))
          ) {
            return res.status(304).end();
          }
        } catch {
          /* ignora se não serializar */
        }
      }
      return originalJson.call(this, body);
    }

    const isSuccess = res.statusCode >= 200 && res.statusCode < 300;
    const payload = {
      success: isSuccess,
      requestId: req.id,
    };

    if (isSuccess) {
      payload.data = body;

      // Para requisições GET com sucesso, calcula ETag determinístico sobre os dados (sem o requestId flutuante)
      // Isso permite que o navegador receba 304 Not Modified economizando tráfego de rede no Railway
      if (req.method === "GET") {
        try {
          const stableSerialized = JSON.stringify(body);
          const etag = `W/"${crypto.createHash("md5").update(stableSerialized).digest("hex").slice(0, 16)}"`;
          res.setHeader("ETag", etag);

          const ifNoneMatch = req.headers["if-none-match"];
          if (
            ifNoneMatch &&
            (ifNoneMatch === "*" ||
              ifNoneMatch
                .split(",")
                .map((s) => s.trim())
                .some(
                  (tag) => tag === etag || tag === etag.replace(/^W\//, ""),
                ))
          ) {
            return res.status(304).end();
          }
        } catch {
          /* ignora se não serializar */
        }
      }
    } else {
      payload.error = {
        code: res.statusCode === 404 ? "E_NOT_FOUND" : "E_SERVER",
        message: body && body.message ? body.message : "An error occurred",
        details: body,
      };
    }

    return originalJson.call(this, payload);
  };

  res.send = function (body) {
    // Para simplificar, consideramos enviar JSON como base do canonical payload
    // Caso seja enviado buffer ou string que não representa erro formal, envelopamos também
    // O Express chama res.json() internamente que por sua vez chama res.send()
    if (res.locals.hasSentCanonical || typeof body === "string") {
      return originalSend.call(this, body);
    }
    return originalSend.call(this, body);
  };

  next();
};
