// Security & privacy sanitizer for upstream Shutter API / keyper error strings.
// Guarantees raw internal/private IPv4/IPv6 addresses and dial tcp hosts are NEVER stored or exposed.

const DIAL_TCP_HOST_REGEX =
  /\b(dial\s+(?:tcp|udp)[46]?\s+)(\[?[a-zA-Z0-9._:-]+\]?:\d+)/gi;

const PRIVATE_IPV4_REGEX =
  /\b(?:10\.\d{1,3}\.\d{1,3}\.\d{1,3}|172\.(?:1[6-9]|2\d|3[01])\.\d{1,3}\.\d{1,3}|192\.168\.\d{1,3}\.\d{1,3}|127\.\d{1,3}\.\d{1,3}\.\d{1,3}|100\.(?:6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.\d{1,3}\.\d{1,3}|169\.254\.\d{1,3}\.\d{1,3})(?::\d{1,5})?\b/g;

// Also redact any raw IPv4:port in network connection errors (e.g. "connect 203.0.113.10:3000")
const NETWORK_IPV4_PORT_REGEX = /\b(?:\d{1,3}\.){3}\d{1,3}:\d{1,5}\b/g;

const PRIVATE_IPV6_REGEX =
  /(?<![a-zA-Z0-9_])(?:\[(?:::1|(?:fd[0-9a-f]{2}|fc[0-9a-f]{2}|fe80):[0-9a-f:]+)\](?::\d{1,5})?|(?:::1|(?:fd[0-9a-f]{2}|fc[0-9a-f]{2}|fe80):[0-9a-f:]{2,}))/gi;

const HTML_DOC_REGEX = /<!doctype\s+html|<html[\s>]/i;

const MAX_SANITIZED_LEN = 400;
const CSV_FORMULA_PREFIX_REGEX = /^(?:[\t\r]|[\t\r ]*[=+\-@])/;

export function redactNetworkIdentifiers(input: string): string {
  return input
    .replace(DIAL_TCP_HOST_REGEX, '$1[redacted-endpoint]')
    .replace(PRIVATE_IPV4_REGEX, '[redacted-private-ip]')
    .replace(NETWORK_IPV4_PORT_REGEX, '[redacted-ip-port]')
    .replace(PRIVATE_IPV6_REGEX, '[redacted-ipv6]');
}

export function sanitizeErrorText(input: string | null | undefined): string | null {
  if (input == null) return null;
  const trimmed = String(input).trim();
  if (!trimmed) return null;

  // Collapse raw upstream HTML error pages (e.g. nginx/Cloudflare 502/504)
  if (HTML_DOC_REGEX.test(trimmed)) {
    const titleMatch = trimmed.match(/<title[^>]*>([^<]{1,120})<\/title>/i);
    const title = titleMatch?.[1]?.replace(/\s+/g, ' ').trim();
    return title
      ? `Upstream HTML error page: ${title}`
      : 'Upstream HTML error page (body redacted)';
  }

  let out = redactNetworkIdentifiers(trimmed).replace(/\s+/g, ' ').trim();

  if (out.length > MAX_SANITIZED_LEN) {
    out = out.slice(0, MAX_SANITIZED_LEN - 3) + '...';
  }
  return out;
}

/**
 * RFC 4180 CSV cell formatter with private-IP redaction and OWASP CSV formula-injection guard.
 * Neutralizes strings beginning with =, +, -, @, TAB, or CR so spreadsheet apps never evaluate formulas.
 */
export function csvSafeCell(value: string | number | boolean | null | undefined): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'number') {
    return Number.isFinite(value) ? String(value) : '';
  }
  if (typeof value === 'boolean') {
    return value ? 'true' : 'false';
  }

  let out = redactNetworkIdentifiers(String(value)).replace(/\r\n|\r|\n/g, ' ');
  if (CSV_FORMULA_PREFIX_REGEX.test(out)) {
    out = `'${out}`;
  }
  if (out.includes(',') || out.includes('"') || out.includes('\r') || out.includes('\n')) {
    return `"${out.replace(/"/g, '""')}"`;
  }
  return out;
}
