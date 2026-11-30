import { AppError } from "../errors/AppError.js";

/**
 * Fábrica genérica de middleware para validação de esquemas Zod nas bordas da requisição HTTP (Gate D).
 *
 * Escreve os dados validados de volta em `req[target]`.
 *
 * A escrita usa `Object.defineProperty` em vez de atribuição direta porque o
 * Express 5 expõe `req.query` apenas como getter (sem setter): `req.query = x`
 * lança `TypeError: Cannot set property query`. Definir a propriedade na
 * instância sombreia o getter do protótipo e funciona igual para body, params
 * e query.
 *
 * @param {'body' | 'params' | 'query'} target - Propriedade do objeto req a ser validada.
 * @param {import('zod').ZodSchema} schema - Schema Zod correspondente.
 * @returns {import('express').RequestHandler}
 */
export const validate = (target, schema) => (req, res, next) => {
  const result = schema.safeParse(req[target]);
  if (!result.success) {
    const details = result.error.issues.map((issue) => ({
      field: issue.path.join("."),
      message: issue.message,
    }));
    return next(
      AppError.badRequest("Validation failed", "E_VALIDATION", details),
    );
  }
  Object.defineProperty(req, target, {
    value: result.data,
    writable: true,
    enumerable: true,
    configurable: true,
  });
  next();
};

export const validateBody = (schema) => validate("body", schema);
export const validateParams = (schema) => validate("params", schema);
export const validateQuery = (schema) => validate("query", schema);
