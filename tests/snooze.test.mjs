import assert from "node:assert/strict";
import { test } from "node:test";
import { quotaNotice, snoozeActive } from "../web/snooze.js";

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
