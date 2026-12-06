#!/usr/bin/env node
/**
 * DEC-20261206-04: AVIF renditions for the above-fold content media.
 *
 * The list below is the measured before-scroll image set on the homepage
 * (scripts/media/measure-page-weight.mjs): entity portraits/plates that load
 * first, plus the brand hero background. Two widths are emitted where the
 * source allows it (1200 and 640); sources narrower than a width get the
 * native width instead of an upscale, and the manifest records what shipped.
 *
 * Originals stay on disk and remain the <img> fallback. Entity JSON license
 * fields are untouched.
 *
 * Usage: node scripts/media/derive-content-avif.mjs
 */
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync, statSync, mkdirSync } from 'node:fs';
import { join, dirname, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const publicDir = join(root, 'public');
const renditionsPath = join(root, 'src', 'lib', 'media', 'renditions.json');
const provenancePath = join(root, 'docs', 'media', 'content-avif-provenance.json');

const SOURCES = [
  '/media/entities/stars/angela-white.jpg',
  '/media/entities/stars/riley-reid.jpg',
  '/media/entities/stars/ana-foxxx.jpg',
  '/media/entities/stars/alyssia-kent.jpg',
  '/media/entities/stars/kira-noir.jpg',
  '/media/entities/stars/amouranth.jpg',
  '/media/entities/stars/aria-lee.jpg',
  '/media/entities/stars/angelika-grays.jpg',
  '/media/entities/stars/dainty-wilder.jpg',
  '/media/entities/stars/lola-fae.jpg',
  '/media/entities/stars/ai-haneda.jpg',
  '/media/entities/stars/ai-kawana.jpg',
  '/media/entities/stars/kazumi.png',
  '/media/entities/ai/crushon-ai.png',
  '/media/entities/ai/draw-things.webp',
  '/media/entities/ai/open-webui.webp',
  '/media/entities/ai/lm-studio.webp',
  '/media/entities/ai/stable-diffusion-forge.webp',
  '/media/entities/ai/comfyui.webp',
  '/media/brand/hero-bg.png',
];
/** Fixed-size brand art rendered through its own <picture> (DEC-05 part 2). */
const BRAND_SOURCES = [
  { source: '/media/brand/avatar.png', output: '/media/brand/avatar-144.avif', width: 144, height: 144 },
  { source: '/media/brand/reviewer-badge.png', output: '/media/brand/reviewer-badge-264.avif', width: 264, height: 80 },
];
const TARGET_WIDTHS = [1200, 640];
const ENCODER = { format: 'avif', quality: 55, effort: 4, chromaSubsampling: '4:2:0' };

const renditions = {};
const provenance = {
  decision: 'DEC-20261206-04',
  generated: new Date().toISOString(),
  note: 'AVIF renditions of the measured above-fold content media. Originals stay on disk and as the <img> fallback; entity JSON license fields unchanged.',
  entries: [],
};

for (const source of SOURCES) {
  const sourcePath = join(publicDir, source.replace(/^\//, ''));
  const buffer = readFileSync(sourcePath);
  const meta = await sharp(sourcePath).metadata();
  const sourceWidth = meta.width ?? 0;
  const widths = [...new Set([...TARGET_WIDTHS.filter((width) => width < sourceWidth), sourceWidth])]
    .filter((width) => width >= 64)
    .sort((a, b) => a - b);

  const variants = [];
  for (const width of widths) {
    const output = source.replace(/(\.[a-z0-9]+)$/i, `-${width}.avif`);
    const outputPath = join(publicDir, output.replace(/^\//, ''));
    mkdirSync(dirname(outputPath), { recursive: true });
    await sharp(sourcePath)
      .resize({ width, withoutEnlargement: true })
      .avif({ quality: ENCODER.quality, effort: ENCODER.effort, chromaSubsampling: ENCODER.chromaSubsampling })
      .toFile(outputPath);
    const outMeta = await sharp(outputPath).metadata();
    const bytes = statSync(outputPath).size;
    if (bytes < 500 || (outMeta.width ?? 0) < 64 || (outMeta.height ?? 0) < 64) {
      throw new Error(`rendition ${output} below the DEC-04 floor (${bytes} bytes)`);
    }
    variants.push({ src: output, width: outMeta.width, height: outMeta.height, bytes });
    provenance.entries.push({
      source,
      source_sha256: createHash('sha256').update(buffer).digest('hex'),
      source_width: meta.width,
      source_height: meta.height,
      output,
      width: outMeta.width,
      height: outMeta.height,
      bytes,
      encoder: ENCODER,
    });
  }
  renditions[source] = { variants };
}

for (const brand of BRAND_SOURCES) {
  const sourcePath = join(publicDir, brand.source.replace(/^\//, ''));
  const buffer = readFileSync(sourcePath);
  const meta = await sharp(sourcePath).metadata();
  const outputPath = join(publicDir, brand.output.replace(/^\//, ''));
  await sharp(sourcePath)
    .resize({ width: brand.width, height: brand.height, fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } })
    .avif({ quality: ENCODER.quality, effort: ENCODER.effort, chromaSubsampling: ENCODER.chromaSubsampling })
    .toFile(outputPath);
  const bytes = statSync(outputPath).size;
  provenance.entries.push({
    source: brand.source,
    source_sha256: createHash('sha256').update(buffer).digest('hex'),
    source_width: meta.width,
    source_height: meta.height,
    output: brand.output,
    width: brand.width,
    height: brand.height,
    bytes,
    encoder: ENCODER,
  });
}

writeFileSync(renditionsPath, `${JSON.stringify(renditions, null, 2)}\n`);
writeFileSync(provenancePath, `${JSON.stringify(provenance, null, 2)}\n`);
const total = provenance.entries.reduce((sum, entry) => sum + entry.bytes, 0);
console.log(`sources: ${SOURCES.length}, renditions: ${provenance.entries.length}, ${(total / 1024).toFixed(0)} KB total`);
for (const [source, entry] of Object.entries(renditions)) {
  console.log(`  ${source} -> ${entry.variants.map((v) => `${v.width}w (${(v.bytes / 1024).toFixed(0)}KB)`).join(', ')}`);
}
