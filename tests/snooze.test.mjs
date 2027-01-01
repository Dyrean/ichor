import assert from "node:assert/strict";
import { test } from "node:test";
import { quotaNotice, snoozeActive, canSettle, isSettled, sidebarGroups, homeGroups } from "../web/snooze.js";

test("quota reset is anchored to the message, including multi-day countdowns", () => {
  const when = "2027-01-01T10:00:00Z";
  assert.equal(quotaNotice("⚠ Individual quota reached. Resets in 49h9m24s.", when).reset, Date.parse("2027-01-03T11:09:24Z"));
  assert.equal(quotaNotice("Rate limit exceeded. Retry in 2 minutes.", when, true).reset, Date.parse(when) + 120000);
  assert.equal(quotaNotice("Usage limit reached", when).reset, 0);
  assert.equal(quotaNotice("Quota reached. Resets in 1h", "").reset, 0);
  assert.equal(quotaNotice("We fixed a rate limit issue", when), null);
  assert.equal(quotaNotice("⚠ Project missing", when), null);
});

test("expiry, new activity, work and archiving end a snooze", () => {
  const saved = { until: 20, activity: "a" };
  const t = { active_at: "a" };
  assert(snoozeActive(saved, t, 10, false));
  assert(!snoozeActive(saved, t, 20, false));
  assert(!snoozeActive(saved, t, 10, true));
  assert(!snoozeActive(saved, { active_at: "b" }, 10, false));
  assert(!snoozeActive(saved, { ...t, archived: 1 }, 10, false));
});

test("provider countdowns distinguish milliseconds, fractions and compound durations", () => {
  const when = "2027-01-01T10:00:00Z";
  for (const [duration, ms] of [
    ["500ms", 500], ["250 milliseconds", 250], ["1.5 hours", 5400000],
    ["1 hour, 30 minutes", 5400000], ["2m and 5s", 125000], ["1s250ms", 1250],
  ]) {
    assert.equal(quotaNotice("Rate limit exceeded. Retry in " + duration, when, true).reset, Date.parse(when) + ms, duration);
  }
  assert.equal(quotaNotice("Quota exhausted. Retry in 1 minute", when).reset, Date.parse(when) + 60000);
  assert.equal(quotaNotice("Quota reached. Resets in 2 months", when).reset, 0);
});

test("finishing a turn never moves a thread to Settled", () => {
  const thread = { run_status: "completed", settled: 0 };
  assert(canSettle(thread, false));
  assert(!isSettled(thread, false));
  const chosen = { ...thread, settled: 1 };
  assert(isSettled(chosen, false));
  assert(!isSettled(chosen, true));
  assert(!isSettled({ ...chosen, run_status: "running" }, false));
  assert(!canSettle({ ...thread, pinned: 1 }, false));
  assert(!canSettle({ ...thread, parent_id: "parent" }, false));
  assert(!snoozeActive({ until: 20 }, chosen, 10, false));
});

test("workspace snoozes respect reopen, expiry and a changed deadline", () => {
  const saved = { shared: true, until: 20, activity: "a" };
  const t = { snoozed_until: 20, active_at: "a" };
  assert(snoozeActive(saved, t, 10, false));
  assert(!snoozeActive(saved, t, 20, false));
  assert(!snoozeActive(saved, { ...t, snoozed_until: 0 }, 10, false));
  assert(!snoozeActive(saved, { ...t, snoozed_until: 30 }, 10, false));
});

test("sidebar pins appear once, with their crew, and history stays separate", () => {
  const sessions = [
    { id: "p", pinned: 1 }, { id: "child", parent_id: "p" }, { id: "open" },
    { id: "later", pinned: 1 }, { id: "done", settled: 1 }, { id: "old", archived: 1 },
  ];
  const groups = sidebarGroups(sessions, new Map([["later", { until: 10 }]]), (s) => isSettled(s, false));
  assert.deepEqual(groups.pinned, [sessions[0]]);
  assert.deepEqual(groups.under(sessions[0]), [sessions[1]]);
  assert.deepEqual(groups.regular, [sessions[2]]);
  assert.deepEqual(groups.sleeping, [sessions[3]]);
  assert.deepEqual(groups.done, [sessions[4]]);
  assert.deepEqual(groups.archived, [sessions[5]]);
});

test("Home keeps overflow, requests and active work out of Continue", () => {
  const sessions = Array.from({ length: 20 }, (_, id) => ({ id }));
  sessions[16].pull_status = "conflict";
  sessions[17].archived = 1;
  const busy = new Set(sessions.slice(0, 16).map((s) => s.id));
  const groups = homeGroups(sessions, new Map([[18, {}]]), () => false, (id) => id < 7, busy);
  assert.deepEqual(groups.asking, [...sessions.slice(0, 7), sessions[16]]);
  assert.deepEqual(groups.working, sessions.slice(7, 16));
  assert.deepEqual(groups.rest, [sessions[19]]);
});
