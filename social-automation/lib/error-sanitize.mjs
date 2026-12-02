const SECRET_PATTERNS = [
  { re: /(Bearer\s+)[A-Za-z0-9._~+/=-]{8,}/gi, replacement: "$1[REDACTED]" },
  { re: /\b(xox[baprs]-[A-Za-z0-9-]{8,})/gi, replacement: "[REDACTED_SLACK_TOKEN]" },
  { re: /\b(sk-[A-Za-z0-9_-]{12,})/gi, replacement: "[REDACTED_API_KEY]" },
  { re: /\b(vercel_blob_rw_[A-Za-z0-9_-]+)/gi, replacement: "[REDACTED_BLOB_TOKEN]" },
  {
    re: /((?:x-api-key|x-mc-auth|authorization|signing_secret|userToken|token)\s*[:=]\s*["']?)([^\s"',&}]+)/gi,
    replacement: "$1[REDACTED]",
  },
];

export function sanitizeErrorMessage(input, maxLength = 500) {
  let text = String(input ?? "Unknown workflow error");
  for (const { re, replacement } of SECRET_PATTERNS) {
    text = text.replace(re, replacement);
  }
  text = text.replace(/\s+/g, " ").trim();
  if (text.length > maxLength) {
    return `${text.slice(0, maxLength - 3)}...`;
  }
  return text;
}
