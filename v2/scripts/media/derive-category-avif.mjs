#!/usr/bin/env node
/**
 * DEC-20261206-03 phase 1: derive AVIF for category cover/hero art.
 *
 * Keeps every PNG in place and referenced (catalog + brand-kit paths do not
 * move); pages serve the AVIF through <picture> with the PNG as fallback.
 * The four 1376x768 pairs share identical art; the other topics keep their
 * own hero art. Heroes ship at the source width because the source is
 * 1280-1376 px wide — upscaling to 2400 would add bytes, not detail.
 *
 * Usage: node scripts/media/derive-category-avif.mjs
 * Writes *.avif next to each PNG and docs/media/avif-provenance.json.
 */
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync, statSync } from 'node:fs';
import { join, dirname, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const categoriesDir = join(root, 'public', 'media', 'categories');
const manifestPath = join(root, 'docs', 'media', 'avif-provenance.json');

const TOPICS = ['stars', 'sites', 'ai', 'toys', 'vr', 'guides', 'lists', 'news'];
const COVER_WIDTH = 960;
const ENCODER = { format: 'avif', quality: 50, effort: 4, chromaSubsampling: '4:2:0' };

const manifest = {
  decision: 'DEC-20261206-03',
  generated: new Date().toISOString(),
  note: 'AVIF derivatives of the brand-kit category art. Source PNGs stay on disk and remain the fallback <img> src; brand-kit license label and credit are unchanged.',
  entries: [],
};

for (const topic of TOPICS) {
  for (const kind of ['cover', 'hero']) {
    const sourceName = `${kind}.png`;
    const sourcePath = join(categoriesDir, topic, sourceName);
    const source = readFileSync(sourcePath);
    const meta = await sharp(sourcePath).metadata();
    const width = kind === 'cover' ? Math.min(COVER_WIDTH, meta.width ?? COVER_WIDTH) : (meta.width ?? 0);
    const outputPath = join(categoriesDir, topic, `${kind}.avif`);
    await sharp(sourcePath)
      .resize({ width, withoutEnlargement: true })
      .avif({ quality: ENCODER.quality, effort: ENCODER.effort, chromaSubsampling: ENCODER.chromaSubsampling })
      .toFile(outputPath);
    const outMeta = await sharp(outputPath).metadata();
    manifest.entries.push({
      output: relative(root, outputPath).replace(/\\/g, '/'),
      source: relative(root, sourcePath).replace(/\\/g, '/'),
      source_sha256: createHash('sha256').update(source).digest('hex'),
      source_width: meta.width,
      source_height: meta.height,
      width: outMeta.width,
      height: outMeta.height,
      bytes: statSync(outputPath).size,
      encoder: ENCODER,
      brand_kit: true,
      credit: 'PulseNSFW brand kit',
    });
  }
}

writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);
const total = manifest.entries.reduce((sum, entry) => sum + entry.bytes, 0);
console.log(`wrote ${manifest.entries.length} avif files, ${(total / 1024).toFixed(0)} KB total`);
for (const entry of manifest.entries) console.log(`  ${entry.output} -> ${entry.width}x${entry.height}, ${(entry.bytes / 1024).toFixed(0)} KB`);
