import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  authorizeSlackActor,
  computeSlackSignature,
  parseSlackInteractionAction,
  verifySlackSignature,
} from "../lib/slack-verify.mjs";

const TEST_SECRET = "unit-test-signing-secret-do-not-use-in-prod";
const NOW = 1796220000;

describe("slack-verify", () => {
  it("accepts a valid HMAC-SHA256 Slack signature with case-insensitive headers", () => {
    const rawBody = 'payload=%7B%22type%22%3A%22block_actions%22%7D';
    const sig = computeSlackSignature(rawBody, String(NOW), TEST_SECRET);

    const res = verifySlackSignature({
      rawBody,
      headers: {
        "X-Slack-Request-Timestamp": String(NOW),
        "X-Slack-Signature": sig,
      },
      signingSecret: TEST_SECRET,
      nowSeconds: NOW + 30,
    });
    assert.deepEqual(res, { ok: true, reason: "ok" });
  });

  it("rejects tampered body, wrong secret, stale timestamps (>5m), and future timestamps (>5m)", () => {
    const rawBody = '{"event_id":"Ev1"}';
    const sig = computeSlackSignature(rawBody, String(NOW), TEST_SECRET);

    assert.equal(
      verifySlackSignature({
        rawBody: '{"event_id":"Ev2"}',
        headers: { "x-slack-request-timestamp": String(NOW), "x-slack-signature": sig },
        signingSecret: TEST_SECRET,
        nowSeconds: NOW,
      }).reason,
      "signature_mismatch",
    );

    assert.equal(
      verifySlackSignature({
        rawBody,
        headers: { "x-slack-request-timestamp": String(NOW - 301), "x-slack-signature": sig },
        signingSecret: TEST_SECRET,
        nowSeconds: NOW,
      }).reason,
      "timestamp_out_of_window",
    );

    assert.equal(
      verifySlackSignature({
        rawBody,
        headers: { "x-slack-request-timestamp": String(NOW + 301), "x-slack-signature": sig },
        signingSecret: TEST_SECRET,
        nowSeconds: NOW,
      }).reason,
      "timestamp_out_of_window",
    );

    assert.equal(
      verifySlackSignature({
        rawBody,
        headers: {},
        signingSecret: TEST_SECRET,
        nowSeconds: NOW,
      }).reason,
      "missing_signature_headers",
    );
  });

  it("enforces workspace, channel, and user allowlists and rejects bots", () => {
    const base = {
      teamId: "T_ALLOW",
      channelId: "C_ALLOW",
      userId: "U_ALLOW",
      allowedWorkspaceId: "T_ALLOW",
      allowedChannelIds: ["C_ALLOW", "C_TEST"],
      allowedUserIds: ["U_ALLOW"],
    };

    assert.equal(authorizeSlackActor(base).authorized, true);
    assert.equal(authorizeSlackActor({ ...base, isBot: true }).reason, "bot_message_ignored");
    assert.equal(authorizeSlackActor({ ...base, botId: "B1" }).reason, "bot_message_ignored");
    assert.equal(authorizeSlackActor({ ...base, teamId: "T_OTHER" }).reason, "unauthorized_workspace");
    assert.equal(authorizeSlackActor({ ...base, channelId: "C_OTHER" }).reason, "unauthorized_channel");
    assert.equal(authorizeSlackActor({ ...base, userId: "U_OTHER" }).reason, "unauthorized_user");
  });

  it("parses strict Block Kit actions and Revise modal submissions, and rejects ambiguous text", () => {
    const approve = parseSlackInteractionAction({
      type: "block_actions",
      team: { id: "T1" },
      user: { id: "U1" },
      channel: { id: "C1" },
      message: { ts: "1700.1" },
      trigger_id: "trig_1",
      actions: [
        {
          action_id: "content_approve",
          value: JSON.stringify({ content_id: "c-1", version: 2 }),
        },
      ],
    });
    assert.equal(approve.valid, true);
    assert.equal(approve.kind, "approve");
    assert.equal(approve.contentId, "c-1");
    assert.equal(approve.version, 2);

    const modal = parseSlackInteractionAction({
      type: "view_submission",
      team: { id: "T1" },
      user: { id: "U1" },
      view: {
        callback_id: "content_revise_modal",
        private_metadata: JSON.stringify({
          content_id: "c-1",
          version: 2,
          channel_id: "C1",
          message_ts: "1700.1",
        }),
        state: {
          values: {
            revision_feedback_block: {
              revision_feedback_input: { value: "Make the hook punchier" },
            },
          },
        },
      },
    });
    assert.equal(modal.valid, true);
    assert.equal(modal.kind, "revise_submit");
    assert.equal(modal.feedback, "Make the hook punchier");

    // Plain text message cannot authorize approval
    const plainText = parseSlackInteractionAction({
      type: "event_callback",
      event: { type: "message", text: "looks good, approve it!" },
    });
    assert.equal(plainText.valid, false);
  });
});
