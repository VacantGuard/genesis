export const SLOT_FORMATS = Object.freeze({
  1: "video",
  2: "graphic",
  3: "graphic",
  4: "video",
  5: "graphic",
});

export const ALLOWED_CATEGORIES = new Set(["education", "product", "promotion"]);
export const ALLOWED_FORMATS = new Set(["video", "graphic"]);

const ISO_LOCAL_RE = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?$/;
const HASHTAG_RE = /^#?[A-Za-z0-9_]{2,50}$/;

function isValidLocalIso(value) {
  if (typeof value !== "string") return false;
  const match = ISO_LOCAL_RE.exec(value.trim());
  if (!match) return false;
  const [, y, m, d, hh, mm, ss = "00"] = match.map(Number);
  if (m < 1 || m > 12 || d < 1 || d > 31 || hh > 23 || mm > 59 || ss > 59) {
    return false;
  }
  const check = new Date(Date.UTC(y, m - 1, d, hh, mm, ss));
  return (
    check.getUTCFullYear() === y &&
    check.getUTCMonth() === m - 1 &&
    check.getUTCDate() === d
  );
}

function countWords(text) {
  return text.trim().split(/\s+/).filter(Boolean).length;
}

function isNonEmptyString(value) {
  return typeof value === "string" && value.trim().length > 0;
}

export function validateAgentItem(item, index, options = {}) {
  const errors = [];
  const prefix = `items[${index}]`;

  if (!item || typeof item !== "object" || Array.isArray(item)) {
    return [`${prefix}: must be an object`];
  }

  const {
    allowedClaimSources = null,
    enforceSlotFormat = true,
    maxCaptionLength = 2200,
    maxHashtags = 10,
    minScriptWords = 35,
    maxScriptWords = 130,
  } = options;

  if (!Number.isInteger(item.slot) || item.slot < 1 || item.slot > 5) {
    errors.push(`${prefix}.slot: must be an integer between 1 and 5`);
  }

  if (!ALLOWED_FORMATS.has(item.format)) {
    errors.push(`${prefix}.format: must be "video" or "graphic"`);
  } else if (
    enforceSlotFormat &&
    Number.isInteger(item.slot) &&
    SLOT_FORMATS[item.slot] &&
    SLOT_FORMATS[item.slot] !== item.format
  ) {
    errors.push(
      `${prefix}.format: slot ${item.slot} requires "${SLOT_FORMATS[item.slot]}", got "${item.format}"`,
    );
  }

  if (!isNonEmptyString(item.topic) || item.topic.trim().length > 160) {
    errors.push(`${prefix}.topic: required string (1-160 chars)`);
  }

  if (!ALLOWED_CATEGORIES.has(item.category)) {
    errors.push(`${prefix}.category: must be "education", "product", or "promotion"`);
  }

  if (!isNonEmptyString(item.hook) || item.hook.trim().length > 220) {
    errors.push(`${prefix}.hook: required string (1-220 chars)`);
  }

  if (item.format === "video") {
    if (!isNonEmptyString(item.script)) {
      errors.push(`${prefix}.script: required for video items`);
    } else {
      const words = countWords(item.script);
      if (words < minScriptWords || words > maxScriptWords) {
        errors.push(
          `${prefix}.script: must be ${minScriptWords}-${maxScriptWords} words (~20-40s spoken), got ${words}`,
        );
      }
    }
    if (isNonEmptyString(item.image_prompt)) {
      errors.push(`${prefix}.image_prompt: must be null or empty for video items`);
    }
  } else if (item.format === "graphic") {
    if (!isNonEmptyString(item.image_prompt) || item.image_prompt.trim().length < 20 || item.image_prompt.trim().length > 2000) {
      errors.push(`${prefix}.image_prompt: required for graphic items (20-2000 chars)`);
    }
    if (isNonEmptyString(item.script)) {
      errors.push(`${prefix}.script: must be null or empty for graphic items`);
    }
  }

  if (!isNonEmptyString(item.facebook_caption) || item.facebook_caption.trim().length > maxCaptionLength) {
    errors.push(`${prefix}.facebook_caption: required string (1-${maxCaptionLength} chars)`);
  }

  if (!isNonEmptyString(item.instagram_caption) || item.instagram_caption.trim().length > maxCaptionLength) {
    errors.push(`${prefix}.instagram_caption: required string (1-${maxCaptionLength} chars)`);
  }

  if (!Array.isArray(item.hashtags) || item.hashtags.length === 0 || item.hashtags.length > maxHashtags) {
    errors.push(`${prefix}.hashtags: must be an array of 1-${maxHashtags} tags`);
  } else {
    for (const tag of item.hashtags) {
      if (typeof tag !== "string" || !HASHTAG_RE.test(tag.trim())) {
        errors.push(`${prefix}.hashtags: invalid hashtag "${String(tag)}"`);
      }
    }
  }

  if (!isNonEmptyString(item.cta) || item.cta.trim().length > 240) {
    errors.push(`${prefix}.cta: required string (1-240 chars)`);
  }

  if (!Array.isArray(item.claim_sources) || item.claim_sources.length === 0) {
    errors.push(`${prefix}.claim_sources: must be a non-empty array of approved IDs or URLs`);
  } else {
    const allowedSet = allowedClaimSources ? new Set(allowedClaimSources) : null;
    for (const source of item.claim_sources) {
      if (!isNonEmptyString(source)) {
        errors.push(`${prefix}.claim_sources: entries must be non-empty strings`);
      } else if (allowedSet && !allowedSet.has(source.trim())) {
        errors.push(`${prefix}.claim_sources: unapproved claim source "${source.trim()}"`);
      }
    }
  }

  if (!isValidLocalIso(item.scheduled_local)) {
    errors.push(`${prefix}.scheduled_local: must be a valid ISO local datetime (YYYY-MM-DDTHH:mm[:ss])`);
  }

  return errors;
}

export function validateAgentOutput(payload, options = {}) {
  const errors = [];
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return { valid: false, errors: ["root: output must be a JSON object"], items: [] };
  }
  if (!Array.isArray(payload.items) || payload.items.length === 0) {
    return { valid: false, errors: ["items: must be a non-empty array"], items: [] };
  }

  const seenSlots = new Set();
  for (let i = 0; i < payload.items.length; i += 1) {
    const item = payload.items[i];
    errors.push(...validateAgentItem(item, i, options));
    if (Number.isInteger(item?.slot)) {
      if (seenSlots.has(item.slot)) {
        errors.push(`items[${i}].slot: duplicate slot ${item.slot}`);
      }
      seenSlots.add(item.slot);
    }
  }

  if (Array.isArray(options.expectedSlots) && options.expectedSlots.length > 0) {
    const expected = new Set(options.expectedSlots);
    for (const slot of expected) {
      if (!seenSlots.has(slot)) {
        errors.push(`items: missing requested slot ${slot}`);
      }
    }
    for (const slot of seenSlots) {
      if (!expected.has(slot)) {
        errors.push(`items: unexpected slot ${slot} (requested: ${[...expected].join(", ")})`);
      }
    }
  }

  return {
    valid: errors.length === 0,
    errors,
    items: errors.length === 0 ? payload.items : [],
  };
}

export function formatValidationFeedback(errors) {
  if (!Array.isArray(errors) || errors.length === 0) return "";
  return [
    "Your previous JSON output failed validation. Fix every issue below and return valid JSON matching the schema:",
    ...errors.map((err, i) => `${i + 1}. ${err}`),
  ].join("\n");
}
