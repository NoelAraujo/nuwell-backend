import {
  assertActivityService,
  defineActivityAdapter,
} from "./activityAdapter.js";

function unsupportedKindError(kind) {
  const err = new Error(`Tipo de atividade não registrado: ${kind}`);
  err.status = 400;
  err.code = "E_VALIDATION";
  return err;
}

export class ActivityRegistry {
  constructor() {
    this.adapters = new Map();
  }

  register(adapterDefinition) {
    const adapter = defineActivityAdapter(adapterDefinition);

    for (const kind of adapter.kinds) {
      if (this.adapters.has(kind)) {
        throw new TypeError(
          `Activity adapter already registered for kind "${kind}"`,
        );
      }

      this.adapters.set(kind, adapter);
    }

    return this;
  }

  get(kind) {
    return (
      this.adapters.get(
        String(kind || "")
          .trim()
          .toLowerCase(),
      ) || null
    );
  }

  listKinds() {
    return Array.from(this.adapters.keys());
  }

  createService(kind, dependencies = {}) {
    const adapter = this.get(kind);

    if (!adapter) {
      throw unsupportedKindError(kind);
    }

    return assertActivityService(
      adapter.createService(dependencies),
      adapter.kind,
    );
  }
}
