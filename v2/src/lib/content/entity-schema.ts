import { z } from 'astro/zod';

/**
 * One row per file. The shape is deliberately flat (one JSON object ->
 * one Supabase row) except `pricing`, `image`, and `facts`, which map to
 * JSONB or a child table by `entity_slug`.
 *
 * Files live at src/content/entities/<slug>.json. Slug is the stable key
 * articles use; nothing else in an article may copy these facts.
 */
export const ENTITY_TYPES = ['star', 'site', 'ai_app', 'frontend', 'product', 'game'] as const;
export type EntityType = (typeof ENTITY_TYPES)[number];

export const ENTITY_LICENSES = [
  'press-kit',
  'affiliate-asset',
  'screenshot',
  'own-art',
  'brand-kit',
  'cc-by-4.0',
  'cc-by-sa-4.0',
  'cc-by-3.0',
  'cc-by-sa-3.0',
  'cc-by-sa-2.5',
  'cc-by-2.0',
  'cc-by-sa-2.0',
  'public-domain',
  /** Brent media rule 2026-12-04: tier-2 fallback. Licensed but license UNVERIFIED — ships only when tagged and tracked in Shared/pulsensfw/media/unverified-license-tracker.md for later replacement or removal. */
  'unverified-tracked',
] as const;
export type EntityLicense = (typeof ENTITY_LICENSES)[number];

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD');

export const pricingPlanSchema = z.object({
  name: z.string().min(1),
  price: z.string().min(1).nullable(),
  billing: z.string().min(1).default('month'),
  notes: z.string().default(''),
});
export type PricingPlan = z.infer<typeof pricingPlanSchema>;

export const pricingSchema = z.object({
  model: z.string().min(1).default('Unknown'),
  free_tier: z.string().nullable().default(null),
  from_price: z.string().nullable().default(null),
  currency: z.string().min(1).nullable().default('USD'),
  plans: z.array(pricingPlanSchema).default([]),
  notes: z.string().nullable().default(null),
});
export type Pricing = z.infer<typeof pricingSchema>;

export const entityImageSchema = z.object({
  src: z.string().min(1),
  alt: z.string().min(1),
  source_url: z.string().url(),
  license: z.enum(ENTITY_LICENSES),
  nsfw: z.literal(false),
});
export type EntityImage = z.infer<typeof entityImageSchema>;

export const entityFactSchema = z.object({
  key: z.string().min(1),
  value: z.string().min(1),
  source_url: z.string().url(),
  checked: isoDate,
  /** How the fact was established. Aggregator-only facts can never justify inclusion or rank. */
  evidence_type: z.enum(['first_party', 'community', 'hands_on', 'press', 'aggregator']).optional(),
  notes: z.string().optional(),
});
export type EntityFact = z.infer<typeof entityFactSchema>;

/**
 * R4 award nominations (2026-12-06). Only fact-checked, published-article
 * claims land here. `nominations` is searchable; the separate
 * `nominations_held` list (unsupported tags paused on 22 rows) is intentionally
 * not part of this schema and must never be indexed.
 */
export const nominationSchema = z.object({
  award: z.string().min(1),
  year: z.number().int(),
  category: z.string().min(1),
  status: z.string().min(1).default('nominated'),
});
export type Nomination = z.infer<typeof nominationSchema>;

export const AFFILIATE_STATUSES = [
  'active',
  'paused',
  'needs_search',
  'program_found_signup_queued',
  'no_program',
] as const;
export type AffiliateStatus = (typeof AFFILIATE_STATUSES)[number];

export const MONETIZATION_METHODS = ['affiliate', 'referral', 'creator_program', 'sponsorship', 'none'] as const;
export type MonetizationMethod = (typeof MONETIZATION_METHODS)[number];

export const affiliateInfoSchema = z.object({
  program_name: z.string().min(1),
  network: z.string().min(1),
  commission: z.string().min(1),
  cookie_days: z.number().int().nonnegative().nullable(),
  signup_url: z.string().url(),
  notes: z.string().optional(),
  checked: isoDate,
});
export type AffiliateInfo = z.infer<typeof affiliateInfoSchema>;

export const entityNominationSchema = z.object({
  award: z.string().min(1),
  year: z.number().int().min(2020).max(2100),
  category: z.string().min(1),
  status: z.literal('nominated'),
});
export type EntityNomination = z.infer<typeof entityNominationSchema>;

export const entitySchema = z.object({
  slug: z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'Use a lowercase slug'),
  type: z.enum(ENTITY_TYPES),
  name: z.string().min(1),
  url: z.string().url(),
  affiliate_url: z.string().url().nullable(),
  /** Only `active` entities have their affiliate_url rendered. */
  affiliate_status: z.enum(AFFILIATE_STATUSES).default('needs_search'),
  /** Program details found via research; signup happens outside the site. */
  affiliate: affiliateInfoSchema.optional(),
  monetization_methods: z.array(z.enum(MONETIZATION_METHODS)).default([]),
  summary: z.string().min(1),
  tags: z.array(z.string()).default([]),
  /**
   * Why this entity sits where it sits in a ranked list. Ranking never rests
   * on aggregator evidence alone, and affiliate status never affects it.
   */
  ranking_rationale: z.string().optional(),
  /** True when no X/social handle could be verified — future research agents should re-check. */
  handle_unverified: z.boolean().optional(),
  pricing: pricingSchema,
  platforms: z.array(z.string()).default([]),
  score: z.number().min(0).max(10).nullable(),
  pros: z.array(z.string()).default([]),
  cons: z.array(z.string()).default([]),
  /** null image = category fallback cover. Explicit (NSFW) images of real people are never allowed; SFW portraits need a license, and unverified-licensed images ship only under Brent's 2026-12-04 tier rule with license 'unverified-tracked' + a row in Shared/pulsensfw/media/unverified-license-tracker.md. */
  image: entityImageSchema.nullable(),
  /** Explicit marker for a shipped page with no licensed portrait (Curator stub policy). Only valid with image === null. */
  portrait_note: z.literal('portrait_missing').optional(),
  /** Verified award nominations only (published, fact-checked articles); status is always 'nominated'. */
  nominations: z.array(entityNominationSchema).optional(),
  facts: z.array(entityFactSchema).default([]),
  /** Award nominations (R4). Searchable labels: award, year, category. */
  nominations: z.array(nominationSchema).optional(),
  updated: isoDate,
});
export type Entity = z.infer<typeof entitySchema>;

/** Partial merge payload used by `npm run ingest`. */
export const entityUpdateSchema = entitySchema.partial().extend({
  slug: entitySchema.shape.slug,
  affiliate: affiliateInfoSchema.partial().optional(),
  pricing: pricingSchema.partial().extend({
    plans: z.array(pricingPlanSchema).optional(),
  }).optional(),
  image: entityImageSchema.partial().nullable().optional(),
  facts: z.array(entityFactSchema).optional(),
});
export type EntityUpdate = z.infer<typeof entityUpdateSchema>;
