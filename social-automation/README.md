# MealPrepAI Social Media Automation (n8n + Turso)

Importable n8n workflows, Turso/libSQL schema migration, shared pure-logic modules, and Node.js unit tests for MealPrepAI's Facebook and Instagram content pipeline.

## Directory Layout

```text
social-automation/
  .env.example                     # Non-secret env vars & credential setup guide
  package.json                     # ESM package ("type": "module"), `npm test`
  README.md                        # Setup, placeholders, and open decisions
  migrations/
    0001-init.sql                  # Turso/libSQL DDL + partial unique index + migrations table
  lib/
    approval-hash.mjs              # Canonical SHA-256 approval hash & constant-time verifier
    error-sanitize.mjs             # Secret redaction for Slack error alerts
    slack-verify.mjs               # Slack HMAC-SHA256 verification, allowlists, Block Kit parser
    slots.mjs                      # 5-slot weekly schedule, DST-safe America/Chicago -> UTC, dedupe keys
    state-machine.mjs              # Content/publication transitions, lease claims, Metricool mapping
    validation.mjs                 # Strict structured-output validator & retry feedback builder
  workflows/
    error-handler.json             # Global n8n error workflow (sanitized Slack alerts)
    content-production.json        # Workflow 1: Weekly/Ad-Hoc/Revise generation + HeyGen v3 + OpenAI Images + Blob + Slack
    slack-approval.json            # Workflow 2: Signed Slack Block Kit Approve/Revise/Reject + atomic Turso batch
    publishing-analytics.json      # Workflow 3: Lease-claimed Metricool scheduling, reconciliation, cancel, analytics, Monday report
  tests/
    migrations.test.mjs            # Runs 0001-init.sql against local libSQL (`libsql`)
    validation.test.mjs
    approval-hash.test.mjs
    slots.test.mjs
    slack-verify.test.mjs
    state-machine.test.mjs
    workflows-export.test.mjs      # Schema, graph, syntax, secret-scan, and DRY_RUN checks on all 4 exports
```

## Safety Guarantees

- **No secrets in repo or workflow JSONs**: Every workflow node references n8n credentials by `PLACEHOLDER_*` IDs only. Never paste live tokens into workflow JSON or commit `.env`.
- **No mock data**: Workflow JSONs contain zero `pinData`, fake URLs, or stub posts.
- **Fail-safe `DRY_RUN` default**: If `DRY_RUN` is unset or anything other than `"false"`, workflows treat it as `true`:
  - Paid media generation (`HeyGen v3`, `OpenAI Images`) is skipped unless explicitly enabled with `DRY_RUN=false`.
  - Slack approval cards and reports route to `SLACK_TEST_CHANNEL_ID` with a `[DRY RUN]` prefix.
  - Metricool `POST` and `DELETE` calls are blocked; queued publications release their lease cleanly and notify Slack.
- **Strict approval gate**: Publishing requires `content.status = 'approved'`, a valid non-expired schedule, verified `approved_hash` matching the exact Facebook/Instagram captions, media SHA-256, destination accounts, and UTC schedule, and a single-winner atomic lease claim.

## 1. Apply the Turso / libSQL Migration

Use a **dedicated Turso database per environment** (`dev`, `test`, `prod`) so the main Next.js app's Turso database (`src/lib/db.ts`) stays isolated from marketing automation tables.

```bash
turso db create mealprepai-social-dev
turso db shell mealprepai-social-dev < social-automation/migrations/0001-init.sql
```

Seed the `mealprepai` row in `brand_settings` with your approved brand guide, voice, product facts, and allowed `claim_sources` (for example, `knowledge_json` containing `allowedClaimSources`, `brandGuide`, and `productFeatures`):

```sql
INSERT INTO brand_settings (id, name, knowledge_json, timezone, updated_at)
VALUES (
  'mealprepai',
  'MealPrepAI',
  '{"brandGuide":"...","allowedClaimSources":["brand-guide#workflow","features#grocery-list"]}',
  'America/Chicago',
  strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
);
```

## 2. Configure n8n Credentials & Environment Variables

1. Copy `social-automation/.env.example` into your n8n runtime environment configuration (do **not** overwrite the repository root `.env`).
2. Create the following credentials in the **n8n Credential Store** (no secrets in workflow files):
   - `Turso HTTP Bearer Auth` (`httpBearerAuth`) — Turso database auth token
   - `OpenAI Bearer Auth` (`httpBearerAuth`) — OpenAI API key
   - `HeyGen API Key Auth` (`httpHeaderAuth`, header `x-api-key`) — HeyGen v3 API key
   - `Vercel Blob Bearer Auth` (`httpBearerAuth`) — Vercel Blob read/write token
   - `Slack Bot Bearer Auth` (`httpBearerAuth`) — Slack Bot User OAuth token (`xoxb-...`)
   - `Metricool API Auth` (`httpHeaderAuth`, header `X-Mc-Auth`) — Metricool API token (Advanced or Custom plan required)
   - `Internal Workflow Webhook Auth` (`httpHeaderAuth`, header `X-Internal-Token`) — Shared secret between Workflow 2 and Workflow 1's `/mealprepai/content-revise` webhook and Workflow 3's `/mealprepai/publication-cancel` webhook
3. Also provide `SLACK_SIGNING_SECRET` to n8n so Workflow 2 can verify `X-Slack-Signature` (`v0=...`) against the raw request body. (In n8n Cloud/self-hosted, bind this via n8n Variables/Secrets rather than plain text.)

## 3. Import Order in n8n

Import the JSON files from `social-automation/workflows/` in this order:

1. `error-handler.json` — Activate it and note its assigned n8n workflow ID.
2. `content-production.json` — Bind credentials, set **Settings → Error Workflow** to the error handler ID, and copy the production webhook URL for `/mealprepai/content-revise` into `N8N_CONTENT_REVISE_WEBHOOK_URL`.
3. `slack-approval.json` — Bind credentials, set **Settings → Error Workflow**, and register the production webhook URL (`/mealprepai/slack-interactive`) as your Slack App's **Interactivity Request URL** (and verify n8n preserves `rawBody` on Webhook v2.1).
4. `publishing-analytics.json` — Bind credentials and set **Settings → Error Workflow**.

Leave `DRY_RUN=true` until an end-to-end test in `SLACK_TEST_CHANNEL_ID` passes cleanly.

## 4. Verified Provider Endpoints vs. `PLACEHOLDER_*` Items

### Verified against official documentation (December 2026)

| Provider | Endpoint | Notes |
| --- | --- | --- |
| OpenAI Responses | `POST https://api.openai.com/v1/responses` | Structured Outputs via `text.format: { type: "json_schema", strict: true }`. Default model `gpt-6.2-astra` (`OPENAI_CONTENT_MODEL`). |
| OpenAI Images | `POST https://api.openai.com/v1/images/generations` | `gpt-image-1` was shut down Oct 23, 2026. Uses `gpt-image-2.5-sunburst` (`OPENAI_IMAGE_MODEL`), `size: "1024x1280"` (exact 4:5), `output_format: "jpeg"`, returns `data[0].b64_json`. |
| HeyGen v3 | `POST https://api.heygen.com/v3/videos` & `GET /v3/videos/{video_id}` | v1/v2 passed their Oct 31, 2026 sunset. Uses `type: "avatar"`, `aspect_ratio: "9:16"`, `resolution: "1080p"`, `caption: { file_format: "srt", style: "default" }`, reads `captioned_video_url`. |
| Slack | `chat.postMessage`, `chat.update`, `views.open` + HMAC-SHA256 | Verifies `v0:<ts>:<rawBody>` within 300s, constant-time compare, immediate HTTP 200 ack (<3s). |
| Metricool Scheduler | `POST/GET/DELETE https://app.metricool.com/api/v2/scheduler/posts` | Auth via `X-Mc-Auth` + `blogId` & `userId` query params. Uses `saveExternalMediaFiles: true`, `autoPublish: true`, `providers: [{ network }]`. |
| Turso Hrana HTTP | `POST {TURSO_HTTP_URL}/v2/pipeline` | Runs `PRAGMA foreign_keys = ON` per request and uses conditional `batch` transactions for atomic approval + publication creation. |

### Explicit `PLACEHOLDER_*` Items Requiring Owner Values or Verification

All unverified fields or owner-specific IDs are marked `PLACEHOLDER_*` directly in the workflow JSONs and `.env.example`:

- **Credential & workflow IDs**: `PLACEHOLDER_TURSO_CREDENTIAL_ID`, `PLACEHOLDER_OPENAI_CREDENTIAL_ID`, `PLACEHOLDER_HEYGEN_CREDENTIAL_ID`, `PLACEHOLDER_BLOB_CREDENTIAL_ID`, `PLACEHOLDER_SLACK_CREDENTIAL_ID`, `PLACEHOLDER_METRICOOL_CREDENTIAL_ID`, `PLACEHOLDER_INTERNAL_WEBHOOK_CREDENTIAL_ID`, `PLACEHOLDER_ERROR_WORKFLOW_ID`, and webhook IDs.
- **Account & channel IDs**: `TURSO_HTTP_URL`, `SLACK_WORKSPACE_ID`, `SLACK_CHANNEL_ID`, `SLACK_TEST_CHANNEL_ID`, `SLACK_ERROR_CHANNEL_ID`, `SLACK_ALLOWED_USER_IDS`, `HEYGEN_AVATAR_ID`, `HEYGEN_VOICE_ID`, `METRICOOL_BLOG_ID`, `METRICOOL_USER_ID`, `FACEBOOK_ACCOUNT_ID`, `INSTAGRAM_ACCOUNT_ID`, `N8N_CONTENT_REVISE_WEBHOOK_URL`.
- **`PLACEHOLDER_VERIFY_METRICOOL_SWAGGER`** (in `publishing-analytics.json`):
  1. Exact remote post ID path returned by `POST /v2/scheduler/posts` (coded with `body.data?.id ?? body.id`).
  2. Exact `facebookData` / `instagramData` feed `type` (`"POST"` vs `"REEL"`) and `providers` status array path in `GET /v2/scheduler/posts/{id}`.
  3. Deletion confirmation response on `GET /v2/scheduler/posts/{id}` after `DELETE` (HTTP `404` vs `status: "CANCELLED"`).
  4. Metricool v2 analytics endpoint query params (`from`, `to`, `timezone`) and post-ID correlation field across `/v2/analytics/{posts,reels}/{facebook,instagram}`.
- **`PLACEHOLDER_BLOB_UPLOAD_CONTRACT`** (in `content-production.json`): Uses direct Vercel Blob HTTP `PUT` (`x-api-version: 13`, `x-vercel-blob-access: public`, `x-add-random-suffix: 0`). Test once against your Blob store before enabling `DRY_RUN=false`, or swap in an internal Next.js upload route backed by `@vercel/blob`.
- **`PLACEHOLDER_GRAPHIC_BRAND_OVERLAY`** (in `content-production.json`): Optional deterministic logo/text overlay or approved UI screenshot composition step between OpenAI image generation and Vercel Blob upload.
- **Slack raw body capture** (in `slack-approval.json`): Confirm your n8n deployment exposes raw unparsed request bytes (`rawBody` or `$binary.data`) on the Webhook v2.1 node so HMAC verification succeeds on `application/x-www-form-urlencoded` payloads.

## 5. Open Decisions Implemented with Safest Defaults

Each open decision from the implementation plan is built with the safest default and isolated so it is trivial to adjust:

1. **Duplicate live versions per slot**: Enforced at the DB layer with a partial unique index `content_one_live_slot ON content(brand_id, week_key, slot) WHERE status NOT IN ('superseded', 'rejected', 'failed')`. Allows refilling rejected/failed slots and superseding on Revise while guaranteeing at most one active version per slot. To forbid refilling rejected slots, remove `'rejected'` from the `NOT IN` list.
2. **Operational columns on `content`**: Added nullable/defaulted `slack_channel_id`, `revision_feedback`, `generation_attempts`, and `estimated_cost_cents`, plus `schema_migrations`, without altering any column from the base spec DDL.
3. **Slack & provider dedupe keys (`processed_events.event_id`)**: Namespaced per source (`slack_event:<event_id>`, `slack_action:<team>:<channel>:<msg_ts>:<action_id>:<action_ts>:<user>`, `slack_view:<team>:<view_id>:<hash>:<user>`, `heygen:<event_type>:<video_id>`). Easy to adjust in `lib/slots.mjs` and Workflow 2's verify node.
4. **Database isolation**: Dedicated Turso database per environment (`dev`, `test`, `prod`) with unprefixed spec table names, avoiding any collision with the Next.js app's `src/lib/db.ts` schema or Turso sync.

## 6. Running Tests

Uses Node 22's built-in test runner and the repository's existing `libsql` dependency:

```bash
cd social-automation
npm test
```
