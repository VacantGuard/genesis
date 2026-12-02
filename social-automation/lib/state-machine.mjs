import { computeApprovalHash } from "./approval-hash.mjs";

export const CONTENT_TRANSITIONS = Object.freeze({
  draft: new Set(["generating", "failed", "rejected", "superseded"]),
  generating: new Set(["pending_approval", "failed", "superseded"]),
  pending_approval: new Set(["approved", "rejected", "superseded", "failed"]),
  approved: new Set(["superseded"]),
  rejected: new Set([]),
  failed: new Set([]),
  superseded: new Set([]),
});

export const PUBLICATION_TRANSITIONS = Object.freeze({
  queued: new Set(["submitting", "cancelled"]),
  submitting: new Set(["scheduled", "failed", "needs_review", "queued"]),
  scheduled: new Set(["published", "failed", "cancelled", "needs_review"]),
  needs_review: new Set(["scheduled", "published", "failed", "cancelled"]),
  failed: new Set(["queued", "cancelled"]),
  published: new Set([]),
  cancelled: new Set([]),
});

export function canTransitionContent(fromStatus, toStatus) {
  return CONTENT_TRANSITIONS[fromStatus]?.has(toStatus) ?? false;
}

export function canTransitionPublication(fromStatus, toStatus) {
  return PUBLICATION_TRANSITIONS[fromStatus]?.has(toStatus) ?? false;
}

export function evaluateApprovalEligibility({
  content,
  latestVersion,
  nowIso,
  accounts,
}) {
  if (!content) {
    return { eligible: false, reason: "content_not_found" };
  }
  if (Number(content.version) !== Number(latestVersion)) {
    return { eligible: false, reason: "stale_version" };
  }
  if (content.status !== "pending_approval") {
    return { eligible: false, reason: `invalid_status:${content.status}` };
  }
  if (!content.media_url || !content.media_hash) {
    return { eligible: false, reason: "incomplete_media" };
  }

  let parsedPayload;
  try {
    parsedPayload =
      typeof content.payload_json === "string"
        ? JSON.parse(content.payload_json)
        : content.payload_json;
  } catch {
    return { eligible: false, reason: "invalid_payload_json" };
  }

  const facebookCaption = String(parsedPayload?.facebook_caption ?? "").trim();
  const instagramCaption = String(parsedPayload?.instagram_caption ?? "").trim();
  if (!facebookCaption || !instagramCaption) {
    return { eligible: false, reason: "missing_captions" };
  }

  const scheduledMs = Date.parse(content.scheduled_at);
  const nowMs = Date.parse(nowIso);
  if (Number.isNaN(scheduledMs) || Number.isNaN(nowMs) || scheduledMs <= nowMs) {
    return { eligible: false, reason: "expired_schedule" };
  }

  const platforms = new Set((accounts ?? []).map((a) => a.platform));
  if (!platforms.has("facebook") || !platforms.has("instagram")) {
    return { eligible: false, reason: "missing_destination_accounts" };
  }

  const approvedHash = computeApprovalHash({
    facebookCaption,
    instagramCaption,
    mediaHash: content.media_hash,
    accounts,
    scheduledAtUtc: content.scheduled_at,
  });

  return { eligible: true, reason: "ok", approvedHash };
}

export function isPublicationClaimable(publication, nowIso) {
  if (!publication) return false;
  if (publication.status === "queued") return true;
  if (publication.status === "submitting" && publication.lease_until) {
    const leaseMs = Date.parse(publication.lease_until);
    const nowMs = Date.parse(nowIso);
    if (!Number.isNaN(leaseMs) && !Number.isNaN(nowMs) && leaseMs <= nowMs) {
      // Expired lease must reconcile before retrying if remote creation may have succeeded.
      return !publication.remote_id;
    }
  }
  return false;
}

export function classifyExpiredSubmittingLease(publication) {
  if (publication?.remote_id) {
    return "reconcile_by_remote_id";
  }
  return "reconcile_or_needs_review";
}

export function mapMetricoolProviderStatus(providerStatus) {
  const normalized = String(providerStatus ?? "").trim().toUpperCase();
  if (normalized === "PENDING" || normalized === "PUBLISHING") return "scheduled";
  if (normalized === "PUBLISHED") return "published";
  if (normalized === "ERROR") return "failed";
  return "needs_review";
}

export function classifyPublishHttpOutcome({ statusCode, timedOut = false }) {
  if (timedOut || statusCode === null || statusCode === undefined || statusCode === 0) {
    return { action: "reconcile_before_retry", retryable: false, markStatus: "needs_review" };
  }
  if (statusCode >= 200 && statusCode < 300) {
    return { action: "scheduled", retryable: false, markStatus: "scheduled" };
  }
  if (statusCode === 429 || statusCode >= 500) {
    return { action: "retry_with_backoff", retryable: true, markStatus: "queued" };
  }
  return { action: "manual_intervention", retryable: false, markStatus: "failed" };
}

function nullableMetric(value) {
  if (value === null || value === undefined || value === "") return null;
  const num = Number(value);
  return Number.isFinite(num) ? num : null;
}

export function normalizeAnalyticsMetrics(raw = {}) {
  return {
    reach: nullableMetric(raw.reach ?? raw.impressionsunique),
    views: nullableMetric(raw.views ?? raw.impressions ?? raw.videoviews),
    reactions: nullableMetric(raw.reactions ?? raw.likes),
    comments: nullableMetric(raw.comments),
    shares: nullableMetric(raw.shares),
    clicks: nullableMetric(raw.clicks),
    saves: nullableMetric(raw.saves ?? raw.saved),
  };
}
