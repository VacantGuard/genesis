import crypto from "node:crypto";

function normalizeAccounts(accounts) {
  if (!Array.isArray(accounts) || accounts.length === 0) {
    throw new Error("Approval hash requires at least one destination account.");
  }
  return [...accounts]
    .map((entry) => {
      const platform = String(entry?.platform ?? "").trim().toLowerCase();
      const accountId = String(entry?.accountId ?? entry?.account_id ?? "").trim();
      if (!platform || !accountId) {
        throw new Error("Each destination account requires platform and accountId.");
      }
      return { platform, accountId };
    })
    .sort((a, b) =>
      a.platform === b.platform
        ? a.accountId.localeCompare(b.accountId)
        : a.platform.localeCompare(b.platform),
    );
}

export function canonicalizeApprovalPayload(input) {
  const facebookCaption = String(input?.facebookCaption ?? "").trim();
  const instagramCaption = String(input?.instagramCaption ?? "").trim();
  const mediaHash = String(input?.mediaHash ?? "").trim().toLowerCase();
  const scheduledMs = Date.parse(String(input?.scheduledAtUtc ?? ""));

  if (!facebookCaption || !instagramCaption) {
    throw new Error("Approval hash requires non-empty facebookCaption and instagramCaption.");
  }
  if (!mediaHash) {
    throw new Error("Approval hash requires mediaHash.");
  }
  if (Number.isNaN(scheduledMs)) {
    throw new Error("Approval hash requires a valid scheduledAtUtc timestamp.");
  }

  return JSON.stringify({
    v: 1,
    facebookCaption,
    instagramCaption,
    mediaHash,
    accounts: normalizeAccounts(input.accounts),
    scheduledAtUtc: new Date(scheduledMs).toISOString(),
  });
}

export function computeApprovalHash(input) {
  const canonical = canonicalizeApprovalPayload(input);
  return crypto.createHash("sha256").update(canonical, "utf8").digest("hex");
}

export function verifyApprovalHash(expectedHash, input) {
  if (typeof expectedHash !== "string" || expectedHash.length !== 64) {
    return false;
  }
  let actualHash;
  try {
    actualHash = computeApprovalHash(input);
  } catch {
    return false;
  }
  const a = Buffer.from(expectedHash.toLowerCase(), "utf8");
  const b = Buffer.from(actualHash, "utf8");
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
