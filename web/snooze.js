// Provider countdowns are relative to the stored message, even after a reload.
export function quotaNotice(text, createdAt, error = false) {
  if (!text || text.length > 2000 || (!error && !/^\s*(?:⚠|(?:individual |weekly |daily )?quota (?:reached|exceeded)|usage limit reached)/i.test(text))) return null;
  if (!/\b(?:quota (?:reached|exceeded|exhausted)|rate[ _-]?limit(?:ed|[ _-]exceeded)?|usage limit|too many requests|resource_exhausted|out of credits)\b/i.test(text)) return null;
  const countdown = /(?:resets?|retry|try again) in\s*((?:\d+\s*(?:days?|hours?|minutes?|seconds?|[dhms])\s*)+)/i.exec(text);
  const units = { d: 86400, h: 3600, m: 60, s: 1 };
  let seconds = 0;
  for (const [, n, unit] of (countdown?.[1] || "").toLowerCase().matchAll(/(\d+)\s*([dhms])/g)) seconds += Number(n) * units[unit];
  const reset = Date.parse(createdAt) + seconds * 1000;
  return { text, reset: seconds && Number.isFinite(new Date(reset).getTime()) ? reset : 0 };
}

export function snoozeActive(saved, thread, now, working) {
  return Boolean(saved && saved.until > now && !working && !thread.archived && !thread.parent_id &&
    !thread.is_lead && saved.activity === thread.active_at);
}
