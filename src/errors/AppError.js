/**
 * Classe base canônica para erros operacionais e de domínio do Nuwell Backend.
 */
export class AppError extends Error {
  /**
   * @param {string} message - Mensagem descritiva do erro.
   * @param {number} [status=500] - Código de status HTTP.
   * @param {string} [code="E_SERVER"] - Código canônico de erro estável.
   * @param {any} [details=null] - Detalhes adicionais estruturados (ex: issues de validação Zod).
   */
  constructor(message, status = 500, code = "E_SERVER", details = null) {
    super(message);
    this.name = this.constructor.name;
    this.status = status;
    this.code = code;
    this.details = details;
    if (Error.captureStackTrace) {
      Error.captureStackTrace(this, this.constructor);
    }
  }

  /**
   * Erro 400 - Requisição inválida ou falha de validação.
   */
  static badRequest(message, code = "E_VALIDATION", details = null) {
    return new AppError(message, 400, code, details);
  }

  /**
   * Erro 401 - Não autenticado.
   */
  static unauthorized(message = "Não autorizado", code = "E_AUTH") {
    return new AppError(message, 401, code);
  }

  /**
   * Erro 403 - Acesso proibido.
   */
  static forbidden(message = "Acesso negado", code = "E_AUTH") {
    return new AppError(message, 403, code);
  }

  /**
   * Erro 404 - Recurso não encontrado.
   */
  static notFound(message = "Recurso não encontrado", code = "E_NOT_FOUND") {
    return new AppError(message, 404, code);
  }

  /**
   * Erro 409 - Conflito de estado de recurso.
   */
  static conflict(message, code = "E_CONFLICT") {
    return new AppError(message, 409, code);
  }

  /**
   * Erro 500 - Erro interno do servidor.
   */
  static internal(message = "Erro interno do servidor", code = "E_SERVER") {
    return new AppError(message, 500, code);
  }
}
