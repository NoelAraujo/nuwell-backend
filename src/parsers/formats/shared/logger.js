// Minimal parser-local logger shim used by shared format helpers.
import { config } from "../../../config/env.js";

const logger = {
  info: (...args) => config.LOG_VERBOSE && console.log("[INFO]", ...args),
  warn: (...args) => config.LOG_VERBOSE && console.warn("[WARN]", ...args),
  error: (...args) => console.error("[ERROR]", ...args),
  debug: (...args) => config.LOG_VERBOSE && console.log("[DEBUG]", ...args),
};

export default logger;
