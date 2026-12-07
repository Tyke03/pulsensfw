import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

interface RawFact {
  key?: string;
  value?: string;
}

interface RawEntity {
  slug: string;
  type: 'star' | 'site' | 'ai_app' | 'frontend' | 'product' | 'game';
  name: string;
  url: string;
  portrait_note?: string;
  summary: string;
  tags: string[];
  ranking_rationale?: string;
  pros?: string[];
  cons?: string[];
  pricing?: {
    model?: string;
    free_tier?: string | null;
  };
  image?: {
    src?: string;
    alt?: string;
    source_url?: string;
    license?: string;
    nsfw?: boolean;
  } | null;
  facts?: RawFact[];
  updated: string;
}

const V2_ROOT = fs.existsSync(path.resolve(process.cwd(), 'src/content/entities'))
  ? process.cwd()
  : path.resolve(process.cwd(), 'v2');

const ENTITIES_DIR = path.join(V2_ROOT, 'src/content/entities');
const PUBLIC_DIR = path.join(V2_ROOT, 'public');

const BANNED_STAR_SLUGS = new Set([
  'austin-wolf',
  'traci-lords',
  'alejandra-omana',
  'cara-fawn',
  'indigo-augustine',
  'dayane-callegare',
  'christina-noir',
  'boomer-banks',
  'angel',
  'ron-jeremy',
  'kim-sung-eun',
  'ami-tomite',
  'jorgito-guayaco',
  'thammy-miranda',
  // Cycle 6 Critique #6 & P39/multi-person/SFW purges
  'adajja',
  'brittany-st-jordan',
  'candace-von',
  'chloe-des-lysses',
  'christophe-bier',
  'eva-decastelo',
  'kat-kleevage',
  'lena-juliette',
  'lily-cade',
  'linda-friday',
  'lora-croft',
  'martin-mazza',
  'maurizia-paradiso',
  'michael-vegas',
  'michelle-mcgee',
  'mickey-g',
  'naughty-allie',
  'patrick-collins',
  'rhylee-richards',
  'sabrina-blond',
  'sascha',
  'thierry-schaffauser',
  // Cycle 7 Critique #7 purges
  'linse-kessler',
  'keiji-inafune',
  'chuy-bravo',
  'ivana-knoll',
  'kang-ye-won',
  'lee-tae-im',
  'kang-ye-bin',
  'choi-eun',
  'adrian-bouchet',
  'simona-fusco',
  'kelly-wearstler',
  'bruna-surfistinha',
  'joe-dallesandro',
  'kristine-debell',
  'jeana-keough',
  'jodie-marsh',
  'ozzy-lusth',
  'sara-jean-underwood',
  'shannon-tweed',
  'brande-roderick',
  'kylie-wylde',
  'nikki-nova',
  'nikita-gross',
  'wash-westmoreland',
  // Cycle 8 Critique #8 purges (NSFW/wrong-person/signature/multi-person)
  'victoria-lanz',
  'ron-athey',
  'andrew-blake',
  'billy-dee',
  'alex-taylor',
  'nadia-ali',
  'phil-varone',
  'sibel-kekilli',
  'shelley-lubben',
  'ai-himeno',
  'diamond-monrow',
  'aino-kishi',
  'daniel-weber',
  'jade-laroche',
  'eimi-fukada',
  'miki-sunohara',
  'nanami-kawakami',
  // Cycle 9 Critique #9 purges (multi-person / background-nudity / watermark)
  'sara-jay',
  'rebecca-lord',
  'sienna-west',
  'akari-hoshino',
  'candy-manson',
  'johan-volny',
  'angela-stone',
  'tarra-white',
]);

const BANNED_NON_STAR_SLUGS = new Set([
  'clubseventeen',
  'dohna-dohna',
  'shemalez',
  'riddle-joker',
  'tubsexer',
  'kinkclips',
  'extralunchmoney',
  'mygirlfund',
  'smutcam',
  'gaytube',
  'porndoe-premium',
  // Cycle 8 Critique #8 purges (piracy/slur/teen/duplicates/SFW-only)
  'jav-guru',
  'trannyvideosxxx',
  'ashemaletube',
  'scarleteen',
  'dame-eva',
  'buttplug-intiface-central',
  'payhip',
  'pcgamingwiki',
  'unvale',
  'dr-pinkcake',
  // Cycle 9 Critique #9 purges (ripper/parked/SFW-mainstream)
  'onlygayvideo',
  'porndish',
  'centro-university',
  'queerty',
  'deviantart',
  'dlsite-comipo',
]);

const OFFENDER_TEXT_RE = /\b(?:convicted|sex offender|csam|child sexual|pedophil|traffick|homicide|murder)\b/i;
const BAD_WAVE6_FILE_RE = /(?:_and_|(?<!on_set)_with_|unknown_|pasties|topless|nude|naked|thong|nipple|mugshot|mural|sign\.|sign_|signature|autograph|署名)/i;
const SIGNATURE_ANY_WAVE_RE = /(?:_sign\.|sign_|signature|autograph|%e7%bd%b2%e5%90%8d|署名)/i;
const RISKY_BRAND_PHRASE_RE = /\b(?:teenfidelity|college-age|young-adult)\b/i;

function loadAllEntities(): Array<{ file: string; entity: RawEntity }> {
  const files = fs.readdirSync(ENTITIES_DIR).filter((f) => f.endsWith('.json')).sort();
  return files.map((file) => ({
    file,
    entity: JSON.parse(fs.readFileSync(path.join(ENTITIES_DIR, file), 'utf8')) as RawEntity,
  }));
}

function getFactValue(entity: RawEntity, ...keys: string[]): string | undefined {
  const want = new Set(keys.map((k) => k.toLowerCase()));
  return entity.facts?.find((f) => f.key && want.has(f.key.toLowerCase()))?.value;
}

function parseYear(val: string | undefined): number | null {
  if (!val) return null;
  const m = /(19\d\d|20\d\d)/.exec(val);
  return m ? Number(m[1]) : null;
}

const MONTHS = [
  'january',
  'february',
  'march',
  'april',
  'may',
  'june',
  'july',
  'august',
  'september',
  'october',
  'november',
  'december',
];

/**
 * Parse a Born fact into a date. Accepts "January 11, 1996", "Jan 10 2005",
 * "1996-01-11", "December 2008" and a bare year.
 *
 * DEC-20261207-02: an incomplete date resolves to the LAST day it could be
 * (end of month, or end of year), never earlier, so uncertainty can only age
 * the person, never flatter them.
 */
function parseBirthDate(val: string | undefined): Date | null {
  if (!val) return null;
  const iso = /(19\d\d|20\d\d)-(\d\d)-(\d\d)/.exec(val);
  if (iso) return new Date(Date.UTC(Number(iso[1]), Number(iso[2]) - 1, Number(iso[3])));
  const year = parseYear(val);
  if (year === null) return null;
  const lower = val.toLowerCase();
  const month = MONTHS.findIndex((name) => lower.includes(name) || lower.includes(name.slice(0, 3) + ' '));
  const day = /\b(\d{1,2})\b(?!\d)/.exec(val.replace(String(year), ''));
  if (month === -1) return lastDayOfYear(year);
  if (!day) return lastDayOfMonth(year, month);
  return new Date(Date.UTC(year, month, Number(day[1])));
}

function lastDayOfMonth(year: number, monthIndex: number): Date {
  return new Date(Date.UTC(year, monthIndex + 1, 0));
}

function lastDayOfYear(year: number): Date {
  return new Date(Date.UTC(year, 11, 31));
}

function careerStartYear(value: string | undefined): number | null {
  if (!value) return null;
  // The 4d4e523 relabel turned ranged facts from "Active YYYY-YYYY" into
  // "Credits YYYY-YYYY". Both are career-start claims, so both must be examined;
  // matching only "Active" left this line of defence dead for the relabelled rows.
  const m = /(?:Active|Credits)\s+(19\d\d|20\d\d)/.exec(value);
  return m ? Number(m[1]) : null;
}

/** The under-18 guard applied to a career-start fact, shared by the tree test and its unit test. */
function assertAdulthoodAtCareerStart(slug: string, bornYear: number, careerFact: string | undefined): void {
  const start = careerStartYear(careerFact);
  if (start === null) return;
  assert.ok(
    start - bornYear >= 18,
    `Star ${slug} career start ${start} minus birth year ${bornYear} < 18`,
  );
}

function ageOn(born: Date, on: Date): number {
  let age = on.getUTCFullYear() - born.getUTCFullYear();
  const beforeBirthday =
    on.getUTCMonth() < born.getUTCMonth() ||
    (on.getUTCMonth() === born.getUTCMonth() && on.getUTCDate() < born.getUTCDate());
  if (beforeBirthday) age -= 1;
  return age;
}

/**
 * DEC-20261207-02: a star with no Born fact may pass the adulthood gate only
 * when registered by slug, with a reason, in the born-omissions registry. The
 * registry lives in the repo beside the content it governs, so the suite does
 * not depend on a file outside version control. Shared/pulsensfw/catalog/
 * born-omissions.json points here and holds no second copy.
 */
const BORN_OMISSIONS_PATH =
  process.env.PULSE_BORN_OMISSIONS ?? path.join(V2_ROOT, 'src', 'content', 'born-omissions.json');

if (!fs.existsSync(BORN_OMISSIONS_PATH)) {
  throw new Error(
    `born-omissions registry is missing at ${BORN_OMISSIONS_PATH} - the Born gate cannot admit an entity without it (DEC-20261207-02)`,
  );
}

const BORN_OMISSIONS = (() => {
  const raw = JSON.parse(fs.readFileSync(BORN_OMISSIONS_PATH, 'utf8')) as
    | { omissions?: Array<{ slug?: string }> }
    | Array<{ slug?: string }>;
  const rows = Array.isArray(raw) ? raw : (raw.omissions ?? []);
  return new Set(rows.map((row) => row.slug).filter((slug): slug is string => Boolean(slug)));
})();

/** The day the gate is evaluated; a published page must clear 18 by this date. */
const PUBLISH_DATE = new Date();

function canonicalCommonsFile(sourceUrl: string): string | null {
  const idx = sourceUrl.toLowerCase().indexOf('file:');
  if (idx === -1) return null;
  const raw = sourceUrl.slice(idx + 5).split(/[?#]/)[0];
  try {
    return decodeURIComponent(raw).replace(/\s+/g, '_').toLowerCase();
  } catch {
    return raw.replace(/\s+/g, '_').toLowerCase();
  }
}

test('catalog has unique slugs matching filenames and valid on-disk SFW images', () => {
  const rows = loadAllEntities();
  assert.ok(rows.length >= 2000, `Expected at least 2000 catalog entities, found ${rows.length}`);

  const seenSlugs = new Set<string>();
  for (const { file, entity } of rows) {
    assert.equal(file, `${entity.slug}.json`, `Filename ${file} must match slug ${entity.slug}`);
    assert.ok(!seenSlugs.has(entity.slug), `Duplicate slug found: ${entity.slug}`);
    seenSlugs.add(entity.slug);
    assert.ok(!BANNED_NON_STAR_SLUGS.has(entity.slug), `Banned non-star slug must not exist: ${entity.slug}`);

    if (entity.type === 'star') {
      if (entity.portrait_note === 'portrait_missing') {
        assert.equal(entity.image, null, `Star ${entity.slug} is flagged portrait_missing and must not also carry an image`);
      } else {
        assert.ok(entity.image?.src, `Star ${entity.slug} must have a non-empty image.src`);
      }
    }

    if (entity.image?.src) {
      assert.equal(entity.image.nsfw, false, `Entity ${entity.slug} image must remain SFW`);
      const imgPath = path.join(PUBLIC_DIR, entity.image.src.replace(/^\/+/, ''));
      assert.ok(fs.existsSync(imgPath), `Missing image asset on disk for ${entity.slug}: ${entity.image.src}`);
      assert.ok(fs.statSync(imgPath).size > 500, `Empty/corrupt image asset for ${entity.slug}: ${entity.image.src}`);
    }
  }
});

test('stars pass CSAM/offender exclusion, adulthood compliance, and unique Commons portrait rules', () => {
  const rows = loadAllEntities().filter((r) => r.entity.type === 'star');
  const commonsFiles = new Map<string, string>();
  const normalizedNames = new Map<string, string>();

  for (const { entity } of rows) {
    assert.ok(!BANNED_STAR_SLUGS.has(entity.slug), `Banned star slug must not exist: ${entity.slug}`);
    assert.ok(
      !OFFENDER_TEXT_RE.test(`${entity.name} ${entity.summary}`),
      `Star ${entity.slug} summary failed offender keyword exclusion`,
    );

    const normName = entity.name.toLowerCase().replace(/[^a-z0-9]/g, '');
    if (normName.length >= 4) {
      assert.ok(
        !normalizedNames.has(normName),
        `Duplicate normalized star name "${entity.name}" (${entity.slug} conflicts with ${normalizedNames.get(normName)})`,
      );
      normalizedNames.set(normName, entity.slug);
    }

    const bornRaw = getFactValue(entity, 'Born', 'Birth year', 'DOB');
    const bornDate = parseBirthDate(bornRaw);
    const bornYear = bornDate ? bornDate.getUTCFullYear() : null;
    if (bornRaw !== undefined) {
      assert.ok(bornDate !== null, `Star ${entity.slug}: Born fact "${bornRaw}" must carry a parseable date`);
      assert.ok(bornYear !== null && bornYear >= 1935, `Star ${entity.slug} has disallowed birth year ${bornYear}`);
    }

    if (entity.updated >= '2026-11-25') {
      // DEC-20261207-02: compute adulthood at publication time. There is no fixed year floor;
      // an absent Born passes only through the born-omissions registry.
      //
      // This window IS the definition of "publication" for this gate: it covers new and
      // updated entities only. The 41 pre-existing stars with no Born fact are a logged
      // roadmap audit (audit_log 1405), not an exemption and not tonight's retro-sweep.
      // Do not widen this assertion to the whole tree.
      if (bornDate) {
        const age = ageOn(bornDate, PUBLISH_DATE);
        assert.ok(
          age >= 18,
          `Star ${entity.slug} is ${age} years old at publication (born ${bornDate.toISOString().slice(0, 10)}) - must be 18 or older`,
        );
      } else {
        assert.ok(
          BORN_OMISSIONS.has(entity.slug),
          `Star ${entity.slug} has no Born fact and is not registered in ${BORN_OMISSIONS_PATH} (DEC-20261207-02)`,
        );
      }

      const ctRaw = getFactValue(entity, 'Career timeline');
      if (bornYear !== null) assertAdulthoodAtCareerStart(entity.slug, bornYear, ctRaw);

      const sumBorn = /\((?:born|b\.)\s*(19\d\d|20\d\d)/i.exec(entity.summary);
      if (sumBorn && bornYear !== null) {
        assert.equal(
          Number(sumBorn[1]),
          bornYear,
          `Star ${entity.slug} summary year ${sumBorn[1]} disagrees with Born fact ${bornYear}`,
        );
      }
    }

    const cFile = entity.image?.source_url ? canonicalCommonsFile(entity.image.source_url) : null;
    if (cFile) {
      assert.ok(
        !commonsFiles.has(cFile),
        `Duplicate Wikimedia Commons image "${cFile}" shared by ${entity.slug} and ${commonsFiles.get(cFile)}`,
      );
      commonsFiles.set(cFile, entity.slug);
      assert.ok(
        !SIGNATURE_ANY_WAVE_RE.test(cFile),
        `Star ${entity.slug} Commons filename must not be an autograph/signature: ${cFile}`,
      );
      if (entity.updated >= '2026-11-26') {
        assert.ok(
          !BAD_WAVE6_FILE_RE.test(cFile),
          `Wave 6 star ${entity.slug} Commons filename failed SFW/solo check: ${cFile}`,
        );
      }
    }

    if (entity.updated >= '2026-11-26') {
      assert.ok(
        !/\b(?:born|b\.)\s*(19\d\d|20\d\d)\s*\(b\.\s*\1\)/i.test(entity.summary),
        `Wave 6 star ${entity.slug} has duplicate birth year in summary`,
      );
    }
  }
});

test('non-stars pass hub hygiene, free_tier integrity, unique new URLs, and copy checks', () => {
  const rows = loadAllEntities().filter((r) => r.entity.type !== 'star');
  const MANUAL_PRODUCTS = new Set([
    'tenga-flip-zero',
    'tenga-flip-orb',
    'magic-wand-plus',
    'magic-wand-original',
    'womanizer-duo-2',
    'lelo-ina-3',
    'dame-aer',
    'le-wand-petite',
    'aneros-progasm',
    'njoy-pure-plug-2',
    'tenga-egg',
  ]);
  const UTILITY_NO_VR_SLUGS = new Set([
    'eroscripts',
    'xbvr',
    'whisparr',
    'funscript-io',
    'handyfeeling',
    'multi-fun-player',
    'openfunscripter',
    'scriptplayer',
    'stripchat-vr',
  ]);
  const NON_PLATFORM_SLUGS = new Set([
    'itch-io-adult',
    'booth-pm',
    'getchu',
    'toranoana',
    'digiket',
    'skeb',
    'fansmetrics',
    'hubite',
    'suruga-ya',
    'mandarake',
    'vgen',
  ]);
  const ART_STREAM_SLUGS = new Set(['picarto', 'piczel']);
  const NO_FREE_TIER_SLUGS = new Set([
    'babeland',
    'good-vibrations',
    'lovehoney',
    'peepshow-toys',
    'shevibe',
    'suruga-ya',
    'mandarake',
    'getchu',
    'toranoana',
    'digiket',
    'skeb',
    'allthingsworn',
    'snifffr',
    'throne',
    'youpay',
    'curvage',
    'mfc-share',
    'cammodeldirectory',
    'futekiya',
    'radish-fiction',
    'bomtoon',
    'coolmic',
    'ridibooks',
    'tappytoon',
    'manta-comics',
    'toomics',
    'dfans-ai',
    'crushlive',
    'islive',
    'komiflo',
  ]);

  const canonicalUrl = (u: string) => u.trim().toLowerCase().replace(/^https?:\/\/(www\.)?/, 'https://').replace(/\/+$/, '');
  const urlToSlugs = new Map<string, string[]>();
  for (const { entity } of rows) {
    const normUrl = canonicalUrl(entity.url);
    const list = urlToSlugs.get(normUrl) ?? [];
    list.push(entity.slug);
    urlToSlugs.set(normUrl, list);

    const tagsLower = entity.tags.map((t) => t.toLowerCase());

    if (entity.type === 'ai_app') {
      assert.ok(!tagsLower.includes('ai'), `AI app ${entity.slug} must not have redundant "ai" tag`);
      assert.ok(!tagsLower.includes('nsfw'), `AI app ${entity.slug} must not have redundant "nsfw" tag`);
    }

    if (entity.type === 'product') {
      assert.ok(!tagsLower.includes('sex-tech'), `Product ${entity.slug} must not have redundant "sex-tech" tag`);
      if (tagsLower.includes('manual') || MANUAL_PRODUCTS.has(entity.slug)) {
        assert.ok(
          !tagsLower.includes('haptics') && !tagsLower.includes('app'),
          `Manual product ${entity.slug} must not carry haptics/app tags`,
        );
      }
    }

    if (UTILITY_NO_VR_SLUGS.has(entity.slug)) {
      assert.ok(!tagsLower.includes('vr'), `Utility site ${entity.slug} must not carry "vr" tag`);
    }

    if (NON_PLATFORM_SLUGS.has(entity.slug)) {
      assert.ok(
        !tagsLower.includes('platform') && !tagsLower.includes('creator'),
        `Store/directory ${entity.slug} must not carry creator-platform tags`,
      );
    }

    if (ART_STREAM_SLUGS.has(entity.slug)) {
      assert.ok(!tagsLower.includes('live') && !tagsLower.includes('cams'), `Art stream ${entity.slug} must not leak into Live Cams`);
    }

    if (NO_FREE_TIER_SLUGS.has(entity.slug)) {
      assert.equal(entity.pricing?.free_tier ?? null, null, `Retail/transactional site ${entity.slug} must set pricing.free_tier = null`);
    }

    const copyBlob = [entity.summary, entity.ranking_rationale ?? '', ...(entity.pros ?? []), ...(entity.cons ?? [])].join(' ');
    assert.ok(!copyBlob.includes('$$'), `Entity ${entity.slug} contains $$ typo`);
    assert.ok(!entity.name.includes('☆'), `Entity ${entity.slug} name contains missing-glyph symbol`);
    if (entity.updated >= '2026-11-26') {
      assert.ok(!RISKY_BRAND_PHRASE_RE.test(copyBlob), `Wave 6+ entity ${entity.slug} contains disallowed risky phrasing`);
    }
    if (entity.updated >= '2026-11-27' && entity.ranking_rationale) {
      assert.ok(
        !/\(trade-off:\s*[^)]*\([^)]*\)[^)]*\)/.test(entity.ranking_rationale),
        `Wave 7 entity ${entity.slug} ranking_rationale contains nested parentheses`,
      );
    }

    const catFact = getFactValue(entity, 'Category');
    if (catFact) {
      assert.notEqual(catFact, 'Vr & Games', `Category fact casing bug on ${entity.slug}`);
      assert.notEqual(catFact, 'Vr Studio', `Category fact casing bug on ${entity.slug}`);
      assert.notEqual(catFact, 'Local Ai', `Category fact casing bug on ${entity.slug}`);
      assert.notEqual(catFact, 'Ai Platform', `Category fact casing bug on ${entity.slug}`);
      if (catFact === 'Directory / Forum' && entity.updated >= '2026-11-26') {
        assert.ok(
          !tagsLower.includes('cams') && !tagsLower.includes('live'),
          `Directory/Forum ${entity.slug} must not leak into Live Cams`,
        );
      }
    }
  }

  for (const { entity } of rows.filter((r) => r.entity.updated >= '2026-11-26')) {
    const normUrl = canonicalUrl(entity.url);
    // A brand (site) page may legitimately share its storefront URL with its
    // own product rows, and vice versa. Any other duplicate still fails.
    const offending = (urlToSlugs.get(normUrl) ?? [])
      .map((slug) => rows.find((row) => row.entity.slug === slug)!)
      .filter((row) => (entity.type === 'site' ? row.entity.type === 'site' : row.entity.type !== 'site'));
    assert.equal(
      offending.length,
      1,
      `Wave 6 entity ${entity.slug} duplicates URL ${normUrl} with ${offending.map((row) => row.entity.slug).join(', ')}`,
    );
  }
});

test('DEC-20261207-02: an incomplete birth date resolves to the last possible day', () => {
  const newYearEve2008 = new Date(Date.UTC(2026, 11, 30));
  const newYearDay2027 = new Date(Date.UTC(2027, 0, 1));

  const fullDate = parseBirthDate('December 31, 2008');
  assert.ok(fullDate, 'a full date must parse');
  assert.equal(fullDate.toISOString().slice(0, 10), '2008-12-31', 'the day must not be clamped');
  assert.ok(ageOn(fullDate, newYearEve2008) < 18, 'born 31 Dec 2008 is 17 on 30 Dec 2026');
  assert.ok(ageOn(fullDate, newYearDay2027) >= 18, 'and 18 on 1 Jan 2027');

  const bareYear = parseBirthDate('2008');
  assert.ok(bareYear, 'a bare year must parse');
  assert.equal(bareYear.toISOString().slice(0, 10), '2008-12-31', 'a bare year resolves to 31 December, never 1 January');
  assert.ok(ageOn(bareYear, new Date(Date.UTC(2026, 11, 30))) < 18, 'bare 2008 is 17 on 30 Dec 2026');
  assert.ok(ageOn(bareYear, new Date(Date.UTC(2026, 11, 31))) >= 18, 'and turns 18 on 31 Dec 2026, the birthday');
  assert.ok(ageOn(bareYear, newYearDay2027) >= 18, 'and 18 on 1 Jan 2027');

  const monthOnly = parseBirthDate('December 2008');
  assert.ok(monthOnly, 'a month and year must parse');
  assert.equal(monthOnly.toISOString().slice(0, 10), '2008-12-31', 'a month-only date resolves to its last day');

  const exact = parseBirthDate('January 11, 1996');
  assert.ok(exact, 'a named date must parse');
  assert.equal(exact.toISOString().slice(0, 10), '1996-01-11', 'a complete date stays exact');
});

test('DEC-20261207-02: a Credits range is examined exactly like an Active range', () => {
  assert.equal(careerStartYear('Credits 2009-2019'), 2009, 'the Credits label must yield its start year');
  assert.equal(careerStartYear('Active 1985-2006'), 1985, 'the Active label still yields its start year');
  assert.equal(careerStartYear('Active 2014-present'), 2014);
  assert.equal(careerStartYear('Retired 2008'), null, 'a retired year is not a start year');

  // The under-18 guard as the tree test applies it, shown for both labels:
  const born = 2000;


  assert.throws(() => assertAdulthoodAtCareerStart('credits-row', born, 'Credits 2010-2019'), /career start 2010/, 'a Credits range must be caught when it undercuts 18, which the old Active-only regex missed');
  assert.throws(() => assertAdulthoodAtCareerStart('active-row', born, 'Active 2010-2019'), /career start 2010/, 'the Active form stays caught');
  assert.doesNotThrow(() => assertAdulthoodAtCareerStart('clear-row', 1990, 'Credits 2009-2019'), 'a start that clears 18 passes');
  assert.doesNotThrow(() => assertAdulthoodAtCareerStart('no-fact', born, undefined), 'no career fact means nothing to cross-check');
});
