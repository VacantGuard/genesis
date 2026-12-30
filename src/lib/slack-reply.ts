import { createHmac, timingSafeEqual } from "node:crypto";
import { getBusinessBySlackTeam, getHomepageBusiness } from "./businesses.ts";
import { sendTextMessage, textCredentials } from "./messaging.ts";
import { postSlackMessage, slackDestination, slackSigningSecret } from "./slack-post.ts";
import { claimSlackTextReply, inboundTextForSlackThread } from "./twilio-inbound.ts";

const MAX_AGE_SECONDS = 60 * 5;

export function slackSignatureMatches(rawBody: string, timestamp: string, signature: string, secret: string) {
  if (!rawBody || !timestamp || !signature || !secret) return false;
  const age = Math.abs(Date.now() / 1000 - Number(timestamp));
  if (!Number.isFinite(age) || age > MAX_AGE_SECONDS) return false;
  const expected = `v0=${createHmac("sha256", secret).update(`v0:${timestamp}:${rawBody}`).digest("hex")}`;
  const actual = Buffer.from(signature);
  const expectedBuffer = Buffer.from(expected);
  return actual.length === expectedBuffer.length && timingSafeEqual(actual, expectedBuffer);
}

export function slackSigningSecretForTeam(teamId: string) {
  const business = teamId ? getBusinessBySlackTeam(teamId) : null;
  const id = business?.id ?? getHomepageBusiness().id;
  return { businessId: id, secret: slackSigningSecret(id) };
}

function slackPlainText(text: string) {
  return text
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .trim();
}

type SlackEvent = {
  type?: string;
  subtype?: string;
  bot_id?: string;
  user?: string;
  text?: string;
  ts?: string;
  thread_ts?: string;
  channel?: string;
};

export async function receiveSlackTextReply(input: { teamId: string; event: SlackEvent }) {
  const event = input.event;
  if (event.type !== "message") return;
  if (event.bot_id || event.subtype || !event.user) return;
  if (!event.thread_ts || !event.ts || event.thread_ts === event.ts) return;
  if (!event.channel) return;

  const business = input.teamId ? getBusinessBySlackTeam(input.teamId) : null;
  if (!business) return;
  const inbound = inboundTextForSlackThread(business.id, event.channel, event.thread_ts);
  if (!inbound) return;
  if (!claimSlackTextReply(event.ts, inbound.id)) return;

  const destination = slackDestination(business.id, "texts");
  const reply = slackPlainText(event.text || "");
  let confirmation = "";
  if (!reply) {
    confirmation = "The text did not send. Write the reply as text.";
  } else if (reply.length > 1600) {
    confirmation = "The text did not send. Keep the reply under 1600 characters.";
  } else {
    const credentials = textCredentials(business.id);
    if (!credentials) {
      confirmation = "The text did not send. Connect a text platform on Texts first.";
    } else {
      const sent = await sendTextMessage(credentials, inbound.fromPhone, reply);
      confirmation = sent.ok
        ? `Text sent to ${inbound.fromPhone}.`
        : `The text did not send. ${sent.detail}`;
    }
  }

  if (!destination) return;
  await postSlackMessage(destination.token, inbound.slackChannel || destination.channel, confirmation, inbound.slackTs);
}
