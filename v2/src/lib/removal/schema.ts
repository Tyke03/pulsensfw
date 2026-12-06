/**
 * Content-removal request contracts (pure validation, no framework).
 *
 * Three intake tracks (see Shared/pulsensfw/proposals/accounts-and-removal-brief.md §2.2):
 * - copyright: 17 U.S.C. § 512(c)(3)(A) six-element notice
 * - performer: TAKE IT DOWN Act Sec. 3(a)(1)(B) four-field notice
 * - brand: attribution / Tier 2 media / listing requests (no legal formality)
 *
 * Parses the flat string map a form posts. Never throws: callers branch on
 * the result. Storage stays minimal — only the validated fields below are
 * ever persisted.
 */

export type RemovalTrack = 'copyright' | 'performer' | 'brand';

export type BrandAction = 'remove-image' | 'update-credit' | 'remove-listing';

export type PerformerRelationship = 'depicted' | 'representative';

type BaseFields = {
  track: RemovalTrack;
  siteUrls: string[];
  contactName: string;
  contactEmail: string;
};

export type CopyrightRequest = BaseFields & {
  track: 'copyright';
  workDescription: string;
  claimantOrg: string;
  address: string;
  phone: string;
  goodFaith: true;
  accuracyUnderPerjury: true;
  signature: string;
};

export type PerformerRequest = BaseFields & {
  track: 'performer';
  mediaDescription: string;
  relationship: PerformerRelationship;
  statement: string;
  signature: string;
};

export type BrandRequest = BaseFields & {
  track: 'brand';
  action: BrandAction;
  reason: string;
};

export type RemovalRequest = CopyrightRequest | PerformerRequest | BrandRequest;

export type ParseFailure = { ok: false; error: string };

export type ParseSuccess = { ok: true; value: RemovalRequest };

export type ParseResult = ParseSuccess | ParseFailure;

const TRACKS: RemovalTrack[] = ['copyright', 'performer', 'brand'];
const BRAND_ACTIONS: BrandAction[] = ['remove-image', 'update-credit', 'remove-listing'];
const RELATIONSHIPS: PerformerRelationship[] = ['depicted', 'representative'];

const MAX_URLS = 10;
const MAX_URL_LENGTH = 400;
const MAX_NAME = 200;
const MAX_ORG = 200;
const MAX_ADDRESS = 500;
const MAX_PHONE = 40;
const MAX_EMAIL = 254;
const MAX_TEXT = 2000;
const MAX_SHORT_TEXT = 1000;
const MAX_SIGNATURE = 200;

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export const TRACK_LABELS: Record<RemovalTrack, string> = {
  copyright: 'Copyright / DMCA',
  performer: 'Performer / NCII / Privacy',
  brand: 'Brand / Attribution / Media',
};

function field(fields: Record<string, string>, name: string): string {
  return (fields[name] ?? '').trim();
}

function checkbox(fields: Record<string, string>, name: string): boolean {
  return ['on', 'true', '1'].includes(field(fields, name).toLowerCase());
}

function parseUrls(raw: string): string[] | null {
  const urls = raw
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
  if (urls.length === 0 || urls.length > MAX_URLS) return null;
  if (urls.some((url) => url.length > MAX_URL_LENGTH)) return null;
  return urls;
}

function signed(fields: Record<string, string>, name: string, max: number): string | null {
  const value = field(fields, name);
  if (!value || value.length > max) return null;
  return value;
}

/** Typed electronic signature: the signer's full name, matching the contact name. */
function signatureMatches(value: string, contactName: string): boolean {
  return value.trim().toLowerCase() === contactName.trim().toLowerCase();
}

function parseCopyright(fields: Record<string, string>, urls: string[], contactName: string, email: string): ParseResult {
  const workDescription = field(fields, 'work_description');
  const address = field(fields, 'address');
  const phone = field(fields, 'phone');
  const signature = signed(fields, 'signature', MAX_SIGNATURE);
  const goodFaith = checkbox(fields, 'good_faith');
  const accuracy = checkbox(fields, 'accuracy_under_perjury');
  if (!workDescription || workDescription.length > MAX_TEXT) return { ok: false, error: 'Describe the copyrighted work (max 2000 characters).' };
  if (!address || address.length > MAX_ADDRESS) return { ok: false, error: 'Add a claimant address (max 500 characters).' };
  if (!phone || phone.length > MAX_PHONE) return { ok: false, error: 'Add a claimant phone number.' };
  if (!signature) return { ok: false, error: 'Add a typed electronic signature (your full name).' };
  if (!signatureMatches(signature, contactName)) return { ok: false, error: 'The signature must match the claimant name above.' };
  if (!goodFaith) return { ok: false, error: 'Confirm the good-faith belief statement.' };
  if (!accuracy) return { ok: false, error: 'Confirm the accuracy statement made under penalty of perjury.' };
  return {
    ok: true,
    value: {
      track: 'copyright',
      siteUrls: urls,
      contactName,
      contactEmail: email,
      workDescription,
      claimantOrg: field(fields, 'claimant_org').slice(0, MAX_ORG),
      address,
      phone,
      goodFaith: true,
      accuracyUnderPerjury: true,
      signature,
    },
  };
}

function parsePerformer(fields: Record<string, string>, urls: string[], contactName: string, email: string): ParseResult {
  const mediaDescription = field(fields, 'media_description');
  const relationship = field(fields, 'relationship') as PerformerRelationship;
  const statement = field(fields, 'statement');
  const signature = signed(fields, 'signature', MAX_SIGNATURE);
  if (!mediaDescription || mediaDescription.length > MAX_TEXT) return { ok: false, error: 'Describe the media on the page (max 2000 characters).' };
  if (!RELATIONSHIPS.includes(relationship)) return { ok: false, error: 'Say whether you are the depicted person or an authorized representative.' };
  if (!statement || statement.length > MAX_TEXT) return { ok: false, error: 'Add a brief statement (max 2000 characters).' };
  if (!signature) return { ok: false, error: 'Add a typed electronic signature (your full name).' };
  if (!signatureMatches(signature, contactName)) return { ok: false, error: 'The signature must match the name above.' };
  return {
    ok: true,
    value: {
      track: 'performer',
      siteUrls: urls,
      contactName,
      contactEmail: email,
      mediaDescription,
      relationship,
      statement,
      signature,
    },
  };
}

function parseBrand(fields: Record<string, string>, urls: string[], contactName: string, email: string): ParseResult {
  const action = field(fields, 'action') as BrandAction;
  const reason = field(fields, 'reason');
  if (!BRAND_ACTIONS.includes(action)) return { ok: false, error: 'Pick the requested action.' };
  if (!reason || reason.length > MAX_SHORT_TEXT) return { ok: false, error: 'Add a brief reason (max 1000 characters).' };
  return {
    ok: true,
    value: {
      track: 'brand',
      siteUrls: urls,
      contactName,
      contactEmail: email,
      action,
      reason,
    },
  };
}

/**
 * Validate a submitted field map. `fields` holds plain trimmed-able strings
 * (form data, JSON body). Returns the first blocking error in statutory
 * field order so the page can show one clear message.
 */
export function parseRemovalRequest(fields: Record<string, string>): ParseResult {
  const track = field(fields, 'track') as RemovalTrack;
  if (!TRACKS.includes(track)) return { ok: false, error: 'Pick a request track.' };

  const contactName = field(fields, 'contact_name');
  if (!contactName || contactName.length > MAX_NAME) return { ok: false, error: 'Add a contact name (max 200 characters).' };
  const email = field(fields, 'contact_email').toLowerCase();
  if (!email || email.length > MAX_EMAIL || !EMAIL_RE.test(email)) return { ok: false, error: 'Add a valid contact email.' };

  const urls = parseUrls(field(fields, 'site_urls'));
  if (!urls) return { ok: false, error: `List 1–${MAX_URLS} PulseNSFW URLs, one per line (each up to ${MAX_URL_LENGTH} characters).` };

  if (track === 'copyright') return parseCopyright(fields, urls, contactName, email);
  if (track === 'performer') return parsePerformer(fields, urls, contactName, email);
  return parseBrand(fields, urls, contactName, email);
}

/** The row shape the endpoint inserts through the service-role client. */
export type RemovalRow = {
  ticket_id: string;
  track: RemovalTrack;
  contact_name: string;
  contact_email: string;
  site_urls: string[];
  payload: Record<string, unknown>;
};

export function toRow(value: RemovalRequest, ticketId: string): RemovalRow {
  const { siteUrls, contactName, contactEmail, ...rest } = value;
  return {
    ticket_id: ticketId,
    track: value.track,
    contact_name: contactName,
    contact_email: contactEmail,
    site_urls: siteUrls,
    payload: { ...rest, site_urls: siteUrls },
  };
}
