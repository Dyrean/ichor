// Provider countdowns are relative to the stored message, even after a reload.
export function quotaNotice(text, createdAt, error = false) {
  if (!text || text.length > 2000 || (!error && !/^\s*(?:⚠|(?:individual |weekly |daily )?quota (?:reached|exceeded|exhausted)|usage limit reached)/i.test(text))) return null;
  if (!/\b(?:quota (?:reached|exceeded|exhausted)|rate[ _-]?limit(?:ed|[ _-]exceeded)?|usage limit|too many requests|resource_exhausted|out of credits)\b/i.test(text)) return null;
  const start = /(?:resets?|retry|try again) in\s*/i.exec(text);
  const units = { d: 86400000, h: 3600000, m: 60000, s: 1000, ms: 1 };
  // Read adjacent duration components only, stopping before unrelated numbers.
  const part = /(\d+(?:\.\d+)?)\s*(milliseconds?|ms|days?|hours?|minutes?|seconds?|[dhms])(?![a-z])\s*,?\s*(?:and\s+)?/iy;
  let delay = 0;
  if (start) {
    part.lastIndex = start.index + start[0].length;
    for (let match; (match = part.exec(text));) {
      const unit = match[2].toLowerCase();
      delay += Number(match[1]) * units[unit === "ms" || unit.startsWith("milli") ? "ms" : unit[0]];
    }
  }
  const reset = Date.parse(createdAt) + Math.round(delay);
  return { text, reset: delay && Number.isFinite(new Date(reset).getTime()) ? reset : 0 };
}

export function snoozeActive(saved, thread, now, working) {
  return Boolean(saved && !thread.settled && (!saved.shared || saved.until === thread.snoozed_until) &&
    saved.until > now && !working && !thread.archived && !thread.parent_id &&
    !thread.is_lead && saved.activity === thread.active_at);
}

export function canSettle(t, working) {
  return !working && t.run_status !== "running" && !t.archived && !t.pinned && !t.source &&
    !t.is_lead && !t.parent_id && !t.pending_work && !t.timer_at && !t.goal && !t.proposed;
}

export function isSettled(t, working) {
  return Boolean(t.settled && !working && t.run_status !== "running" && !t.archived && !t.pinned && !t.parent_id && !t.is_lead);
}
