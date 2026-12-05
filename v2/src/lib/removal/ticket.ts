/**
 * Ticket ids for content-removal requests: on-screen only, no email needed.
 * Format `CR-` + 8 unambiguous base32 characters (Crockford alphabet,
 * no I/L/O/U), random via crypto.getRandomValues — available on Cloudflare
 * Workers and Node >= 19.
 */

const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
const TICKET_LENGTH = 8;
const TICKET_RE = /^CR-[0-9A-HJKMNP-TV-Z]{8}$/;

export function newTicketId(randomBytes: Uint8Array = randomEight()): string {
  let id = '';
  for (const byte of randomBytes) id += ALPHABET[byte % ALPHABET.length];
  return `CR-${id}`;
}

function randomEight(): Uint8Array {
  const bytes = new Uint8Array(TICKET_LENGTH);
  crypto.getRandomValues(bytes);
  return bytes;
}

export function isTicketId(value: string | null): boolean {
  return value !== null && TICKET_RE.test(value);
}
