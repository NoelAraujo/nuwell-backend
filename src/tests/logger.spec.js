import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { createLogger } from "../services/logger.js";
import winston from "winston";

describe("Logger Service (stdout)", () => {
  let logSpy;

  beforeEach(() => {
    // Interceptar a base do Winston para o mock funcionar independente do transport interno
    logSpy = vi
      .spyOn(winston.transports.Console.prototype, "log")
      .mockImplementation((info, next) => {
        if (next) next();
      });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("logger escreve para stdout (expect(logSpy)...)", () => {
    const logger = createLogger();
    logger.info("Test log info 123");

    // Testa se o logger disparou no Console
    expect(logSpy).toHaveBeenCalled();

    // Pega o objeto INFO que o winston estava enviando
    const callArgs = logSpy.mock.calls[0][0];

    expect(callArgs.level).toBe("info");
    expect(callArgs.message).toBe("Test log info 123");
  });
});
