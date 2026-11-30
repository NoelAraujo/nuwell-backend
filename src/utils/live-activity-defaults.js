/**
 * Default limits and tunables shared across the live activity stack.
 *
 * Keep this module dependency-free so it can be imported from parsers,
 * contracts, services and views without risk of circular imports.
 */

/**
 * Default maximum number of characters accepted by an open-response activity.
 * Used by the parser, the markdown adapter, the zod contracts and the
 * frontend views. Centralising the value here keeps every layer in sync.
 */
export const OPEN_RESPONSE_DEFAULT_MAX_LENGTH = 500;

/**
 * Upper bound accepted by the OpenResponse schema. Protects the API
 * from oversized payloads while accommodating realistic student answers.
 */
export const OPEN_RESPONSE_MAX_LENGTH_LIMIT = 10000;
