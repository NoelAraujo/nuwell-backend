/**
 * Janela fixa de rate-limit em memória, por chave. Seguro para eventos de
 * socket porque uma conexão específica sempre é atendida pelo mesmo processo
 * durante todo seu ciclo de vida (mesmo com múltiplas réplicas atrás do
 * adapter Redis) — não precisa de estado distribuído.
 */
export function createRateLimiter({ windowMs, max }) {
  const hits = new Map();

  function isAllowed(key) {
    const now = Date.now();
    const entry = hits.get(key);
    if (!entry || now >= entry.resetAt) {
      hits.set(key, { count: 1, resetAt: now + windowMs });
      return true;
    }
    entry.count += 1;
    return entry.count <= max;
  }

  return { isAllowed };
}
