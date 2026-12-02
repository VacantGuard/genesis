import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import Database from "libsql";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const MIGRATION_PATH = path.resolve(__dirname, "../migrations/0001-init.sql");
const NOW_ISO = "2026-12-02T17:00:00Z";

function openMigratedDb() {
  const db = new Database(":memory:");
  db.exec(fs.readFileSync(MIGRATION_PATH, "utf8"));
  db.pragma("foreign_keys = ON");
  return db;
}

function seedBrand(db) {
  db.prepare(
    `INSERT INTO brand_settings (id, name, knowledge_json, timezone, updated_at)
     VALUES ('mealprepai', 'MealPrepAI', '{}', 'America/Chicago', ?)`,
  ).run(NOW_ISO);
}

describe("0001-init.sql migration and DB invariants", () => {
  it("applies cleanly and is idempotent when re-executed", () => {
    const db = openMigratedDb();
    db.exec(fs.readFileSync(MIGRATION_PATH, "utf8"));

    const tables = db
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name")
      .all()
      .map((r) => r.name);

    assert.deepEqual(tables, [
      "analytics",
      "brand_settings",
      "content",
      "processed_events",
      "publications",
      "schema_migrations",
    ]);

    const migrationRow = db
      .prepare("SELECT version FROM schema_migrations WHERE version = '0001-init'")
      .get();
    assert.equal(migrationRow.version, "0001-init");
    db.close();
  });

  it("enforces foreign keys and status/format/slot CHECK constraints", () => {
    const db = openMigratedDb();

    // Missing brand_settings FK must fail
    assert.throws(() => {
      db.prepare(
        `INSERT INTO content (id, brand_id, week_key, slot, version, format, status, payload_json, scheduled_at, created_at, updated_at)
         VALUES ('c1', 'missing-brand', '2026-W50', 1, 1, 'video', 'draft', '{}', '2026-12-07T16:00:00Z', ?, ?)`,
      ).run(NOW_ISO, NOW_ISO);
    }, /FOREIGN KEY/i);

    seedBrand(db);

    // Invalid format must fail
    assert.throws(() => {
      db.prepare(
        `INSERT INTO content (id, brand_id, week_key, slot, version, format, status, payload_json, scheduled_at, created_at, updated_at)
         VALUES ('c-bad-fmt', 'mealprepai', '2026-W50', 1, 1, 'carousel', 'draft', '{}', '2026-12-07T16:00:00Z', ?, ?)`,
      ).run(NOW_ISO, NOW_ISO);
    }, /CHECK/i);

    // Invalid slot (> 5) must fail
    assert.throws(() => {
      db.prepare(
        `INSERT INTO content (id, brand_id, week_key, slot, version, format, status, payload_json, scheduled_at, created_at, updated_at)
         VALUES ('c-bad-slot', 'mealprepai', '2026-W50', 6, 1, 'video', 'draft', '{}', '2026-12-07T16:00:00Z', ?, ?)`,
      ).run(NOW_ISO, NOW_ISO);
    }, /CHECK/i);

    // Invalid content status must fail
    assert.throws(() => {
      db.prepare(
        `INSERT INTO content (id, brand_id, week_key, slot, version, format, status, payload_json, scheduled_at, created_at, updated_at)
         VALUES ('c-bad-status', 'mealprepai', '2026-W50', 1, 1, 'video', 'published', '{}', '2026-12-07T16:00:00Z', ?, ?)`,
      ).run(NOW_ISO, NOW_ISO);
    }, /CHECK/i);

    db.close();
  });

  it("blocks duplicate live versions per slot via partial unique index, while allowing supersede/refill", () => {
    const db = openMigratedDb();
    seedBrand(db);

    const ins = db.prepare(
      `INSERT INTO content (id, brand_id, week_key, slot, version, format, status, payload_json, scheduled_at, created_at, updated_at)
       VALUES (?, 'mealprepai', '2026-W50', 1, ?, 'video', ?, '{}', '2026-12-07T16:00:00Z', ?, ?)`,
    );

    ins.run("c-v1", 1, "pending_approval", NOW_ISO, NOW_ISO);

    // Second live version for same (brand_id, week_key, slot) must fail
    assert.throws(() => {
      ins.run("c-v2", 2, "draft", NOW_ISO, NOW_ISO);
    }, /UNIQUE/i);

    // Once v1 is superseded, v2 succeeds
    db.prepare("UPDATE content SET status = 'superseded' WHERE id = 'c-v1'").run();
    ins.run("c-v2", 2, "pending_approval", NOW_ISO, NOW_ISO);

    // Once v2 is rejected, v3 succeeds
    db.prepare("UPDATE content SET status = 'rejected' WHERE id = 'c-v2'").run();
    ins.run("c-v3", 3, "draft", NOW_ISO, NOW_ISO);

    const rows = db.prepare("SELECT id, version, status FROM content ORDER BY version ASC").all();
    assert.equal(rows.length, 3);
    db.close();
  });

  it("supports atomic approval + per-platform publications, lease claims, analytics PK, and processed_events dedupe", () => {
    const db = openMigratedDb();
    seedBrand(db);

    db.prepare(
      `INSERT INTO content (id, brand_id, week_key, slot, version, format, status, payload_json, media_url, media_hash, scheduled_at, created_at, updated_at)
       VALUES ('c1', 'mealprepai', '2026-W50', 2, 1, 'graphic', 'pending_approval', '{}', 'https://example.test/c1.jpg', 'abc123', '2026-12-08T18:00:00Z', ?, ?)`,
    ).run(NOW_ISO, NOW_ISO);

    const approveTx = db.transaction(() => {
      const updated = db
        .prepare(
          `UPDATE content
           SET status = 'approved', approved_by = ?, approved_at = ?, approved_hash = ?, updated_at = ?
           WHERE id = ? AND status = 'pending_approval'`,
        )
        .run("U_OWNER", NOW_ISO, "h".repeat(64), NOW_ISO, "c1");
      assert.equal(updated.changes, 1);

      const insPub = db.prepare(
        `INSERT INTO publications (id, content_id, platform, account_id, status, scheduled_at)
         VALUES (?, ?, ?, ?, 'queued', ?)`,
      );
      insPub.run("pub-fb", "c1", "facebook", "fb-page-1", "2026-12-08T18:00:00Z");
      insPub.run("pub-ig", "c1", "instagram", "ig-biz-1", "2026-12-08T18:00:00Z");
    });
    approveTx();

    // Duplicate (content_id, platform, account_id) must fail UNIQUE constraint
    assert.throws(() => {
      db.prepare(
        `INSERT INTO publications (id, content_id, platform, account_id, status, scheduled_at)
         VALUES ('pub-fb-dup', 'c1', 'facebook', 'fb-page-1', 'queued', '2026-12-08T18:00:00Z')`,
      ).run();
    }, /UNIQUE/i);

    // Atomic lease claim: first worker wins, second gets 0 changes
    const claimStmt = db.prepare(
      `UPDATE publications
       SET status = 'submitting', lease_until = '2026-12-02T17:10:00Z', attempts = attempts + 1
       WHERE id = ? AND status = 'queued'`,
    );
    assert.equal(claimStmt.run("pub-fb").changes, 1);
    assert.equal(claimStmt.run("pub-fb").changes, 0);

    // Analytics snapshot insert
    db.prepare(
      `INSERT INTO analytics (publication_id, captured_at, metrics_json)
       VALUES ('pub-fb', '2026-12-09T12:00:00Z', '{"reach":100,"clicks":null}')`,
    ).run();

    // Processed events dedupe
    const dedupeStmt = db.prepare(
      "INSERT OR IGNORE INTO processed_events (event_id, processed_at) VALUES (?, ?)",
    );
    assert.equal(dedupeStmt.run("slack_action:T1:C1:123:approve:456:U1", NOW_ISO).changes, 1);
    assert.equal(dedupeStmt.run("slack_action:T1:C1:123:approve:456:U1", NOW_ISO).changes, 0);

    db.close();
  });
});
