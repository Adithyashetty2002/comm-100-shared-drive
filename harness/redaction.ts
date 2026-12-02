const SENSITIVE_HEADER_KEYS = new Set([
  "authorization",
  "proxy-authorization",
  "cookie",
  "set-cookie",
  "x-api-key",
  "x-auth-token",
  "x-comm100-signature",
  "x-comm100-token",
  "comm100_verification_token",
  "cf-connecting-ip",
  "x-forwarded-for",
  "x-real-ip"
]);

const SENSITIVE_BODY_KEYS = new Set([
  "password",
  "secret",
  "token",
  "apikey",
  "api_key",
  "authorization",
  "cookie",
  "cookies",
  "comm100_verification_token",
  "database_url",
  "shared_drive_password"
]);

const IPV4_REGEX = /\b(?:(?:25[0-5]|2[0-4]\d|[01]?\d\d?)\.){3}(?:25[0-5]|2[0-4]\d|[01]?\d\d?)\b/g;
const EMAIL_REGEX = /\b([a-zA-Z0-9._%+-]+)@([a-zA-Z0-9.-]+\.[a-zA-Z]{2,})\b/g;
const BEARER_REGEX = /\b(Bearer\s+)[A-Za-z0-9._\-+/=]+\b/gi;

export interface RedactionContext {
  applied: Set<string>;
}

export function createRedactionContext(): RedactionContext {
  return { applied: new Set<string>() };
}

export function redactString(input: string, ctx: RedactionContext): string {
  let out = input;

  const afterBearer = out.replace(BEARER_REGEX, "$1[REDACTED_TOKEN]");
  if (afterBearer !== out) {
    ctx.applied.add("bearer_token");
    out = afterBearer;
  }

  const afterIp = out.replace(IPV4_REGEX, (ip, offset: number, fullStr: string) => {
    if (ip === "127.0.0.1" || ip === "0.0.0.0") return ip;
    const prefix = fullStr.slice(Math.max(0, offset - 20), offset);
    if (/(?:Chrome|Chromium|Edg|Firefox|Safari|Version)\/$/i.test(prefix)) return ip;
    ctx.applied.add("ip_address");
    return "[REDACTED_IP]";
  });
  out = afterIp;

  const afterEmail = out.replace(EMAIL_REGEX, (full, local: string, domain: string) => {
    if (domain.toLowerCase().endsWith(".test")) {
      return full;
    }
    ctx.applied.add("non_test_email");
    const maskedLocal = local.length <= 2 ? "***" : `${local[0]}***${local[local.length - 1]}`;
    return `${maskedLocal}@${domain}`;
  });
  out = afterEmail;

  return out;
}

export function redactHeaders(
  headers: Record<string, string | string[] | undefined>,
  ctx: RedactionContext
): Record<string, string> {
  const result: Record<string, string> = {};
  for (const [rawKey, rawVal] of Object.entries(headers || {})) {
    const lower = rawKey.toLowerCase();
    const valStr = Array.isArray(rawVal) ? rawVal.join(", ") : String(rawVal ?? "");
    if (SENSITIVE_HEADER_KEYS.has(lower)) {
      ctx.applied.add(`header:${lower}`);
      result[rawKey] = "[REDACTED]";
    } else {
      result[rawKey] = redactString(valStr, ctx);
    }
  }
  return result;
}

export function redactUnknown(value: unknown, ctx: RedactionContext, depth = 0): unknown {
  if (value === null || value === undefined) return value;
  if (depth > 8) return "[TRUNCATED_DEPTH]";
  if (typeof value === "string") return redactString(value, ctx);
  if (typeof value === "number" || typeof value === "boolean") return value;
  if (Array.isArray(value)) {
    return value.map((item) => redactUnknown(item, ctx, depth + 1));
  }
  if (typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      const lower = k.toLowerCase();
      if (SENSITIVE_BODY_KEYS.has(lower)) {
        ctx.applied.add(`field:${lower}`);
        out[k] = "[REDACTED]";
      } else if (lower === "ip" || lower === "clientip" || lower === "client_ip") {
        ctx.applied.add(`field:${lower}`);
        out[k] = typeof v === "string" && (v === "127.0.0.1" || v === "::1") ? v : "[REDACTED_IP]";
      } else {
        out[k] = redactUnknown(v, ctx, depth + 1);
      }
    }
    return out;
  }
  return String(value);
}

/**
 * Masks email, IP, and token fields in the live browser DOM right before taking a
 * screenshot or saving a trace snapshot, then returns a restore function so assertions
 * and subsequent steps see the real DOM state.
 */
export const DOM_MASK_SCRIPT = `() => {
  const touched = [];
  const emailInput = document.getElementById('requesterEmail');
  if (emailInput && emailInput.value) {
    touched.push({ type: 'value', el: emailInput, prev: emailInput.value });
    emailInput.value = '[MASKED_EMAIL]';
  }
  const badge = document.getElementById('userBadge');
  if (badge && badge.textContent) {
    touched.push({ type: 'text', el: badge, prev: badge.textContent });
    badge.textContent = badge.textContent.replace(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\\.[a-zA-Z]{2,}/g, '[MASKED_EMAIL]');
  }
  const kvValues = document.querySelectorAll('.kv-value, td, .p2-sub, .ai-summary-box');
  kvValues.forEach((el) => {
    const txt = el.textContent || '';
    if (/\\b(?:\\d{1,3}\\.){3}\\d{1,3}\\b/.test(txt) || /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\\.[a-zA-Z]{2,}/.test(txt) || /Bearer\\s+[A-Za-z0-9._-]+/i.test(txt)) {
      touched.push({ type: 'text', el, prev: txt });
      el.textContent = txt
        .replace(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\\.[a-zA-Z]{2,}/g, '[MASKED_EMAIL]')
        .replace(/\\b(?:\\d{1,3}\\.){3}\\d{1,3}\\b/g, '[MASKED_IP]')
        .replace(/Bearer\\s+[A-Za-z0-9._-]+/gi, 'Bearer [MASKED_TOKEN]');
    }
  });
  window.__harnessRestoreMask = () => {
    for (const item of touched) {
      if (item.type === 'value') item.el.value = item.prev;
      else item.el.textContent = item.prev;
    }
  };
  return touched.length;
}`;

export const DOM_UNMASK_SCRIPT = `() => {
  if (typeof window.__harnessRestoreMask === 'function') {
    window.__harnessRestoreMask();
    delete window.__harnessRestoreMask;
  }
}`;
