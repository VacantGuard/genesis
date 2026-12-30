import { after, NextResponse } from "next/server";
import { receiveSlackTextReply, slackSignatureMatches, slackSigningSecretForTeam } from "@/lib/slack-reply";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const rawBody = await request.text();
  const timestamp = request.headers.get("x-slack-request-timestamp") || "";
  const signature = request.headers.get("x-slack-signature") || "";
  let payload: {
    type?: string;
    challenge?: string;
    team_id?: string;
    event?: {
      type?: string;
      subtype?: string;
      bot_id?: string;
      user?: string;
      text?: string;
      ts?: string;
      thread_ts?: string;
      channel?: string;
    };
  };
  try {
    payload = JSON.parse(rawBody) as typeof payload;
  } catch {
    return NextResponse.json({ error: "That Slack event could not be read." }, { status: 400 });
  }

  const teamId = payload.team_id || "";
  const { secret } = slackSigningSecretForTeam(teamId);
  if (!secret) {
    return NextResponse.json({ error: "Save the Slack signing secret on the Slack page first." }, { status: 401 });
  }
  if (!slackSignatureMatches(rawBody, timestamp, signature, secret)) {
    return NextResponse.json({ error: "That Slack signature does not match." }, { status: 401 });
  }

  if (payload.type === "url_verification") {
    return NextResponse.json({ challenge: payload.challenge || "" });
  }
  if (payload.type === "event_callback" && payload.event) {
    const event = payload.event;
    after(() => receiveSlackTextReply({ teamId, event }));
  }
  return NextResponse.json({ ok: true });
}
