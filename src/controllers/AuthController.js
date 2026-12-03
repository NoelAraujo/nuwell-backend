import { randomBytes, createHash } from "crypto";
import { AUTH_TOKEN_TTL_SECONDS } from "../contracts/live-activity.contract.js";
import { ValidateTokenSchema } from "../schemas/auth.js";
import { EVENTOS } from "../services/statsService.js";
import { AppError } from "../errors/AppError.js";
import { endedKey, studentTokensKey } from "../services/liveSessionService.js";

function hashOwnerSecret(secret) {
  return createHash("sha256").update(secret).digest("hex");
}

/**
 * Conta uma aula entregue, uma única vez por sessão.
 *
 * "Aula entregue" é a apresentação publicada que teve pelo menos um aluno
 * entrando. O serviço de métricas deduplica pela chave da sessão, então o
 * segundo aluno da mesma aula não soma de novo.
 *
 * Nunca lança e nunca é aguardado: falha de métrica não pode impedir um aluno
 * de entrar na aula.
 */
function registrarAulaEntregue(container, sessionId) {
  try {
    const statsService = container?.getStatsService?.();
    if (!statsService) return;
    Promise.resolve(
      statsService.registrar({
        evento: EVENTOS.CLASS_DELIVERED,
        chaveUnica: sessionId,
      }),
    ).catch(() => {});
  } catch {
    /* métrica nunca quebra a resposta */
  }
}

/**
 * Controller handling authentication, capability tokens, TOFU ownership,
 * revocation, and validation endpoints.
 */
export class AuthController {
  /**
   * Generates capability token and persists session metadata in Redis.
   */
  static async issueCapabilityToken(req, res, next) {
    try {
      const { sessionId, role, scope, professorName, ownerSecret, studentKey } =
        req.body;
      const tokenService = req.container.getTokenService();
      const redis = req.container.getRedis();

      // Código antigo de uma sessão reiniciada não aceita novas entradas.
      if (await redis.get(endedKey(sessionId))) {
        throw new AppError(
          "Esta sessão foi encerrada pelo professor. Use o código novo.",
          410,
          "E_SESSION_ENDED",
        );
      }

      let existingMeta = null;
      try {
        const existingMetaStr = await redis.get(`session:${sessionId}`);
        if (existingMetaStr) {
          existingMeta = JSON.parse(existingMetaStr);
        }
      } catch {
        // ignore JSON parse or key lookup failures
      }

      const ownerKey = `session:${sessionId}:owner`;
      const existingOwnerHash = await redis.get(ownerKey);

      // Aluno só pode entrar em sessão já aberta por um professor; código inventado não cria sessão.
      if (role === "student" && !existingOwnerHash) {
        throw new AppError(
          "Sessão não encontrada. Confira o código exibido pelo professor.",
          404,
          "E_SESSION_NOT_FOUND",
        );
      }

      // TOFU robusto: só quem provar posse do segredo gerado pelo servidor no
      // instante da criação pode reivindicar o papel de professor novamente.
      // Falha na verificação nunca gera erro visível — apenas rebaixa em
      // silêncio para "student", sem denunciar a tentativa.
      let resolvedRole = role;
      let issuedOwnerSecret;
      let ownership = "n/a";

      if (role === "teacher") {
        if (!existingOwnerHash) {
          // A posse é reivindicada com SET NX, não com ler-e-depois-gravar: dois
          // pedidos simultâneos para a mesma sessão nova passavam ambos pelo
          // `get` vazio e viravam dono, cada um com um segredo diferente — e só
          // o hash do último valia. Agora exatamente um vence; o outro é
          // tratado como quem chegou sem o segredo.
          const candidateSecret = randomBytes(32).toString("hex");
          const claimed = await redis.set(
            ownerKey,
            hashOwnerSecret(candidateSecret),
            { NX: true, EX: AUTH_TOKEN_TTL_SECONDS },
          );
          if (claimed) {
            ownership = "created";
            issuedOwnerSecret = candidateSecret;
          } else {
            ownership = "downgraded:lost-claim-race";
            resolvedRole = "student";
          }
        } else {
          const suppliedHash = ownerSecret
            ? hashOwnerSecret(ownerSecret)
            : null;
          if (!suppliedHash || suppliedHash !== existingOwnerHash) {
            ownership = suppliedHash
              ? "downgraded:wrong-secret"
              : "downgraded:no-secret";
            resolvedRole = "student";
          } else {
            ownership = "verified";
            await redis.expire(ownerKey, AUTH_TOKEN_TTL_SECONDS);
          }
        }
      }

      const resolvedProfessorName =
        professorName || (existingMeta && existingMeta.professorName) || "";

      // If teacher, or if no session metadata exists, write it
      if (resolvedRole === "teacher" || !existingMeta) {
        await redis.setEx(
          `session:${sessionId}`,
          AUTH_TOKEN_TTL_SECONDS,
          JSON.stringify({
            role:
              resolvedRole === "teacher"
                ? "teacher"
                : existingMeta
                  ? existingMeta.role
                  : "student",
            scope,
            professorName: resolvedProfessorName,
            createdAt: existingMeta ? existingMeta.createdAt : Date.now(),
          }),
        );
      }

      await redis.zAdd("sessions:expires", [
        {
          score: Date.now() + AUTH_TOKEN_TTL_SECONDS * 1000,
          value: sessionId,
        },
      ]);

      const token = tokenService.createCapabilityToken({
        sessionId,
        scope,
        role: resolvedRole,
        studentKey,
      });
      const dec = tokenService.verifyTokenSignature(token);
      if (role === "teacher") {
        const log = req.container.getLogger?.();
        const entry = {
          sessionId,
          requestedRole: role,
          resolvedRole,
          ownership,
          jti: dec.jti ? `…${String(dec.jti).slice(-6)}` : undefined,
        };
        if (resolvedRole === role) {
          log?.info("[live-debug] auth: token emitido", entry);
        } else {
          log?.warn("[live-debug] auth: professor REBAIXADO para aluno", entry);
        }
      }
      await redis.sAdd(`session:${sessionId}:tokens`, dec.jti);
      await redis.expire(`session:${sessionId}:tokens`, AUTH_TOKEN_TTL_SECONDS);
      if (resolvedRole === "student") {
        await redis.sAdd(studentTokensKey(sessionId), dec.jti);
        await redis.expire(studentTokensKey(sessionId), AUTH_TOKEN_TTL_SECONDS);
      }

      const responseData = {
        token,
        expiresIn: AUTH_TOKEN_TTL_SECONDS,
      };
      if (resolvedProfessorName) {
        responseData.professorName = resolvedProfessorName;
      }
      if (issuedOwnerSecret) {
        responseData.ownerSecret = issuedOwnerSecret;
      }

      // Métrica anônima: alguém entrou na aula.
      //
      // Vale o papel RESOLVIDO, não o pedido: uma tentativa de professor sem o
      // segredo de posse é rebaixada para "student" acima, e um pedido não pode
      // virar "aula entregue" sozinho.
      if (resolvedRole === "student") {
        registrarAulaEntregue(req.container, sessionId);
      }

      res.status(200).json({
        success: true,
        data: responseData,
        requestId: req.id,
      });
    } catch (err) {
      next(err);
    }
  }

  /**
   * Revokes a token by adding it to the TRL (Token Revocation List).
   */
  static async revokeToken(req, res, next) {
    try {
      const { tokenId } = req.body;
      const tokenService = req.container.getTokenService();

      await tokenService.revokeToken(
        tokenId,
        "manual",
        "user requested logout",
      );

      res.status(200).json({
        success: true,
        data: {
          revoked: true,
        },
        requestId: req.id,
      });
    } catch (err) {
      next(err);
    }
  }

  /**
   * Validates if token signature is valid and not listed in TRL.
   */
  static async validateToken(req, res, next) {
    try {
      const authHeader = req.headers.authorization;
      if (!authHeader) {
        return res.status(400).json({
          success: false,
          error: {
            code: "E_VALIDATION",
            message: "Missing Authorization header",
          },
          requestId: req.id,
        });
      }
      const result = ValidateTokenSchema.safeParse({
        authorization: authHeader,
      });

      if (!result.success) {
        return res.status(400).json({
          success: false,
          error: { code: "E_VALIDATION", message: "Invalid token format" },
          requestId: req.id,
        });
      }

      const tokenStr = authHeader.split(" ")[1];
      const tokenService = req.container.getTokenService();
      let decoded;

      try {
        decoded = tokenService.verifyTokenSignature(tokenStr);
      } catch {
        return res.status(200).json({
          success: true,
          data: { valid: false },
          requestId: req.id,
        });
      }

      const { jti, exp } = decoded;
      const isRevoked = await tokenService.isTokenRevoked(jti);

      if (isRevoked) {
        return res.status(200).json({
          success: true,
          data: { valid: false },
          requestId: req.id,
        });
      }

      res.status(200).json({
        success: true,
        data: { valid: true, exp },
        requestId: req.id,
      });
    } catch (err) {
      next(err);
    }
  }

  /**
   * Protected route test handler.
   */
  static getProtected(req, res) {
    res.status(200).json({
      success: true,
      data: {
        message: "Acesso permitido",
        user: req.user,
      },
      requestId: req.id,
    });
  }
}
