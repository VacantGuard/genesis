import { getDb, OrderError } from "./db.ts";
import { HOLIDAY_CATALOG } from "./holiday-catalog.ts";
import { sniffPhoto, TEXT_PHOTO_MAX_BYTES } from "./text-media.ts";

export type HolidaySize = { id: number; label: string; priceCents: number };

export type HolidayItem = {
  id: number;
  section: string;
  name: string;
  description: string;
  available: boolean;
  photoUrl: string | null;
  sizes: HolidaySize[];
};

export type HolidayLineInput = { holidaySizeId: number; quantity: number; note?: string };

type ItemRow = {
  id: number;
  section: string;
  name: string;
  description: string;
  available: number;
  photoUpdatedAt: string | null;
};

let holidayMenuReady = false;

export function ensureHolidayMenu() {
  if (holidayMenuReady) return;
  const db = getDb();
  // exec of CREATE inside placeOrder's transaction fails on the Turso replica.
  if (db.inTransaction) return;
  db.exec(
    `CREATE TABLE IF NOT EXISTS holiday_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      business_id INTEGER NOT NULL,
      section TEXT NOT NULL,
      name TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      sort_order INTEGER NOT NULL DEFAULT 0,
      available INTEGER NOT NULL DEFAULT 1
    )`,
  );
  db.exec(
    `CREATE TABLE IF NOT EXISTS holiday_sizes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      item_id INTEGER NOT NULL,
      label TEXT NOT NULL,
      price_cents INTEGER NOT NULL,
      sort_order INTEGER NOT NULL DEFAULT 0
    )`,
  );
  db.exec(
    `CREATE TABLE IF NOT EXISTS holiday_photos (
      item_id INTEGER PRIMARY KEY,
      content_type TEXT NOT NULL,
      bytes BLOB NOT NULL,
      updated_at TEXT NOT NULL
    )`,
  );
  holidayMenuReady = true;
}

function seedHolidayMenu(businessId: number) {
  const db = getDb();
  db.exec("CREATE TABLE IF NOT EXISTS holiday_seeded (business_id INTEGER PRIMARY KEY)");
  const marked = db.prepare("SELECT business_id FROM holiday_seeded WHERE business_id = ?").get(businessId);
  if (marked) return;
  const existing = db
    .prepare("SELECT COUNT(*) AS count FROM holiday_items WHERE business_id = ?")
    .get(businessId) as { count: number };
  if (existing.count === 0) {
    const insertItem = db.prepare(
      `INSERT INTO holiday_items (business_id, section, name, description, sort_order, available)
       VALUES (?, ?, ?, ?, ?, 1)`,
    );
    const insertSize = db.prepare(
      `INSERT INTO holiday_sizes (item_id, label, price_cents, sort_order) VALUES (?, ?, ?, ?)`,
    );
    const seed = db.transaction(() => {
      HOLIDAY_CATALOG.forEach((item, index) => {
        const inserted = insertItem.run(businessId, item.section, item.name, item.description, index);
        const itemId = Number(inserted.lastInsertRowid);
        item.sizes.forEach((size, sizeIndex) => {
          insertSize.run(itemId, size.label, size.priceCents, sizeIndex);
        });
      });
    });
    seed();
  }
  db.prepare("INSERT INTO holiday_seeded (business_id) VALUES (?)").run(businessId);
}

export function holidayPhotoUrl(itemId: number, updatedAt: string | null) {
  if (!updatedAt) return null;
  return `/api/holiday-photo/${itemId}?v=${encodeURIComponent(updatedAt)}`;
}

export function listHolidayItems(businessId: number) {
  ensureHolidayMenu();
  seedHolidayMenu(businessId);
  const db = getDb();
  const rows = db
    .prepare(
      `SELECT i.id, i.section, i.name, i.description, i.available, p.updated_at AS photoUpdatedAt
       FROM holiday_items i
       LEFT JOIN holiday_photos p ON p.item_id = i.id
       WHERE i.business_id = ?
       ORDER BY i.sort_order, i.id`,
    )
    .all(businessId) as ItemRow[];
  const sizes = db
    .prepare(
      `SELECT s.id, s.item_id AS itemId, s.label, s.price_cents AS priceCents
       FROM holiday_sizes s
       JOIN holiday_items i ON i.id = s.item_id
       WHERE i.business_id = ?
       ORDER BY s.sort_order, s.id`,
    )
    .all(businessId) as { id: number; itemId: number; label: string; priceCents: number }[];
  const byItem = new Map<number, HolidaySize[]>();
  for (const size of sizes) {
    const list = byItem.get(size.itemId) ?? [];
    list.push({ id: size.id, label: size.label, priceCents: size.priceCents });
    byItem.set(size.itemId, list);
  }
  return rows.map((row) => ({
    id: row.id,
    section: row.section,
    name: row.name,
    description: row.description,
    available: row.available === 1,
    photoUrl: holidayPhotoUrl(row.id, row.photoUpdatedAt),
    sizes: byItem.get(row.id) ?? [],
  }));
}

export function listPublicHolidayItems(businessId: number) {
  return listHolidayItems(businessId).filter((item) => item.available && item.sizes.length > 0);
}

export function holidayLineName(name: string, label: string) {
  return label ? `${name} (${label})` : name;
}

export function priceHolidayLines(businessId: number, lines: HolidayLineInput[]) {
  ensureHolidayMenu();
  if (lines.length === 0) throw new OrderError("Add at least one holiday item.");
  const db = getDb();
  const priced: { name: string; quantity: number; unitPriceCents: number; note: string }[] = [];
  for (const line of lines) {
    if (!Number.isInteger(line.quantity) || line.quantity < 1 || line.quantity > 25) {
      throw new OrderError("Quantity must be between 1 and 25.");
    }
    const row = db
      .prepare(
        `SELECT i.name, i.available, s.label, s.price_cents AS priceCents
         FROM holiday_sizes s
         JOIN holiday_items i ON i.id = s.item_id
         WHERE s.id = ? AND i.business_id = ?`,
      )
      .get(line.holidaySizeId, businessId) as
      | { name: string; available: number; label: string; priceCents: number }
      | undefined;
    if (!row || row.available !== 1) {
      throw new OrderError("Something in the cart is no longer available. Refresh the menu.");
    }
    priced.push({
      name: holidayLineName(row.name, row.label),
      quantity: line.quantity,
      unitPriceCents: row.priceCents,
      note: (line.note ?? "").trim().slice(0, 140),
    });
  }
  return {
    priced,
    totalCents: priced.reduce((sum, line) => sum + line.unitPriceCents * line.quantity, 0),
  };
}

function ownedItem(businessId: number, itemId: number) {
  return getDb()
    .prepare("SELECT id FROM holiday_items WHERE id = ? AND business_id = ?")
    .get(itemId, businessId);
}

export function createHolidayItem(
  businessId: number,
  input: {
    section: string;
    name: string;
    description: string;
    available: boolean;
    sizeLabel: string;
    priceCents: number;
  },
) {
  ensureHolidayMenu();
  const db = getDb();
  const sort = db
    .prepare("SELECT COALESCE(MAX(sort_order), -1) AS sortOrder FROM holiday_items WHERE business_id = ?")
    .get(businessId) as { sortOrder: number };
  const inserted = db
    .prepare(
      `INSERT INTO holiday_items (business_id, section, name, description, sort_order, available)
       VALUES (?, ?, ?, ?, ?, ?)`,
    )
    .run(businessId, input.section, input.name, input.description, sort.sortOrder + 1, input.available ? 1 : 0);
  const itemId = Number(inserted.lastInsertRowid);
  db.prepare("INSERT INTO holiday_sizes (item_id, label, price_cents, sort_order) VALUES (?, ?, ?, 0)").run(
    itemId,
    input.sizeLabel,
    input.priceCents,
  );
  return itemId;
}

export function deleteHolidayItem(businessId: number, itemId: number) {
  ensureHolidayMenu();
  if (!ownedItem(businessId, itemId)) return false;
  const db = getDb();
  const remove = db.transaction(() => {
    db.prepare("DELETE FROM holiday_sizes WHERE item_id = ?").run(itemId);
    db.prepare("DELETE FROM holiday_photos WHERE item_id = ?").run(itemId);
    db.prepare("DELETE FROM holiday_items WHERE id = ? AND business_id = ?").run(itemId, businessId);
  });
  remove();
  return true;
}

export function updateHolidayItem(
  businessId: number,
  input: {
    itemId: number;
    section: string;
    name: string;
    description: string;
    available: boolean;
    sizes: { id: number; label: string; priceCents: number }[];
    removeSizeIds: number[];
    newSize: { label: string; priceCents: number } | null;
  },
) {
  ensureHolidayMenu();
  if (!ownedItem(businessId, input.itemId)) return false;
  const db = getDb();
  const owned = db.prepare("SELECT id FROM holiday_sizes WHERE item_id = ?").all(input.itemId) as { id: number }[];
  const ownedIds = new Set(owned.map((row) => row.id));
  if (input.sizes.some((size) => !ownedIds.has(size.id))) return false;
  const removing = new Set(input.removeSizeIds.filter((id) => ownedIds.has(id)));
  const kept = input.sizes.filter((size) => !removing.has(size.id));
  if (kept.length === 0 && !input.newSize) {
    throw new OrderError("Leave at least one size, or delete the meal.");
  }
  const save = db.transaction(() => {
    db.prepare(
      "UPDATE holiday_items SET section = ?, name = ?, description = ?, available = ? WHERE id = ? AND business_id = ?",
    ).run(input.section, input.name, input.description, input.available ? 1 : 0, input.itemId, businessId);
    const updateSize = db.prepare("UPDATE holiday_sizes SET label = ?, price_cents = ? WHERE id = ? AND item_id = ?");
    for (const size of kept) updateSize.run(size.label, size.priceCents, size.id, input.itemId);
    for (const id of removing) db.prepare("DELETE FROM holiday_sizes WHERE id = ? AND item_id = ?").run(id, input.itemId);
    if (input.newSize) {
      const sort = db
        .prepare("SELECT COALESCE(MAX(sort_order), -1) AS sortOrder FROM holiday_sizes WHERE item_id = ?")
        .get(input.itemId) as { sortOrder: number };
      db.prepare("INSERT INTO holiday_sizes (item_id, label, price_cents, sort_order) VALUES (?, ?, ?, ?)").run(
        input.itemId,
        input.newSize.label,
        input.newSize.priceCents,
        sort.sortOrder + 1,
      );
    }
  });
  save();
  return true;
}

export function saveHolidayPhoto(businessId: number, itemId: number, bytes: Buffer) {
  if (bytes.length > TEXT_PHOTO_MAX_BYTES) {
    throw new OrderError("That photo is over 4 MB. Use a smaller jpg or png.");
  }
  const contentType = sniffPhoto(bytes);
  if (!contentType) throw new OrderError("Attach a jpg or png.");
  ensureHolidayMenu();
  if (!ownedItem(businessId, itemId)) return false;
  getDb()
    .prepare(
      `INSERT INTO holiday_photos (item_id, content_type, bytes, updated_at)
       VALUES (?, ?, ?, ?)
       ON CONFLICT(item_id) DO UPDATE SET
         content_type = excluded.content_type,
         bytes = excluded.bytes,
         updated_at = excluded.updated_at`,
    )
    .run(itemId, contentType, bytes, new Date().toISOString());
  return true;
}

export function clearHolidayPhoto(businessId: number, itemId: number) {
  ensureHolidayMenu();
  if (!ownedItem(businessId, itemId)) return false;
  getDb().prepare("DELETE FROM holiday_photos WHERE item_id = ?").run(itemId);
  return true;
}

export function readHolidayPhoto(itemId: number) {
  ensureHolidayMenu();
  const row = getDb()
    .prepare("SELECT content_type AS contentType, bytes FROM holiday_photos WHERE item_id = ?")
    .get(itemId) as { contentType: string; bytes: unknown } | undefined;
  if (!row) return null;
  const contentType = row.contentType === "image/png" ? "image/png" : row.contentType === "image/jpeg" ? "image/jpeg" : null;
  if (!contentType) return null;
  const bytes = Buffer.isBuffer(row.bytes)
    ? row.bytes
    : row.bytes instanceof Uint8Array
      ? Buffer.from(row.bytes)
      : null;
  if (!bytes || !sniffPhoto(bytes)) return null;
  return { contentType, bytes };
}
