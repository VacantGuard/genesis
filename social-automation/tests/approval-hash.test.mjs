import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  canonicalizeApprovalPayload,
  computeApprovalHash,
  verifyApprovalHash,
} from "../lib/approval-hash.mjs";

const BASE_INPUT = {
  facebookCaption: "  Save two hours every Sunday with MealPrepAI.  ",
  instagramCaption: "Sunday prep made simple with MealPrepAI.",
  mediaHash: "ABCDEF0123456789",
  accounts: [
    { platform: "instagram", accountId: "ig-acct-1" },
    { platform: "facebook", accountId: "fb-page-1" },
  ],
  scheduledAtUtc: "2026-12-07T16:00:00.000Z",
};

describe("approval-hash", () => {
  it("produces an identical SHA-256 hash regardless of account order, casing, or timestamp normalization", () => {
    const hashA = computeApprovalHash(BASE_INPUT);
    const hashB = computeApprovalHash({
      facebookCaption: "Save two hours every Sunday with MealPrepAI.",
      instagramCaption: "Sunday prep made simple with MealPrepAI.",
      mediaHash: "abcdef0123456789",
      accounts: [
        { platform: "FACEBOOK", account_id: "fb-page-1" },
        { platform: "Instagram", account_id: "ig-acct-1" },
      ],
      scheduledAtUtc: "2026-12-07T10:00:00-06:00",
    });

    assert.equal(hashA.length, 64);
    assert.equal(hashA, hashB);
    assert.equal(verifyApprovalHash(hashA, BASE_INPUT), true);
  });

  it("detects tampering on caption, media hash, destination account, or scheduled timestamp", () => {
    const hash = computeApprovalHash(BASE_INPUT);

    assert.equal(
      verifyApprovalHash(hash, { ...BASE_INPUT, facebookCaption: "Edited after approval" }),
      false,
    );
    assert.equal(
      verifyApprovalHash(hash, { ...BASE_INPUT, mediaHash: "deadbeef" }),
      false,
    );
    assert.equal(
      verifyApprovalHash(hash, {
        ...BASE_INPUT,
        accounts: [
          { platform: "facebook", accountId: "fb-page-2" },
          { platform: "instagram", accountId: "ig-acct-1" },
        ],
      }),
      false,
    );
    assert.equal(
      verifyApprovalHash(hash, { ...BASE_INPUT, scheduledAtUtc: "2026-12-07T17:00:00Z" }),
      false,
    );
  });

  it("rejects malformed hashes or incomplete inputs cleanly", () => {
    assert.equal(verifyApprovalHash("not-a-hex-hash", BASE_INPUT), false);
    assert.throws(() => canonicalizeApprovalPayload({ ...BASE_INPUT, accounts: [] }));
    assert.throws(() => canonicalizeApprovalPayload({ ...BASE_INPUT, mediaHash: "" }));
  });
});
