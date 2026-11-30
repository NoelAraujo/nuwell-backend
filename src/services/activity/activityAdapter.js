export const ACTIVITY_SERVICE_METHODS = [
  "start",
  "getProgress",
  "reportProgress",
  "end",
];

function normalizeKind(value) {
  return String(value || "")
    .trim()
    .toLowerCase();
}

function normalizeKinds(adapter) {
  const rawKinds = Array.isArray(adapter.kinds)
    ? adapter.kinds
    : [adapter.kind];
  const kinds = Array.from(
    new Set(rawKinds.map(normalizeKind).filter(Boolean)),
  );

  if (!kinds.length) {
    throw new TypeError("Activity adapter requires kind or kinds");
  }

  return kinds;
}

export function assertActivityService(service, kind = "activity") {
  if (!service || typeof service !== "object") {
    throw new TypeError(`Activity service for "${kind}" must be an object`);
  }

  for (const methodName of ACTIVITY_SERVICE_METHODS) {
    if (typeof service[methodName] !== "function") {
      throw new TypeError(
        `Activity service for "${kind}" is missing method "${methodName}"`,
      );
    }
  }

  return service;
}

export function defineActivityAdapter(adapter) {
  if (!adapter || typeof adapter !== "object") {
    throw new TypeError("Activity adapter must be an object");
  }

  const kinds = normalizeKinds(adapter);
  const activityType = normalizeKind(
    adapter.activityType || kinds[0].split(".")[0],
  );

  if (!activityType) {
    throw new TypeError("Activity adapter requires activityType");
  }

  if (typeof adapter.createService !== "function") {
    throw new TypeError(
      `Activity adapter "${kinds[0]}" requires createService`,
    );
  }

  return Object.freeze({
    ...adapter,
    kind: kinds[0],
    kinds,
    activityType,
  });
}
