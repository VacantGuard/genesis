export const WEEKLY_SLOT_TEMPLATE = Object.freeze([
  { slot: 1, dayOffset: 0, hour: 10, minute: 0, format: "video" },
  { slot: 2, dayOffset: 1, hour: 12, minute: 0, format: "graphic" },
  { slot: 3, dayOffset: 2, hour: 10, minute: 0, format: "graphic" },
  { slot: 4, dayOffset: 3, hour: 12, minute: 0, format: "video" },
  { slot: 5, dayOffset: 4, hour: 10, minute: 0, format: "graphic" },
]);

const TERMINAL_REFILLABLE = new Set(["superseded", "rejected", "failed"]);

function pad2(n) {
  return String(n).padStart(2, "0");
}

function tzParts(date, timeZone) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  }).formatToParts(date);
  const map = {};
  for (const part of parts) {
    if (part.type !== "literal") map[part.type] = Number(part.value);
  }
  return map;
}

export function localDateTimeToUtcIso(localIso, timeZone = "America/Chicago") {
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?$/.exec(
    String(localIso).trim(),
  );
  if (!match) {
    throw new Error(`Invalid local ISO datetime: ${localIso}`);
  }
  const [, y, m, d, hh, mm, ss = "00"] = match.map(Number);
  const targetUtcGuess = Date.UTC(y, m - 1, d, hh, mm, ss);

  // Two-pass fixed-point iteration resolves DST transitions cleanly without external deps.
  let instant = targetUtcGuess;
  for (let i = 0; i < 2; i += 1) {
    const observed = tzParts(new Date(instant), timeZone);
    const observedAsUtc = Date.UTC(
      observed.year,
      observed.month - 1,
      observed.day,
      observed.hour,
      observed.minute,
      observed.second,
    );
    instant += targetUtcGuess - observedAsUtc;
  }
  return new Date(instant).toISOString();
}

export function getIsoWeekKey(ymd) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(ymd).trim());
  if (!match) throw new Error(`Invalid YYYY-MM-DD date: ${ymd}`);
  const [, y, m, d] = match.map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  const dayNum = dt.getUTCDay() || 7;
  dt.setUTCDate(dt.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(dt.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil(((dt - yearStart) / 86400000 + 1) / 7);
  return `${dt.getUTCFullYear()}-W${pad2(weekNo)}`;
}

export function buildWeeklySlots(mondayYmd, timeZone = "America/Chicago") {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(mondayYmd).trim());
  if (!match) throw new Error(`Invalid Monday YYYY-MM-DD date: ${mondayYmd}`);
  const [, y, m, d] = match.map(Number);
  const weekKey = getIsoWeekKey(mondayYmd);

  return WEEKLY_SLOT_TEMPLATE.map((tpl) => {
    const dt = new Date(Date.UTC(y, m - 1, d + tpl.dayOffset));
    const localDate = `${dt.getUTCFullYear()}-${pad2(dt.getUTCMonth() + 1)}-${pad2(dt.getUTCDate())}`;
    const scheduledLocal = `${localDate}T${pad2(tpl.hour)}:${pad2(tpl.minute)}:00`;
    return {
      slot: tpl.slot,
      format: tpl.format,
      weekKey,
      timezone: timeZone,
      scheduledLocal,
      scheduledAtUtc: localDateTimeToUtcIso(scheduledLocal, timeZone),
    };
  });
}

export function findOpenSlots(weeklySlots, existingRows = []) {
  const activeBySlot = new Map();
  const maxVersionBySlot = new Map();

  for (const row of existingRows) {
    const slot = Number(row.slot);
    const version = Number(row.version ?? 1);
    maxVersionBySlot.set(slot, Math.max(maxVersionBySlot.get(slot) ?? 0, version));
    if (!TERMINAL_REFILLABLE.has(row.status)) {
      activeBySlot.set(slot, row);
    }
  }

  const openSlots = [];
  const activeSlots = [];
  for (const slotSpec of weeklySlots) {
    const existing = activeBySlot.get(slotSpec.slot);
    if (existing) {
      activeSlots.push({ ...slotSpec, existing });
    } else {
      openSlots.push({
        ...slotSpec,
        nextVersion: (maxVersionBySlot.get(slotSpec.slot) ?? 0) + 1,
      });
    }
  }
  return { openSlots, activeSlots };
}

export function checkWeeklyQuota({ activeCount, requestedCount, weeklyQuota = 5 }) {
  const remaining = Math.max(0, weeklyQuota - activeCount);
  const withinQuota = requestedCount <= remaining;
  return {
    withinQuota,
    remaining,
    requestedCount,
    weeklyQuota,
    needsConfirmation: !withinQuota,
  };
}

export function buildEventDedupeKey(source, payload) {
  if (source === "slack_event") {
    const id = String(payload?.event_id ?? "").trim();
    if (!id) throw new Error("slack_event dedupe key requires event_id");
    return `slack_event:${id}`;
  }
  if (source === "slack_action") {
    const teamId = String(payload?.team?.id ?? payload?.team_id ?? "").trim();
    const channelId = String(payload?.channel?.id ?? payload?.container?.channel_id ?? "").trim();
    const messageTs = String(payload?.message?.ts ?? payload?.container?.message_ts ?? "").trim();
    const action = Array.isArray(payload?.actions) ? payload.actions[0] : payload?.action;
    const actionId = String(action?.action_id ?? "").trim();
    const actionTs = String(action?.action_ts ?? "").trim();
    const userId = String(payload?.user?.id ?? "").trim();
    if (!teamId || !channelId || !messageTs || !actionId || !actionTs || !userId) {
      throw new Error("slack_action dedupe key requires team, channel, message_ts, action_id, action_ts, user");
    }
    return `slack_action:${teamId}:${channelId}:${messageTs}:${actionId}:${actionTs}:${userId}`;
  }
  if (source === "slack_view") {
    const teamId = String(payload?.team?.id ?? payload?.team_id ?? "").trim();
    const viewId = String(payload?.view?.id ?? "").trim();
    const hash = String(payload?.view?.hash ?? "nohash").trim();
    const userId = String(payload?.user?.id ?? "").trim();
    if (!teamId || !viewId || !userId) {
      throw new Error("slack_view dedupe key requires team, view.id, user");
    }
    return `slack_view:${teamId}:${viewId}:${hash}:${userId}`;
  }
  if (source === "heygen") {
    const eventType = String(payload?.event_type ?? "").trim();
    const videoId = String(payload?.event_data?.video_id ?? payload?.video_id ?? "").trim();
    if (!eventType || !videoId) {
      throw new Error("heygen dedupe key requires event_type and video_id");
    }
    return `heygen:${eventType}:${videoId}`;
  }
  throw new Error(`Unsupported dedupe source: ${source}`);
}
