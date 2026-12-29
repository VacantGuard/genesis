import { randomBytes } from "node:crypto";
import { rememberedOrigin } from "./businesses.ts";
import { maxRedeemPoints, REDEEM_CENTS, REDEEM_STEP, redeemDiscountCents } from "./checkout-price.ts";
import { getDb, OrderError } from "./db.ts";

export const POINTS_PER_MEAL = 1;
export const REFERRAL_POINTS = 30;
export { maxRedeemPoints, REDEEM_STEP };

export type RewardsAccount = {
  accountId: number;
  customerId: number;
  points: number;
  referralCode: string;
  referralLink: string;
};

let rewardsReady = false;

function columnNames(table: string) {
  return new Set(
    (getDb().prepare(`PRAGMA table_info(${table})`).all() as { name: string }[]).map((column) => column.name),
  );
}

/** One SQL statement at a time. CREATE through exec fails inside a Turso replica transaction. */
export function ensureRewards() {
  if (rewardsReady) return;
  const db = getDb();
  if (db.inTransaction) return;
  db.exec(
    `CREATE TABLE IF NOT EXISTS customer_accounts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      business_id INTEGER NOT NULL,
      customer_id INTEGER NOT NULL,
      email TEXT NOT NULL,
      password_hash TEXT NOT NULL,
      created_at TEXT NOT NULL,
      UNIQUE (business_id, email)
    )`,
  );
  const accountColumns = columnNames("customer_accounts");
  if (!accountColumns.has("points")) {
    db.exec("ALTER TABLE customer_accounts ADD COLUMN points INTEGER NOT NULL DEFAULT 0");
  }
  if (!accountColumns.has("referral_code")) {
    db.exec("ALTER TABLE customer_accounts ADD COLUMN referral_code TEXT NOT NULL DEFAULT ''");
  }
  if (!accountColumns.has("referred_by_account_id")) {
    db.exec("ALTER TABLE customer_accounts ADD COLUMN referred_by_account_id INTEGER");
  }
  db.exec(
    `CREATE TABLE IF NOT EXISTS reward_ledger (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      account_id INTEGER NOT NULL,
      order_id INTEGER,
      kind TEXT NOT NULL,
      points INTEGER NOT NULL,
      created_at TEXT NOT NULL
    )`,
  );
  db.exec(
    "CREATE UNIQUE INDEX IF NOT EXISTS reward_ledger_order_kind ON reward_ledger (account_id, order_id, kind)",
  );
  db.exec(
    "CREATE UNIQUE INDEX IF NOT EXISTS customer_accounts_referral_code ON customer_accounts (referral_code) WHERE referral_code != ''",
  );
  rewardsReady = true;
}

function newReferralCode() {
  return randomBytes(5).toString("hex").slice(0, 8);
}

export function ensureReferralCode(accountId: number) {
  ensureRewards();
  const db = getDb();
  const row = db
    .prepare("SELECT referral_code AS referralCode FROM customer_accounts WHERE id = ?")
    .get(accountId) as { referralCode: string } | undefined;
  if (!row) return "";
  if (row.referralCode) return row.referralCode;
  for (let attempt = 0; attempt < 8; attempt += 1) {
    const code = newReferralCode();
    try {
      db.prepare("UPDATE customer_accounts SET referral_code = ? WHERE id = ? AND referral_code = ''").run(
        code,
        accountId,
      );
      const saved = db
        .prepare("SELECT referral_code AS referralCode FROM customer_accounts WHERE id = ?")
        .get(accountId) as { referralCode: string };
      if (saved.referralCode) return saved.referralCode;
    } catch {
      // Unique code collision; try another.
    }
  }
  return "";
}

export function referralLinkFor(businessId: number, code: string) {
  const origin = rememberedOrigin(businessId).replace(/\/$/, "") || "https://www.tigeats.com";
  return `${origin}/signup?ref=${encodeURIComponent(code)}`;
}

export function rewardsForAccount(accountId: number, businessId: number): RewardsAccount | null {
  if (accountId <= 0) return null;
  ensureRewards();
  const code = ensureReferralCode(accountId);
  const row = getDb()
    .prepare(
      `SELECT id AS accountId, customer_id AS customerId, points
       FROM customer_accounts WHERE id = ? AND business_id = ?`,
    )
    .get(accountId, businessId) as { accountId: number; customerId: number; points: number } | undefined;
  if (!row) return null;
  return {
    accountId: row.accountId,
    customerId: row.customerId,
    points: Math.max(0, row.points),
    referralCode: code,
    referralLink: referralLinkFor(businessId, code),
  };
}

export function rewardsForCustomer(businessId: number, customerId: number) {
  if (customerId <= 0) return null;
  ensureRewards();
  const row = getDb()
    .prepare(
      `SELECT id FROM customer_accounts WHERE business_id = ? AND customer_id = ? ORDER BY id LIMIT 1`,
    )
    .get(businessId, customerId) as { id: number } | undefined;
  if (!row) return null;
  return rewardsForAccount(row.id, businessId);
}

export function accountIdForReferralCode(businessId: number, code: string) {
  const trimmed = code.trim().toLowerCase();
  if (!/^[a-f0-9]{8}$/.test(trimmed)) return null;
  ensureRewards();
  const row = getDb()
    .prepare("SELECT id FROM customer_accounts WHERE business_id = ? AND referral_code = ?")
    .get(businessId, trimmed) as { id: number } | undefined;
  return row?.id ?? null;
}

export function attachReferral(accountId: number, businessId: number, code: string) {
  const referrerId = accountIdForReferralCode(businessId, code);
  if (!referrerId || referrerId === accountId) return;
  ensureRewards();
  getDb()
    .prepare(
      `UPDATE customer_accounts
       SET referred_by_account_id = ?
       WHERE id = ? AND business_id = ? AND referred_by_account_id IS NULL`,
    )
    .run(referrerId, accountId, businessId);
}

export function mealCount(lines: { quantity: number }[], holidayLines: { quantity: number }[] = []) {
  return [...lines, ...holidayLines].reduce((sum, line) => sum + line.quantity, 0);
}

export function discountCentsFor(redeemPoints: number) {
  if (!Number.isInteger(redeemPoints) || redeemPoints < 0 || redeemPoints % REDEEM_STEP !== 0) {
    throw new OrderError("Redeem points in steps of 100.");
  }
  return redeemDiscountCents(redeemPoints) || (redeemPoints / REDEEM_STEP) * REDEEM_CENTS;
}

export function applyRedeem(totalCents: number, balance: number, redeemPoints: number) {
  const points = Number(redeemPoints) || 0;
  if (points === 0) return { redeemPoints: 0, discountCents: 0, totalCents };
  if (points > balance) throw new OrderError("That point balance is too low for this discount.");
  if (points > maxRedeemPoints(balance, totalCents)) {
    throw new OrderError("That discount is more than this order can take.");
  }
  const discountCents = discountCentsFor(points);
  return { redeemPoints: points, discountCents, totalCents: totalCents - discountCents };
}

function alreadyLogged(accountId: number, orderId: number, kind: string) {
  return Boolean(
    getDb()
      .prepare("SELECT id FROM reward_ledger WHERE account_id = ? AND order_id = ? AND kind = ?")
      .get(accountId, orderId, kind),
  );
}

function addPoints(accountId: number, orderId: number, kind: string, points: number) {
  if (points === 0 || alreadyLogged(accountId, orderId, kind)) return;
  const db = getDb();
  const row = db.prepare("SELECT points FROM customer_accounts WHERE id = ?").get(accountId) as
    | { points: number }
    | undefined;
  if (!row) return;
  const next = row.points + points;
  if (next < 0) throw new OrderError("That point balance cannot go below zero.");
  db.prepare("UPDATE customer_accounts SET points = ? WHERE id = ?").run(next, accountId);
  db.prepare(
    `INSERT INTO reward_ledger (account_id, order_id, kind, points, created_at) VALUES (?, ?, ?, ?, ?)`,
  ).run(accountId, orderId, kind, points, new Date().toISOString());
}

function priorOrderCount(businessId: number, customerId: number, phone: string, email: string, orderId: number) {
  const digits = phone.replace(/\D/g, "");
  const rows = getDb()
    .prepare(
      `SELECT id, phone, email, customer_id AS customerId FROM orders WHERE business_id = ? AND id != ?`,
    )
    .all(businessId, orderId) as { id: number; phone: string; email: string; customerId: number | null }[];
  return rows.filter((row) => {
    if (row.customerId === customerId) return true;
    if (digits.length >= 7 && row.phone.replace(/\D/g, "") === digits) return true;
    return email.includes("@") && row.email.trim().toLowerCase() === email.trim().toLowerCase();
  }).length;
}

/** Signed-in checkout only. Guests earn nothing. Safe to call twice for the same order. */
export function settleOrderRewards(input: {
  businessId: number;
  accountId: number;
  orderId: number;
  meals: number;
  redeemPoints: number;
  phone: string;
  email: string;
}) {
  if (input.accountId <= 0) return;
  ensureRewards();
  const account = rewardsForAccount(input.accountId, input.businessId);
  if (!account) return;
  if (input.redeemPoints > 0) addPoints(account.accountId, input.orderId, "redeem", -input.redeemPoints);
  if (input.meals > 0) addPoints(account.accountId, input.orderId, "meal", input.meals * POINTS_PER_MEAL);

  const referred = getDb()
    .prepare("SELECT referred_by_account_id AS referrerId FROM customer_accounts WHERE id = ?")
    .get(account.accountId) as { referrerId: number | null } | undefined;
  const referrerId = referred?.referrerId ?? 0;
  if (!referrerId || referrerId === account.accountId) return;
  if (alreadyLogged(account.accountId, input.orderId, "referral_new")) return;
  const earlierReferral = getDb()
    .prepare("SELECT id FROM reward_ledger WHERE account_id = ? AND kind = 'referral_new' LIMIT 1")
    .get(account.accountId);
  if (earlierReferral) return;
  if (priorOrderCount(input.businessId, account.customerId, input.phone, input.email, input.orderId) > 0) return;
  addPoints(account.accountId, input.orderId, "referral_new", REFERRAL_POINTS);
  addPoints(referrerId, input.orderId, "referral_referrer", REFERRAL_POINTS);
}
