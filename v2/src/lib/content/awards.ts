import awardsJson from '../../content/awards.json';

/**
 * Awards hub data (in-repo copy of the verified nomination set).
 *
 * Source: Shared/pulsensfw/catalog-packages/2026-12-07-nominations-r5.json.
 * Only `nominations[]` entries are present; `nominations_held[]` is
 * deliberately absent because those tags have no published-article support.
 * `src/lib/content/awards.test.ts` guards the shape and the drift between
 * entity nomination arrays and this hub data.
 */

export type AwardNominee = {
  slug: string;
  name: string;
};

export type AwardCategory = {
  name: string;
  nominees: AwardNominee[];
};

export type AwardHub = {
  slug: string;
  award: string;
  year: number;
  source_articles: string[];
  categories: AwardCategory[];
};

type AwardsFile = {
  generated: string;
  source: string;
  note: string;
  awards: AwardHub[];
};

export const AWARDS = (awardsJson as AwardsFile).awards;

/** The date the hub data was regenerated; rendered on every awards page so the copy cannot go stale. */
export const AWARDS_GENERATED = (awardsJson as AwardsFile).generated;

export function awardSlug(award: string, year: number): string {
  return `${award.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}-${year}`;
}

export function awardHref(award: string, year: number): string {
  return `/awards/${awardSlug(award, year)}`;
}

export function findAward(slug: string): AwardHub | null {
  return AWARDS.find((award) => award.slug === slug) ?? null;
}

export function awardNomineeCount(award: AwardHub): number {
  return award.categories.reduce((total, category) => total + category.nominees.length, 0);
}
