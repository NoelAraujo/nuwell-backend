export const DEFAULT_PROGRESS_BATCH_WINDOW_MS = 250;

/**
 * Coalesces high-frequency snapshot broadcasts (e.g. student progress bursts)
 * using a leading + trailing throttle window per (room, event) key:
 * - First update in an idle window is emitted immediately (0 ms latency).
 * - Additional updates arriving during the window replace the pending snapshot.
 * - At window end, only the latest pending snapshot is emitted (at most 1/windowMs).
 * - Lifecycle transitions (`started`, `ended`, `session:lifecycle`) cancel any
 *   stale pending progress for the same session so out-of-order snapshots never land.
 */
export class ProgressCoalescer {
  constructor({ windowMs = DEFAULT_PROGRESS_BATCH_WINDOW_MS } = {}) {
    this.windowMs = windowMs;
    /** @type {Map<string, { sessionId: string, pending: (() => void) | null, timer: ReturnType<typeof setTimeout> }>} */
    this.entries = new Map();
  }

  enqueue(key, sessionId, emitFn) {
    if (this.windowMs <= 0) {
      emitFn();
      return;
    }

    const existing = this.entries.get(key);
    if (existing) {
      existing.pending = emitFn;
      return;
    }

    emitFn();
    const timer = this._scheduleFlush(key);
    this.entries.set(key, {
      sessionId,
      pending: null,
      timer,
    });
  }

  cancelSession(sessionId) {
    for (const [key, entry] of this.entries.entries()) {
      if (entry.sessionId === sessionId) {
        clearTimeout(entry.timer);
        this.entries.delete(key);
      }
    }
  }

  flushAll() {
    for (const [key, entry] of this.entries.entries()) {
      clearTimeout(entry.timer);
      const pending = entry.pending;
      this.entries.delete(key);
      if (pending) {
        pending();
      }
    }
  }

  clear() {
    for (const entry of this.entries.values()) {
      clearTimeout(entry.timer);
    }
    this.entries.clear();
  }

  _scheduleFlush(key) {
    const timer = setTimeout(() => {
      const entry = this.entries.get(key);
      if (!entry) return;

      if (entry.pending) {
        const nextEmit = entry.pending;
        entry.pending = null;
        nextEmit();
        entry.timer = this._scheduleFlush(key);
        return;
      }

      this.entries.delete(key);
    }, this.windowMs);

    if (typeof timer.unref === "function") {
      timer.unref();
    }
    return timer;
  }
}

/** @type {WeakMap<object, ProgressCoalescer>} */
const coalescersByIo = new WeakMap();

export function getCoalescerForIo(
  io,
  windowMs = DEFAULT_PROGRESS_BATCH_WINDOW_MS,
) {
  if (!io || typeof io !== "object") {
    return null;
  }
  let coalescer = coalescersByIo.get(io);
  if (!coalescer) {
    coalescer = new ProgressCoalescer({ windowMs });
    coalescersByIo.set(io, coalescer);
  }
  return coalescer;
}

export function clearCoalescerForIo(io) {
  if (!io || typeof io !== "object") return;
  const coalescer = coalescersByIo.get(io);
  if (coalescer) {
    coalescer.clear();
    coalescersByIo.delete(io);
  }
}
