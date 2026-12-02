import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const WORKFLOWS_DIR = path.resolve(__dirname, "../workflows");
const EXPECTED_FILES = [
  "error-handler.json",
  "content-production.json",
  "slack-approval.json",
  "publishing-analytics.json",
];

// Patterns that indicate accidentally committed live secrets or tokens
const FORBIDDEN_SECRET_PATTERNS = [
  /\bxox[baprs]-[0-9A-Za-z-]{10,}\b/,
  /\bsk-[0-9A-Za-z_-]{20,}\b/,
  /\bvercel_blob_rw_[0-9A-Za-z_-]{10,}\b/,
  /eyJ[A-Za-z0-9_-]{15,}\.[A-Za-z0-9_-]{15,}\.[A-Za-z0-9_-]{10,}/,
];

function loadWorkflow(fileName) {
  const raw = fs.readFileSync(path.join(WORKFLOWS_DIR, fileName), "utf8");
  return { raw, data: JSON.parse(raw) };
}

describe("n8n workflow JSON exports", () => {
  it("contains all 4 required workflow JSON files with valid graphs, unique IDs/names, and no mock data", () => {
    for (const fileName of EXPECTED_FILES) {
      const { raw, data } = loadWorkflow(fileName);

      assert.equal(typeof data.name, "string", `${fileName} must have a name`);
      assert.ok(Array.isArray(data.nodes) && data.nodes.length > 0, `${fileName} must have nodes`);
      assert.equal(typeof data.connections, "object", `${fileName} must have connections`);
      assert.equal(data.pinData, undefined, `${fileName} must not contain mock pinData`);
      assert.equal(data.settings?.timezone, "America/Chicago", `${fileName} must use America/Chicago`);

      const ids = new Set();
      const names = new Set();
      for (const node of data.nodes) {
        assert.ok(node.id && !ids.has(node.id), `${fileName} duplicate node id ${node.id}`);
        assert.ok(node.name && !names.has(node.name), `${fileName} duplicate node name ${node.name}`);
        ids.add(node.id);
        names.add(node.name);

        // Verify Code nodes parse as valid JavaScript function bodies
        if (node.type === "n8n-nodes-base.code" && node.parameters?.jsCode) {
          assert.doesNotThrow(() => {
            new vm.Script(`(async () => {\n${node.parameters.jsCode}\n})`);
          }, `${fileName} node "${node.name}" has invalid JS syntax`);
        }

        // Verify credentials only contain placeholder IDs & names (never inline secrets)
        if (node.credentials) {
          for (const [credType, credObj] of Object.entries(node.credentials)) {
            assert.equal(
              typeof credObj.id,
              "string",
              `${fileName} node "${node.name}" credential ${credType} needs id`,
            );
            assert.ok(
              credObj.id.startsWith("PLACEHOLDER_"),
              `${fileName} node "${node.name}" credential ${credType}.id must be a PLACEHOLDER_* ref`,
            );
            assert.deepEqual(
              Object.keys(credObj).sort(),
              ["id", "name"],
              `${fileName} node "${node.name}" credential ${credType} must only contain id and name`,
            );
          }
        }
      }

      // Every connection source and target must reference an existing node name
      for (const [sourceName, outputs] of Object.entries(data.connections)) {
        assert.ok(names.has(sourceName), `${fileName} connection source "${sourceName}" does not exist`);
        for (const branchList of outputs.main ?? []) {
          for (const edge of branchList ?? []) {
            assert.ok(
              names.has(edge.node),
              `${fileName} connection target "${edge.node}" from "${sourceName}" does not exist`,
            );
          }
        }
      }

      // Zero committed secrets
      for (const pattern of FORBIDDEN_SECRET_PATTERNS) {
        assert.equal(
          pattern.test(raw),
          false,
          `${fileName} matched forbidden secret pattern ${pattern}`,
        );
      }
    }
  });

  it("uses verified v3 HeyGen & current OpenAI endpoints and includes DRY_RUN fail-safe guards", () => {
    const w1Obj = loadWorkflow("content-production.json").data;
    const w1 = JSON.stringify(w1Obj.nodes.map((n) => n.parameters));
    const w2 = loadWorkflow("slack-approval.json").raw;
    const w3 = loadWorkflow("publishing-analytics.json").raw;

    // Verified provider endpoints (checked against node parameters, excluding explanatory notes)
    assert.ok(w1.includes("https://api.openai.com/v1/responses"));
    assert.ok(w1.includes("https://api.openai.com/v1/images/generations"));
    assert.ok(w1.includes("https://api.heygen.com/v3/videos"));
    assert.equal(w1.includes("/v2/video/generate"), false, "Must not use sunset HeyGen v2 endpoint");
    assert.equal(w1.includes("gpt-image-1"), false, "Must not use sunset gpt-image-1 model");

    // Slack signature verification & instant 200 ack in Workflow 2
    assert.ok(w2.includes("createHmac('sha256'"));
    assert.ok(w2.includes("timingSafeEqual"));
    assert.ok(w2.includes("https://slack.com/api/views.open"));
    assert.ok(w2.includes("https://slack.com/api/chat.update"));

    // Metricool v2 scheduler endpoints & DRY_RUN fail-safe in Workflow 3
    assert.ok(w3.includes("https://app.metricool.com/api/v2/scheduler/posts"));
    assert.ok(w3.includes("$env.DRY_RUN ?? 'true'"));
    assert.ok(w1.includes("$env.DRY_RUN ?? 'true'"));
    assert.ok(w2.includes("$env.DRY_RUN ?? 'true'"));

    // Error workflow reference set on all 3 main workflows
    for (const f of ["content-production.json", "slack-approval.json", "publishing-analytics.json"]) {
      const { data } = loadWorkflow(f);
      assert.equal(data.settings?.errorWorkflow, "PLACEHOLDER_ERROR_WORKFLOW_ID");
    }
  });
});
