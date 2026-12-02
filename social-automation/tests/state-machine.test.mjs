import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { sanitizeErrorMessage } from "../lib/error-sanitize.mjs";
import {
  canTransitionContent,
  canTransitionPublication,
  classifyExpiredSubmittingLease,
  classifyPublishHttpOutcome,
  evaluateApprovalEligibility,
  isPublicationClaimable,
  mapMetricoolProviderStatus,
  normalizeAnalyticsMetrics,
} from "../lib/state-machine.mjs";

const ACCOUNTS = [
  { platform: "facebook", accountId: "fb-1" },
  { platform: "instagram", accountId: "ig-1" },
];

function makePendingContent(overrides = {}) {
  return {
    id: "c1",
    version: 2,
    status: "pending_approval",
    media_url: "https://blob.example.test/c1.jpg",
    media_hash: "a".repeat(64),
    payload_json: JSON.stringify({
      facebook_caption: "Facebook copy",
      instagram_caption: "Instagram copy",
    }),
    scheduled_at: "2026-12-08T18:00:00Z",
    ...overrides,
  };
}

describe("state-machine", () => {
  it("enforces legal content and publication state transitions", () => {
    assert.equal(canTransitionContent("pending_approval", "approved"), true);
    assert.equal(canTransitionContent("rejected", "approved"), false);
    assert.equal(canTransitionContent("superseded", "approved"), false);
    assert.equal(canTransitionContent("draft", "approved"), false);

    assert.equal(canTransitionPublication("queued", "submitting"), true);
    assert.equal(canTransitionPublication("submitting", "scheduled"), true);
    assert.equal(canTransitionPublication("submitting", "needs_review"), true);
    assert.equal(canTransitionPublication("scheduled", "published"), true);
    assert.equal(canTransitionPublication("published", "cancelled"), false);
    assert.equal(canTransitionPublication("cancelled", "queued"), false);
  });

  it("validates approval eligibility and blocks stale version, incomplete media, and expired schedules", () => {
    const ok = evaluateApprovalEligibility({
      content: makePendingContent(),
      latestVersion: 2,
      nowIso: "2026-12-02T17:00:00Z",
      accounts: ACCOUNTS,
    });
    assert.equal(ok.eligible, true);
    assert.equal(ok.approvedHash.length, 64);

    assert.equal(
      evaluateApprovalEligibility({
        content: makePendingContent({ version: 1 }),
        latestVersion: 2,
        nowIso: "2026-12-02T17:00:00Z",
        accounts: ACCOUNTS,
      }).reason,
      "stale_version",
    );

    assert.equal(
      evaluateApprovalEligibility({
        content: makePendingContent({ media_hash: null }),
        latestVersion: 2,
        nowIso: "2026-12-02T17:00:00Z",
        accounts: ACCOUNTS,
      }).reason,
      "incomplete_media",
    );

    assert.equal(
      evaluateApprovalEligibility({
        content: makePendingContent({ scheduled_at: "2026-12-02T16:59:00Z" }),
        latestVersion: 2,
        nowIso: "2026-12-02T17:00:00Z",
        accounts: ACCOUNTS,
      }).reason,
      "expired_schedule",
    );
  });

  it("handles publication leases, Metricool status mapping, and HTTP failure classification", () => {
    assert.equal(isPublicationClaimable({ status: "queued" }, "2026-12-02T17:00:00Z"), true);
    assert.equal(
      isPublicationClaimable(
        { status: "submitting", lease_until: "2026-12-02T17:10:00Z", remote_id: null },
        "2026-12-02T17:00:00Z",
      ),
      false,
    );
    assert.equal(
      classifyExpiredSubmittingLease({ remote_id: "mc_123" }),
      "reconcile_by_remote_id",
    );
    assert.equal(
      classifyExpiredSubmittingLease({ remote_id: null }),
      "reconcile_or_needs_review",
    );

    assert.equal(mapMetricoolProviderStatus("PENDING"), "scheduled");
    assert.equal(mapMetricoolProviderStatus("PUBLISHING"), "scheduled");
    assert.equal(mapMetricoolProviderStatus("PUBLISHED"), "published");
    assert.equal(mapMetricoolProviderStatus("ERROR"), "failed");
    assert.equal(mapMetricoolProviderStatus("UNKNOWN"), "needs_review");

    assert.equal(classifyPublishHttpOutcome({ statusCode: 201 }).markStatus, "scheduled");
    assert.equal(classifyPublishHttpOutcome({ statusCode: 429 }).retryable, true);
    assert.equal(classifyPublishHttpOutcome({ statusCode: 503 }).retryable, true);
    assert.equal(classifyPublishHttpOutcome({ statusCode: 400 }).markStatus, "failed");
    assert.equal(classifyPublishHttpOutcome({ timedOut: true }).markStatus, "needs_review");
  });

  it("preserves nulls in analytics normalization (never coerces missing metrics to 0)", () => {
    const normalized = normalizeAnalyticsMetrics({
      reach: 1200,
      reactions: 0,
      comments: "14",
      shares: null,
      clicks: "",
    });
    assert.deepEqual(normalized, {
      reach: 1200,
      views: null,
      reactions: 0,
      comments: 14,
      shares: null,
      clicks: null,
      saves: null,
    });
  });

  it("redacts bearer tokens, API keys, and header secrets from error alerts", () => {
    const raw =
      "Request failed: Authorization: Bearer eyJhbGciOiJIUzI1NiJ9.secret.sig " +
      "x-api-key=heygen_live_999999 xoxb-123456-789012-abcdef sk-proj-abcdefghijklmno " +
      "vercel_blob_rw_abc123_xyz";
    const clean = sanitizeErrorMessage(raw);
    assert.ok(!clean.includes("eyJhbGci"));
    assert.ok(!clean.includes("heygen_live_999999"));
    assert.ok(!clean.includes("xoxb-123456"));
    assert.ok(!clean.includes("sk-proj-"));
    assert.ok(!clean.includes("vercel_blob_rw_"));
    assert.ok(clean.includes("[REDACTED"));
  });
});
