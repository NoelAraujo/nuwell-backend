export const ACTIVITY_REALTIME_PHASES = ["started", "progress", "ended"];

export function createActivityRealtimeEvents(eventPrefix) {
  return {
    started: `${eventPrefix}:started`,
    progress: `${eventPrefix}:progress`,
    ended: `${eventPrefix}:ended`,
  };
}

export function getActivityRealtimeEvent(activityRegistry, kind, phase) {
  if (!ACTIVITY_REALTIME_PHASES.includes(phase)) {
    throw new TypeError(`Unsupported activity realtime phase: ${phase}`);
  }

  const adapter = activityRegistry?.get(kind);
  const eventName = adapter?.realtime?.events?.[phase];

  if (!eventName) {
    throw new TypeError(
      `Activity kind "${kind}" has no realtime event for phase "${phase}"`,
    );
  }

  return eventName;
}

export function getActivityRealtimePhase(activityRegistry, kind, eventName) {
  const adapter = activityRegistry?.get(kind);
  const events = adapter?.realtime?.events || {};

  return (
    Object.entries(events).find(([, value]) => value === eventName)?.[0] || null
  );
}
