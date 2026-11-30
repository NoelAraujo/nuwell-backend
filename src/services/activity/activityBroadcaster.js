import { getActivityRealtimeEvent } from "./activityRealtime.js";
import {
  DEFAULT_PROGRESS_BATCH_WINDOW_MS,
  getCoalescerForIo,
} from "./progressCoalescer.js";

export class ActivityBroadcaster {
  constructor({
    io = null,
    roomPrefix = "session",
    activityRegistry = null,
    batchWindowMs = DEFAULT_PROGRESS_BATCH_WINDOW_MS,
  } = {}) {
    this.io = io;
    this.roomPrefix = roomPrefix;
    this.activityRegistry = activityRegistry;
    this.batchWindowMs = batchWindowMs;
  }

  emit(sessionId, event, payload) {
    if (!this.io) {
      return false;
    }

    if (event === "session:lifecycle") {
      const coalescer = getCoalescerForIo(this.io, this.batchWindowMs);
      coalescer?.cancelSession(sessionId);
    }

    this._emitNow(`${this.roomPrefix}:${sessionId}`, event, payload);
    return true;
  }

  emitActivity(sessionId, phase, progress) {
    if (!this.io) {
      return false;
    }

    const kind = progress?.activity?.kind;
    const event = getActivityRealtimeEvent(this.activityRegistry, kind, phase);

    const targetSessionId =
      phase === "progress" ? `${sessionId}:teacher` : sessionId;
    const targetRoom = `${this.roomPrefix}:${targetSessionId}`;

    if (phase === "progress" && this.batchWindowMs > 0) {
      const coalescer = getCoalescerForIo(this.io, this.batchWindowMs);
      if (coalescer) {
        coalescer.enqueue(`${targetRoom}::${event}`, sessionId, () => {
          this._emitNow(targetRoom, event, progress);
        });
        return true;
      }
    } else {
      const coalescer = getCoalescerForIo(this.io, this.batchWindowMs);
      coalescer?.cancelSession(sessionId);
    }

    this._emitNow(targetRoom, event, progress);
    return true;
  }

  _emitNow(targetRoom, event, payload) {
    this.io.to(targetRoom).emit("update", {
      success: true,
      data: {
        event,
        payload,
      },
    });
  }
}
