import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  buildEventDedupeKey,
  buildWeeklySlots,
  checkWeeklyQuota,
  findOpenSlots,
  getIsoWeekKey,
  localDateTimeToUtcIso,
} from "../lib/slots.mjs";

describe("slots and timezone/DST helpers", () => {
  it("converts America/Chicago local datetimes to UTC accurately across CST and CDT", () => {
    // Winter (CST = UTC-6)
    assert.equal(
      localDateTimeToUtcIso("2026-12-07T10:00:00", "America/Chicago"),
      "2026-12-07T16:00:00.000Z",
    );
    // Summer (CDT = UTC-5)
    assert.equal(
      localDateTimeToUtcIso("2026-07-06T10:00:00", "America/Chicago"),
      "2026-07-06T15:00:00.000Z",
    );
    // Day after 2026 US spring-forward (Mar 8, 2026 -> CDT)
    assert.equal(
      localDateTimeToUtcIso("2026-03-09T10:00:00", "America/Chicago"),
      "2026-03-09T15:00:00.000Z",
    );
    // Day after 2026 US fall-back (Nov 1, 2026 -> CST)
    assert.equal(
      localDateTimeToUtcIso("2026-11-02T10:00:00", "America/Chicago"),
      "2026-11-02T16:00:00.000Z",
    );
  });

  it("builds 5 weekly slots with correct ISO week key and formats", () => {
    assert.equal(getIsoWeekKey("2026-12-07"), "2026-W50");
    const slots = buildWeeklySlots("2026-12-07", "America/Chicago");
    assert.equal(slots.length, 5);
    assert.deepEqual(
      slots.map((s) => [s.slot, s.format, s.scheduledLocal]),
      [
        [1, "video", "2026-12-07T10:00:00"],
        [2, "graphic", "2026-12-08T12:00:00"],
        [3, "graphic", "2026-12-09T10:00:00"],
        [4, "video", "2026-12-10T12:00:00"],
        [5, "graphic", "2026-12-11T10:00:00"],
      ],
    );
  });

  it("finds open slots idempotently and increments nextVersion for rejected/failed/superseded slots", () => {
    const weekly = buildWeeklySlots("2026-12-07");
    const existing = [
      { slot: 1, version: 1, status: "pending_approval" },
      { slot: 2, version: 1, status: "approved" },
      { slot: 3, version: 1, status: "failed" },
      { slot: 4, version: 1, status: "superseded" },
      { slot: 4, version: 2, status: "rejected" },
    ];

    const { openSlots, activeSlots } = findOpenSlots(weekly, existing);
    assert.deepEqual(activeSlots.map((s) => s.slot), [1, 2]);
    assert.deepEqual(
      openSlots.map((s) => ({ slot: s.slot, nextVersion: s.nextVersion })),
      [
        { slot: 3, nextVersion: 2 },
        { slot: 4, nextVersion: 3 },
        { slot: 5, nextVersion: 1 },
      ],
    );
  });

  it("enforces weekly quota and builds deterministic namespaced event dedupe keys", () => {
    assert.deepEqual(checkWeeklyQuota({ activeCount: 3, requestedCount: 2, weeklyQuota: 5 }), {
      withinQuota: true,
      remaining: 2,
      requestedCount: 2,
      weeklyQuota: 5,
      needsConfirmation: false,
    });
    assert.equal(
      checkWeeklyQuota({ activeCount: 4, requestedCount: 2, weeklyQuota: 5 }).needsConfirmation,
      true,
    );

    assert.equal(
      buildEventDedupeKey("slack_event", { event_id: "Ev123" }),
      "slack_event:Ev123",
    );
    assert.equal(
      buildEventDedupeKey("slack_action", {
        team: { id: "T1" },
        channel: { id: "C1" },
        message: { ts: "1700000000.000100" },
        user: { id: "U1" },
        actions: [{ action_id: "content_approve", action_ts: "1700000001.000200" }],
      }),
      "slack_action:T1:C1:1700000000.000100:content_approve:1700000001.000200:U1",
    );
    assert.equal(
      buildEventDedupeKey("slack_view", {
        team: { id: "T1" },
        user: { id: "U1" },
        view: { id: "V1", hash: "abc" },
      }),
      "slack_view:T1:V1:abc:U1",
    );
    assert.equal(
      buildEventDedupeKey("heygen", {
        event_type: "avatar_video.success",
        event_data: { video_id: "vid_999" },
      }),
      "heygen:avatar_video.success:vid_999",
    );
  });
});
