import { getHomepageBusiness } from "./businesses.ts";
import { getDb } from "./db.ts";
import { ensureHolidayMenu } from "./holiday-menu.ts";

export const HOLIDAY_OFF_MESSAGE = "The holiday menu is off.";

let holidayLiveReady = false;

function ensureHolidayLiveTable() {
  if (holidayLiveReady) return;
  const db = getDb();
  // CREATE through exec cannot run inside placeOrder's transaction on the Turso replica.
  if (db.inTransaction) return;
  db.exec(
    `CREATE TABLE IF NOT EXISTS holiday_menu_live (
      business_id INTEGER PRIMARY KEY,
      live INTEGER NOT NULL DEFAULT 1
    )`,
  );
  holidayLiveReady = true;
}

/** Missing row means the holiday menu stays on, which is the current public site. */
export function holidayMenuIsLive(businessId: number) {
  ensureHolidayMenu();
  ensureHolidayLiveTable();
  const row = getDb()
    .prepare("SELECT live FROM holiday_menu_live WHERE business_id = ?")
    .get(businessId) as { live: number } | undefined;
  return !row || row.live === 1;
}

export function homepageHolidayMenuLive() {
  return holidayMenuIsLive(getHomepageBusiness().id);
}

export function holidayItemBusinessId(itemId: number) {
  ensureHolidayMenu();
  const row = getDb()
    .prepare("SELECT business_id AS businessId FROM holiday_items WHERE id = ?")
    .get(itemId) as { businessId: number } | undefined;
  return row?.businessId ?? null;
}

export function setHolidayMenuLive(businessId: number, live: boolean) {
  ensureHolidayMenu();
  ensureHolidayLiveTable();
  getDb()
    .prepare(
      `INSERT INTO holiday_menu_live (business_id, live) VALUES (?, ?)
       ON CONFLICT(business_id) DO UPDATE SET live = excluded.live`,
    )
    .run(businessId, live ? 1 : 0);
}
