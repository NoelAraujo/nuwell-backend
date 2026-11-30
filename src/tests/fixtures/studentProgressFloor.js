/**
 * Emulação em memória de `saveStudentProgressUnlessStatus` para os testes.
 *
 * A implementação real é um script Lua no Redis (atômico); aqui basta a mesma
 * regra: grava, a menos que o status atual esteja entre os protegidos.
 */

function isProtected(currentValue, protectedStatuses) {
  if (!currentValue) return false;
  const parsed =
    typeof currentValue === "string" ? JSON.parse(currentValue) : currentValue;
  return protectedStatuses.includes(parsed?.status);
}

/** Para repositórios falsos que guardam o progresso num `Map` por chave. */
export function saveUnlessStatusInMap(store, key, progress, protectedStatuses) {
  if (isProtected(store.get(key), protectedStatuses)) return false;
  store.set(key, progress);
  return true;
}

/**
 * Para mocks do cliente Redis usados com o `RedisActivityRepository` real:
 * responde ao `eval` do script com `{ keys, arguments }`.
 */
export function createEvalSaveUnlessStatus(hashes) {
  return async (_script, { keys, arguments: args }) => {
    const [key] = keys;
    const [field, value, , ...protectedStatuses] = args;
    if (!hashes.has(key)) hashes.set(key, new Map());
    const hash = hashes.get(key);
    if (isProtected(hash.get(field), protectedStatuses)) return 0;
    hash.set(field, value);
    return 1;
  };
}
