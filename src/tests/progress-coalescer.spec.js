import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { ActivityBroadcaster } from "../services/activity/activityBroadcaster.js";
import { createDefaultActivityRegistry } from "../services/activity/defaultActivityRegistry.js";
import {
  clearCoalescerForIo,
  DEFAULT_PROGRESS_BATCH_WINDOW_MS,
} from "../services/activity/progressCoalescer.js";

describe("ActivityBroadcaster progress batching (coalescing)", () => {
  let activityRegistry;

  beforeEach(() => {
    vi.useFakeTimers();
    activityRegistry = createDefaultActivityRegistry();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  function createMockIo() {
    const emit = vi.fn();
    const to = vi.fn(() => ({ emit }));
    const io = { to };
    return { io, to, emit };
  }

  function makeProgress(sessionId, count, kind = "code.typing") {
    return {
      activity: { sessionId, kind },
      summary: { total: count },
    };
  }

  it("emits the first progress immediately and coalesces a burst into a single trailing emit", () => {
    const { io, to, emit } = createMockIo();

    // Simulate separate HTTP requests creating a new ActivityBroadcaster per request
    const b1 = new ActivityBroadcaster({ io, activityRegistry });
    const b2 = new ActivityBroadcaster({ io, activityRegistry });
    const b3 = new ActivityBroadcaster({ io, activityRegistry });

    b1.emitActivity("SESS-1", "progress", makeProgress("SESS-1", 1));
    b2.emitActivity("SESS-1", "progress", makeProgress("SESS-1", 2));
    b3.emitActivity("SESS-1", "progress", makeProgress("SESS-1", 50));

    // Leading edge emitted immediately
    expect(emit).toHaveBeenCalledTimes(1);
    expect(to).toHaveBeenCalledWith("session:SESS-1:teacher");
    expect(emit.mock.calls[0][1].data.payload.summary.total).toBe(1);

    // Before window expires, no additional emit
    vi.advanceTimersByTime(DEFAULT_PROGRESS_BATCH_WINDOW_MS - 1);
    expect(emit).toHaveBeenCalledTimes(1);

    // At window end, only the latest snapshot (50) is emitted
    vi.advanceTimersByTime(1);
    expect(emit).toHaveBeenCalledTimes(2);
    expect(emit.mock.calls[1][1].data.payload.summary.total).toBe(50);

    // After another quiet window, no extra emissions occur
    vi.advanceTimersByTime(DEFAULT_PROGRESS_BATCH_WINDOW_MS * 2);
    expect(emit).toHaveBeenCalledTimes(2);

    clearCoalescerForIo(io);
  });

  it("caps sustained bursts to at most 1 broadcast per batch window", () => {
    const { io, emit } = createMockIo();
    const broadcaster = new ActivityBroadcaster({
      io,
      activityRegistry,
      batchWindowMs: 250,
    });

    // 100 updates over 1000ms (every 10ms)
    for (let i = 1; i <= 100; i++) {
      broadcaster.emitActivity("SESS-2", "progress", makeProgress("SESS-2", i));
      vi.advanceTimersByTime(10);
    }
    vi.advanceTimersByTime(250);

    // 1 leading + 4 trailing windows over 1s = 5 total instead of 100
    expect(emit.mock.calls.length).toBeLessThanOrEqual(6);
    expect(emit.mock.calls.at(-1)[1].data.payload.summary.total).toBe(100);

    clearCoalescerForIo(io);
  });

  it("cancels pending stale progress when ended or session:lifecycle is emitted", () => {
    const { io, emit } = createMockIo();
    const broadcaster = new ActivityBroadcaster({ io, activityRegistry });

    broadcaster.emitActivity("SESS-3", "progress", makeProgress("SESS-3", 1));
    broadcaster.emitActivity("SESS-3", "progress", makeProgress("SESS-3", 2));
    expect(emit).toHaveBeenCalledTimes(1);

    // Activity ends before the 250ms window flushes
    broadcaster.emitActivity("SESS-3", "ended", makeProgress("SESS-3", 2));
    expect(emit).toHaveBeenCalledTimes(2);
    expect(emit.mock.calls[1][1].data.event).toMatch(/:ended$/);

    // Pending progress (count=2) must NOT fire after ended
    vi.advanceTimersByTime(DEFAULT_PROGRESS_BATCH_WINDOW_MS * 2);
    expect(emit).toHaveBeenCalledTimes(2);

    clearCoalescerForIo(io);
  });

  it("isolates coalescing windows across different sessions", () => {
    const { io, emit } = createMockIo();
    const broadcaster = new ActivityBroadcaster({ io, activityRegistry });

    broadcaster.emitActivity("SESS-A", "progress", makeProgress("SESS-A", 1));
    broadcaster.emitActivity("SESS-B", "progress", makeProgress("SESS-B", 1));

    // Both sessions emit their leading update immediately
    expect(emit).toHaveBeenCalledTimes(2);

    clearCoalescerForIo(io);
  });
});
