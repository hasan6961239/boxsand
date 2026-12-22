#!/usr/bin/env node
/**
 * Checks that every hall colour stays readable in both themes:
 * white text on the fill, and the text tone on the page, a card and its own tint.
 * Run: node tools/check-contrast.js
 */
const fs = require('fs');
const path = require('path');

const read = (f) => fs.readFileSync(path.join(__dirname, '..', 'src', 'theme', f), 'utf8');
const lum = (hex) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const ratio = (a, b) => {
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};

const palette = read('palette.ts');
const block = (name) => new RegExp(`const ${name}(?:: Palette)? = \\{([\\s\\S]*?)\\n\\};`).exec(palette)[1];
const pick = (src, key) => new RegExp(`\\b${key}: '(#[0-9A-Fa-f]{6})'`).exec(src)[1];
const page = { light: block('light'), dark: block('dark') };

let failed = 0;
const accents = read('accents.ts');
for (const m of accents.matchAll(/^  (\w+): \{\n    label: '([^']+)',\n    light: \{([^}]+)\},\n    dark: \{([^}]+)\},/gm)) {
  const [, id, , light, dark] = m;
  for (const [scheme, tones] of [['light', light], ['dark', dark]]) {
    const fill = pick(tones, 'primary');
    const text = pick(tones, 'primaryText');
    const soft = pick(tones, 'primarySoft');
    const checks = [
      ['white on fill', '#FFFFFF', fill],
      ['text on page', text, pick(page[scheme], 'bg')],
      ['text on card', text, pick(page[scheme], 'surface')],
      ['text on tint', text, soft],
    ];
    for (const [what, fg, bg] of checks) {
      const r = ratio(fg, bg);
      if (r < 4.5) {
        failed++;
        console.log(`FAIL ${id}/${scheme}: ${what} ${fg} on ${bg} = ${r.toFixed(2)}`);
      }
    }
  }
}
console.log(failed ? `${failed} combination(s) below 4.5:1` : 'All hall colours pass 4.5:1 in both themes.');
process.exit(failed ? 1 : 0);
