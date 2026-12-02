import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  formatValidationFeedback,
  validateAgentOutput,
} from "../lib/validation.mjs";

function makeValidScript(wordCount = 55) {
  return Array.from({ length: wordCount }, (_, i) => `word${i + 1}`).join(" ");
}

function makeValidBatch() {
  return {
    items: [
      {
        slot: 1,
        format: "video",
        topic: "Sunday prep in 20 minutes",
        category: "education",
        hook: "Stop spending all Sunday chopping vegetables.",
        script: makeValidScript(60),
        image_prompt: null,
        facebook_caption: "Here is a realistic 20-minute batch prep workflow for busy weeknights.",
        instagram_caption: "20-minute Sunday prep checklist for consistent weeknight dinners.",
        hashtags: ["#MealPrepAI", "#MealPrep"],
        cta: "Save this for Sunday prep.",
        claim_sources: ["brand-guide#workflow"],
        scheduled_local: "2026-12-07T10:00:00",
      },
      {
        slot: 2,
        format: "graphic",
        topic: "Smart grocery list grouping",
        category: "product",
        hook: "One grocery trip, zero forgotten ingredients.",
        script: null,
        image_prompt: "Clean overhead flat-lay of organized grocery produce and pantry staples on light stone surface, minimal typography header.",
        facebook_caption: "MealPrepAI groups your weekly ingredients by aisle automatically.",
        instagram_caption: "Aisle-grouped shopping lists cut grocery runs in half.",
        hashtags: ["MealPrepAI", "#GroceryList"],
        cta: "Try generating your next list with MealPrepAI.",
        claim_sources: ["features#grocery-list"],
        scheduled_local: "2026-12-08T12:00:00",
      },
    ],
  };
}

describe("validateAgentOutput", () => {
  it("accepts a valid batch with approved claim sources and matching slot formats", () => {
    const res = validateAgentOutput(makeValidBatch(), {
      expectedSlots: [1, 2],
      allowedClaimSources: ["brand-guide#workflow", "features#grocery-list"],
    });
    assert.equal(res.valid, true);
    assert.deepEqual(res.errors, []);
    assert.equal(res.items.length, 2);
  });

  it("rejects wrong format for a slot, out-of-bounds script length, and unapproved claim_sources", () => {
    const batch = makeValidBatch();
    batch.items[0].format = "graphic";
    batch.items[0].script = "too short";
    batch.items[1].claim_sources = ["unverified-study#1"];

    const res = validateAgentOutput(batch, {
      expectedSlots: [1, 2],
      allowedClaimSources: ["brand-guide#workflow", "features#grocery-list"],
    });

    assert.equal(res.valid, false);
    assert.ok(res.errors.some((e) => e.includes('slot 1 requires "video"')));
    assert.ok(res.errors.some((e) => e.includes("unapproved claim source")));
  });

  it("rejects video scripts outside 35-130 words and non-null image_prompt on video", () => {
    const batch = makeValidBatch();
    batch.items[0].script = makeValidScript(15);
    batch.items[0].image_prompt = "Should not exist on video";

    const res = validateAgentOutput(batch, { expectedSlots: [1, 2] });
    assert.equal(res.valid, false);
    assert.ok(res.errors.some((e) => e.includes("35-130 words")));
    assert.ok(res.errors.some((e) => e.includes("image_prompt: must be null")));
  });

  it("rejects duplicate slots, missing expected slots, invalid dates, and over-length captions", () => {
    const batch = makeValidBatch();
    batch.items[1].slot = 1;
    batch.items[1].format = "video";
    batch.items[1].script = makeValidScript(50);
    batch.items[1].image_prompt = null;
    batch.items[1].scheduled_local = "2026-02-30T10:00:00";
    batch.items[0].instagram_caption = "x".repeat(2201);

    const res = validateAgentOutput(batch, { expectedSlots: [1, 2] });
    assert.equal(res.valid, false);
    assert.ok(res.errors.some((e) => e.includes("duplicate slot 1")));
    assert.ok(res.errors.some((e) => e.includes("missing requested slot 2")));
    assert.ok(res.errors.some((e) => e.includes("valid ISO local datetime")));
    assert.ok(res.errors.some((e) => e.includes("instagram_caption")));

    const feedback = formatValidationFeedback(res.errors);
    assert.ok(feedback.includes("1. "));
    assert.ok(feedback.includes("duplicate slot 1"));
  });
});
