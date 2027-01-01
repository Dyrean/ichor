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

export function sidebarGroups(sessions, snoozes, finished) {
  const sleeping = sessions.filter((s) => snoozes.has(s.id)).sort((a, b) => snoozes.get(a.id).until - snoozes.get(b.id).until);
  const archived = sessions.filter((s) => s.archived);
  const own = sessions.filter((s) => !s.archived && !snoozes.has(s.id));
  const listed = new Set(own.map((s) => s.id));
  const teams = [], done = [], pinned = [], regular = [];
  const children = new Map();
  for (const s of own) {
    if (s.is_lead) teams.push(s);
    else if (s.parent_id && listed.has(s.parent_id)) {
      if (!children.has(s.parent_id)) children.set(s.parent_id, []);
      children.get(s.parent_id).push(s);
    } else if (finished(s)) done.push(s);
    else if (s.pinned) pinned.push(s);
    else regular.push(s);
  }
  teams.sort((a, b) => (b.pinned ?? 0) - (a.pinned ?? 0));
  return { sleeping, archived, teams, done, pinned, regular, under: (s) => children.get(s.id) ?? [] };
}

// Classify before limiting the number of visible rows so overflow stays in its section.
export function homeGroups(sessions, snoozes, finished, needs, busy) {
  const asking = [], working = [], idle = [];
  for (const s of sessions) {
    if (s.archived || snoozes.has(s.id) || finished(s)) continue;
    const active = busy.has(s.id);
    if (needs(s.id) || (!active && ["ready", "changes", "failing", "conflict"].includes(s.pull_status))) asking.push(s);
    else if (active) working.push(s);
    else if (!s.parent_id) idle.push(s);
  }
  return { asking, working, rest: idle.slice(0, Math.max(3, 6 - asking.length - working.length)) };
}
