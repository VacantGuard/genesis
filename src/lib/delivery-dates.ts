import { getDb } from "./db.ts";
import { localStamp } from "./menu-schedule.ts";

export const DELIVERY_TIMEZONE = "America/Chicago";

export type DeliveryChoice = {
  date: string;
  weekday: string;
  label: string;
  deadlineLabel: string;
};

const WEEKDAY = { Monday: 1, Thursday: 4 } as const;

function weekdayName(isoDate: string) {
  const [year, month, day] = isoDate.split("-").map(Number);
  return new Intl.DateTimeFormat("en-US", { timeZone: "UTC", weekday: "long" }).format(
    new Date(Date.UTC(year, month - 1, day, 12)),
  );
}

function choiceFor(date: string): DeliveryChoice {
  return {
    date,
    weekday: weekdayName(date),
    label: formatDeliveryDate(date),
    deadlineLabel: `${formatDeliveryDate(addCalendarDays(date, -1))} at noon`,
  };
}

function stillOpen(date: string, now: Date, skipped: ReadonlySet<string>) {
  return !skipped.has(date) && now.getTime() <= deadlineInstant(date).getTime();
}

export function deliveryChoices(
  now = new Date(),
  skipped: ReadonlySet<string> = new Set(),
  extra: ReadonlySet<string> = new Set(),
): DeliveryChoice[] {
  const today = localStamp(now, DELIVERY_TIMEZONE).date;
  const choices: DeliveryChoice[] = [];
  for (const weekday of ["Monday", "Thursday"] as const) {
    for (let offset = 0; offset < 21; offset += 1) {
      const date = addCalendarDays(today, offset);
      if (weekdayIndex(date) !== WEEKDAY[weekday]) continue;
      if (!stillOpen(date, now, skipped)) continue;
      choices.push(choiceFor(date));
      break;
    }
  }
  for (const date of extra) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) continue;
    if (isDeliveryWeekday(date)) continue;
    if (!stillOpen(date, now, skipped)) continue;
    if (choices.some((choice) => choice.date === date)) continue;
    choices.push(choiceFor(date));
  }
  return choices.sort((a, b) => a.date.localeCompare(b.date));
}

export function staffDeliveryDates(now = new Date(), extra: ReadonlySet<string> = new Set()) {
  const today = localStamp(now, DELIVERY_TIMEZONE).date;
  const dates: { date: string; weekday: string; label: string }[] = [];
  for (const weekday of ["Monday", "Thursday"] as const) {
    let found = 0;
    for (let offset = 0; offset < 42 && found < 3; offset += 1) {
      const date = addCalendarDays(today, offset);
      if (weekdayIndex(date) !== WEEKDAY[weekday]) continue;
      if (now.getTime() > deadlineInstant(date).getTime()) continue;
      dates.push({ date, weekday, label: formatDeliveryDate(date) });
      found += 1;
    }
  }
  for (const date of extra) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || isDeliveryWeekday(date)) continue;
    if (now.getTime() > deadlineInstant(date).getTime()) continue;
    if (dates.some((choice) => choice.date === date)) continue;
    dates.push({ date, weekday: weekdayName(date), label: formatDeliveryDate(date) });
  }
  return dates.sort((a, b) => a.date.localeCompare(b.date));
}

export function isDeliveryWeekday(isoDate: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) return false;
  const day = weekdayIndex(isoDate);
  return day === WEEKDAY.Monday || day === WEEKDAY.Thursday;
}

export function isWeeklyDeliveryDate(isoDate: string, extra: ReadonlySet<string> = new Set()) {
  return isDeliveryWeekday(isoDate) || extra.has(isoDate);
}

export function formatDeliveryDate(isoDate: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) return "";
  const [year, month, day] = isoDate.split("-").map(Number);
  return new Intl.DateTimeFormat("en-US", {
    timeZone: "UTC",
    weekday: "long",
    month: "long",
    day: "numeric",
  }).format(new Date(Date.UTC(year, month - 1, day, 12)));
}

/** Weekly dates stay YYYY-MM-DD. A holiday write-in is shown as the customer typed it. */
export function displayDeliveryDate(value: string) {
  return formatDeliveryDate(value) || value.trim();
}

export function normalizeHolidayDeliveryDate(date: string) {
  return date.trim().replace(/\s+/g, " ").slice(0, 40);
}

export function holidayDeliveryDateError(date: string) {
  if (!normalizeHolidayDeliveryDate(date)) return "Type a delivery date.";
  return null;
}

export function openDeliveryChoice(
  date: string,
  now = new Date(),
  skipped: ReadonlySet<string> = new Set(),
  extra: ReadonlySet<string> = new Set(),
) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  return deliveryChoices(now, skipped, extra).find((choice) => choice.date === date) ?? null;
}

export function deliveryDateError(
  date: string,
  now = new Date(),
  skipped: ReadonlySet<string> = new Set(),
  extra: ReadonlySet<string> = new Set(),
) {
  if (!date.trim()) return "Pick a delivery date.";
  if (skipped.has(date)) return "That delivery day is not available. Choose another day.";
  if (openDeliveryChoice(date, now, skipped, extra)) return null;
  return "That delivery date is closed. Orders close at noon Central the day before delivery.";
}

function ensureSkippedTable() {
  getDb().exec(
    `CREATE TABLE IF NOT EXISTS skipped_delivery_dates (
      business_id INTEGER NOT NULL,
      delivery_date TEXT NOT NULL,
      PRIMARY KEY (business_id, delivery_date)
    )`,
  );
}

export function skippedDeliveryDates(businessId: number) {
  ensureSkippedTable();
  const rows = getDb()
    .prepare("SELECT delivery_date AS date FROM skipped_delivery_dates WHERE business_id = ?")
    .all(businessId) as { date: string }[];
  return new Set(rows.map((row) => row.date));
}

let customDatesReady = false;

function ensureCustomTable() {
  if (customDatesReady) return;
  const db = getDb();
  // CREATE through exec cannot run inside placeOrder's transaction on the Turso replica.
  if (db.inTransaction) return;
  db.exec(
    `CREATE TABLE IF NOT EXISTS custom_delivery_dates (
      business_id INTEGER NOT NULL,
      delivery_date TEXT NOT NULL,
      PRIMARY KEY (business_id, delivery_date)
    )`,
  );
  customDatesReady = true;
}

export function customDeliveryDates(businessId: number) {
  ensureCustomTable();
  const rows = getDb()
    .prepare("SELECT delivery_date AS date FROM custom_delivery_dates WHERE business_id = ?")
    .all(businessId) as { date: string }[];
  return new Set(rows.map((row) => row.date));
}

/** Delivery days staff added in the terminal, beyond Monday and Thursday. */
export function extraDeliveryDates(businessId: number) {
  return customDeliveryDates(businessId);
}

export function addCustomDeliveryDate(businessId: number, date: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return "Enter a delivery date.";
  const [year, month, day] = date.split("-").map(Number);
  const check = new Date(Date.UTC(year, month - 1, day));
  if (check.getUTCFullYear() !== year || check.getUTCMonth() !== month - 1 || check.getUTCDate() !== day) {
    return "Enter a real date.";
  }
  if (isDeliveryWeekday(date) || customDeliveryDates(businessId).has(date)) {
    return "That day is already a delivery day.";
  }
  if (Date.now() > deadlineInstant(date).getTime()) return "That delivery day has already closed.";
  ensureCustomTable();
  getDb()
    .prepare("INSERT OR IGNORE INTO custom_delivery_dates (business_id, delivery_date) VALUES (?, ?)")
    .run(businessId, date);
  return null;
}

export function setDeliveryDateSkipped(businessId: number, date: string, skipped: boolean) {
  if (!isWeeklyDeliveryDate(date, extraDeliveryDates(businessId))) return false;
  ensureSkippedTable();
  const db = getDb();
  if (skipped) {
    db.prepare(
      "INSERT OR IGNORE INTO skipped_delivery_dates (business_id, delivery_date) VALUES (?, ?)",
    ).run(businessId, date);
  } else {
    db.prepare("DELETE FROM skipped_delivery_dates WHERE business_id = ? AND delivery_date = ?").run(
      businessId,
      date,
    );
  }
  return true;
}

function deadlineInstant(deliveryDate: string) {
  return chicagoWallTime(addCalendarDays(deliveryDate, -1), 12, 0);
}

function weekdayIndex(isoDate: string) {
  const [year, month, day] = isoDate.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day)).getUTCDay();
}

function addCalendarDays(isoDate: string, days: number) {
  const [year, month, day] = isoDate.split("-").map(Number);
  const shifted = new Date(Date.UTC(year, month - 1, day + days));
  const y = shifted.getUTCFullYear();
  const m = String(shifted.getUTCMonth() + 1).padStart(2, "0");
  const d = String(shifted.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function chicagoWallTime(isoDate: string, hour: number, minute: number) {
  const [year, month, day] = isoDate.split("-").map(Number);
  let utc = Date.UTC(year, month - 1, day, hour + 6, minute);
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const stamp = localStamp(new Date(utc), DELIVERY_TIMEZONE);
    const [gotYear, gotMonth, gotDay] = stamp.date.split("-").map(Number);
    const got = Date.UTC(gotYear, gotMonth - 1, gotDay, stamp.hour, stamp.minute);
    const want = Date.UTC(year, month - 1, day, hour, minute);
    if (got === want) return new Date(utc);
    utc += want - got;
  }
  return new Date(utc);
}
