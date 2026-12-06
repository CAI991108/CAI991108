#!/usr/bin/env node
// Static verification of README.md against the constraints in AGENTS.md.
//
// Offline on purpose: the cards and badges are third-party images, and their
// liveness is covered by .github/workflows/card-health.yml, which runs on
// GitHub's network every Monday. This script only checks what the repo can
// prove about itself.
//
//   node tools/verify-readme.mjs [README.md]
//
// Exits non-zero when any check fails. Notes never fail the run.

import fs from 'node:fs';
import path from 'node:path';

const README = process.argv[2] || 'README.md';

const BUDGET_TOTAL = 400 * 1024; // ≤ 400 KB across committed images
const BUDGET_FILE = 150 * 1024; // ≤ 150 KB each
const WIDTH_SOFT = 400; // reads on a phone; ±10 % tolerated for certificates
const BLOCK_BADGES_MAX = 12; // one stack group = one <p>

const src = fs.readFileSync(README, 'utf8');

const rows = [];
const pass = (name, detail) => rows.push({ kind: 'pass', name, detail });
const fail = (name, detail) => rows.push({ kind: 'fail', name, detail });
const note = (name, detail) => rows.push({ kind: 'note', name, detail });
const verdict = (name, ok, detail) => (ok ? pass(name, detail) : fail(name, detail));

const kb = (bytes) => `${(bytes / 1024).toFixed(1)} KB`;

// 1. Sanitisation: lowercase `style=` attributes never survive GitHub's filter,
//    and badge URLs contain `?style=` — so match the attribute form only.
const styleAttrs = src.match(/\bstyle\s*=\s*["']/g) || [];
verdict('inline style attributes', styleAttrs.length === 0, `${styleAttrs.length} found`);

// 2. Accessibility: every image carries a non-empty alt.
const imgTags = src.match(/<img\b[^>]*>/gi) || [];
const noAlt = imgTags.filter((t) => !/\balt\s*=/i.test(t));
const emptyAlt = imgTags.filter((t) => /\balt\s*=\s*(""|'')/i.test(t));
verdict(
  'every <img> has a non-empty alt',
  imgTags.length > 0 && noAlt.length === 0 && emptyAlt.length === 0,
  `${imgTags.length} images, ${noAlt.length} missing, ${emptyAlt.length} empty`,
);

// 3. Outline menu: at least two `##` headings.
const h2 = [...src.matchAll(/^## (.+)$/gm)].map((m) => m[1].trim());
verdict('at least two ## headings', h2.length >= 2, `${h2.length} — ${h2.join(' · ')}`);

// 4. Badge hygiene: flat-square, no explicit height (that would break the 20 px
//    rhythm the sections are built on).
const badges = [...src.matchAll(/https:\/\/img\.shields\.io\/[^"'\s]+/g)].map((m) => m[0]);
const notFlat = badges.filter((u) => !/\bstyle=flat-square\b/.test(u));
const sized = badges.filter((u) => /[?&]height=/.test(u));
verdict(
  'shields badges are flat-square and unsized',
  notFlat.length === 0 && sized.length === 0,
  `${badges.length} badges, ${notFlat.length} off-style, ${sized.length} with height=`,
);

// 5. Density: one stack group per <p>, so a wide row cannot creep past the
//    desktop content width without someone noticing.
const blocks = [...src.matchAll(/<p\b[^>]*>([\s\S]*?)<\/p>/gi)].map((m) => m[1]);
const perBlock = blocks.map((b, i) => ({ i: i + 1, n: (b.match(/img\.shields\.io/g) || []).length }));
const fattest = perBlock.filter((b) => b.n > 0).sort((a, b) => b.n - a.n)[0];
const overfull = perBlock.filter((b) => b.n > BLOCK_BADGES_MAX);
verdict(
  `≤ ${BLOCK_BADGES_MAX} badges per <p>`,
  overfull.length === 0,
  overfull.length ? overfull.map((b) => `p#${b.i}:${b.n}`).join(' ') : `widest p#${fattest?.i} = ${fattest?.n}`,
);

// 6. Asset budget for committed images.
const locals = [...src.matchAll(/<img\b[^>]*\bsrc="([^"]+)"/gi)]
  .map((m) => m[1])
  .filter((u) => !/^https?:/i.test(u));
const missing = locals.filter((p) => !fs.existsSync(path.resolve(p)));
const sizes = locals
  .filter((p) => fs.existsSync(path.resolve(p)))
  .map((p) => ({ p, bytes: fs.statSync(path.resolve(p)).size }));
const total = sizes.reduce((s, f) => s + f.bytes, 0);
verdict('referenced local images exist', missing.length === 0, missing.length ? missing.join(', ') : `${locals.length} files`);
verdict('total image weight ≤ 400 KB', total <= BUDGET_TOTAL, kb(total));
const heavy = sizes.filter((f) => f.bytes > BUDGET_FILE);
verdict(
  'each image ≤ 150 KB',
  heavy.length === 0,
  heavy.length ? heavy.map((f) => `${path.basename(f.p)} ${kb(f.bytes)}`).join(', ') : `largest ${kb(Math.max(0, ...sizes.map((s) => s.bytes)))}`,
);

// 7. Explicit widths are a judgement call — the snake is a sanctioned
//    exception — so the widths that exceed the phone ceiling are reported, and
//    nothing but a human (or agent) decision follows from them.
const wide = [...src.matchAll(/<img\b[^>]*>/gi)]
  .map((m) => m[0])
  .map((t) => ({ alt: (t.match(/\balt="([^"]*)"/i) || [])[1] || '?', w: Number((t.match(/\bwidth="(\d+)"/i) || [])[1] || 0) }))
  .filter((x) => x.w > WIDTH_SOFT);
if (wide.length) {
  note(
    `widths over ${WIDTH_SOFT} px`,
    wide.map((x) => `${x.w} (${x.alt.length > 34 ? x.alt.slice(0, 31) + '…' : x.alt})`).join(', '),
  );
}

// Report.
const width = Math.max(...rows.map((r) => r.name.length));
const label = { pass: 'PASS', fail: 'FAIL', note: 'NOTE' };
console.log(`verify-readme  ${README}  (${rows.length} checks)`);
for (const r of rows) {
  console.log(`${label[r.kind]}  ${r.name.padEnd(width)}  ${r.detail}`);
}
const failed = rows.filter((r) => r.kind === 'fail').length;
console.log(
  failed === 0
    ? '\nall checks passed — press: node tools/cdp-viewport.mjs for the live 360 px check'
    : `\n${failed} check(s) failed`,
);
process.exit(failed === 0 ? 0 : 1);
