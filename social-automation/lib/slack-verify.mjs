import crypto from "node:crypto";

const MAX_TIMESTAMP_DRIFT_SECONDS = 300;

function getHeaderCaseInsensitive(headers, targetName) {
  if (!headers || typeof headers !== "object") return undefined;
  const target = targetName.toLowerCase();
  for (const [key, value] of Object.entries(headers)) {
    if (key.toLowerCase() === target) {
      return Array.isArray(value) ? value[0] : value;
    }
  }
  return undefined;
}

export function computeSlackSignature(rawBody, timestamp, signingSecret) {
  const baseString = `v0:${timestamp}:${rawBody}`;
  const digest = crypto
    .createHmac("sha256", signingSecret)
    .update(baseString, "utf8")
    .digest("hex");
  return `v0=${digest}`;
}

export function verifySlackSignature({
  rawBody,
  headers,
  signingSecret,
  nowSeconds = Math.floor(Date.now() / 1000),
  maxAgeSeconds = MAX_TIMESTAMP_DRIFT_SECONDS,
}) {
  if (typeof signingSecret !== "string" || signingSecret.length === 0) {
    return { ok: false, reason: "missing_signing_secret" };
  }
  if (typeof rawBody !== "string") {
    return { ok: false, reason: "missing_raw_body" };
  }

  const timestampHeader = getHeaderCaseInsensitive(headers, "x-slack-request-timestamp");
  const signatureHeader = getHeaderCaseInsensitive(headers, "x-slack-signature");
  if (!timestampHeader || !signatureHeader) {
    return { ok: false, reason: "missing_signature_headers" };
  }

  if (!/^\d+$/.test(String(timestampHeader).trim())) {
    return { ok: false, reason: "invalid_timestamp" };
  }
  const timestamp = Number(timestampHeader);
  if (Math.abs(nowSeconds - timestamp) > maxAgeSeconds) {
    return { ok: false, reason: "timestamp_out_of_window" };
  }

  const expected = computeSlackSignature(rawBody, String(timestampHeader).trim(), signingSecret);
  const actualBuf = Buffer.from(String(signatureHeader).trim(), "utf8");
  const expectedBuf = Buffer.from(expected, "utf8");
  if (actualBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(actualBuf, expectedBuf)) {
    return { ok: false, reason: "signature_mismatch" };
  }

  return { ok: true, reason: "ok" };
}

export function authorizeSlackActor({
  teamId,
  channelId,
  userId,
  isBot = false,
  botId = null,
  subtype = null,
  allowedWorkspaceId,
  allowedChannelIds = [],
  allowedUserIds = [],
}) {
  if (isBot || botId || subtype === "bot_message") {
    return { authorized: false, reason: "bot_message_ignored" };
  }
  if (!allowedWorkspaceId || teamId !== allowedWorkspaceId) {
    return { authorized: false, reason: "unauthorized_workspace" };
  }
  const channels = new Set(allowedChannelIds.filter(Boolean));
  if (!channelId || !channels.has(channelId)) {
    return { authorized: false, reason: "unauthorized_channel" };
  }
  const users = new Set(allowedUserIds.filter(Boolean));
  if (!userId || !users.has(userId)) {
    return { authorized: false, reason: "unauthorized_user" };
  }
  return { authorized: true, reason: "ok" };
}

const ACTION_MAP = Object.freeze({
  content_approve: "approve",
  content_reject: "reject",
  content_revise: "revise_open",
});

export function parseSlackInteractionAction(payload) {
  if (!payload || typeof payload !== "object") {
    return { valid: false, reason: "invalid_payload" };
  }

  if (payload.type === "block_actions") {
    const action = Array.isArray(payload.actions) ? payload.actions[0] : null;
    const kind = ACTION_MAP[action?.action_id];
    if (!kind) {
      return { valid: false, reason: "unsupported_action_id" };
    }
    let parsedValue;
    try {
      parsedValue = JSON.parse(String(action.value ?? ""));
    } catch {
      return { valid: false, reason: "invalid_action_value" };
    }
    const contentId = String(parsedValue?.content_id ?? "").trim();
    const version = Number(parsedValue?.version);
    if (!contentId || !Number.isInteger(version) || version < 1) {
      return { valid: false, reason: "missing_content_reference" };
    }
    return {
      valid: true,
      kind,
      contentId,
      version,
      triggerId: payload.trigger_id ?? null,
      channelId: payload.channel?.id ?? payload.container?.channel_id ?? null,
      messageTs: payload.message?.ts ?? payload.container?.message_ts ?? null,
      userId: payload.user?.id ?? null,
      teamId: payload.team?.id ?? null,
      responseUrl: payload.response_url ?? null,
      feedback: null,
    };
  }

  if (payload.type === "view_submission" && payload.view?.callback_id === "content_revise_modal") {
    let meta;
    try {
      meta = JSON.parse(String(payload.view.private_metadata ?? ""));
    } catch {
      return { valid: false, reason: "invalid_private_metadata" };
    }
    const contentId = String(meta?.content_id ?? "").trim();
    const version = Number(meta?.version);
    const feedback = String(
      payload.view?.state?.values?.revision_feedback_block?.revision_feedback_input?.value ?? "",
    ).trim();
    if (!contentId || !Number.isInteger(version) || version < 1) {
      return { valid: false, reason: "missing_content_reference" };
    }
    if (!feedback) {
      return { valid: false, reason: "missing_revision_feedback" };
    }
    return {
      valid: true,
      kind: "revise_submit",
      contentId,
      version,
      triggerId: null,
      channelId: meta?.channel_id ?? null,
      messageTs: meta?.message_ts ?? null,
      userId: payload.user?.id ?? null,
      teamId: payload.team?.id ?? null,
      responseUrl: null,
      feedback,
    };
  }

  // Ambiguous text messages or unknown event types can never authorize an action.
  return { valid: false, reason: "unsupported_interaction_type" };
}
