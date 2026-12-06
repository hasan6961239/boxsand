// يجهّز ملفات الخطوط: ينسخها من node_modules ويكتب fonts.css بمسارات نسبية
const fs = require('fs');
const path = require('path');

const WANT = [
  ['readex-pro', 'Readex Pro', [300, 400, 500, 600, 700]],
  ['el-messiri', 'El Messiri', [500, 600, 700]],
  ['rakkas', 'Rakkas', [400]],
  ['ibm-plex-mono', 'IBM Plex Mono', [400, 500, 600]],
];

function buildFonts(root, outAssets) {
  const fontsDir = path.join(outAssets, 'fonts');
  fs.mkdirSync(fontsDir, { recursive: true });
  let css = '';
  for (const [pkg, family, weights] of WANT) {
    for (const w of weights) {
      for (const subset of ['arabic', 'latin']) {
        const file = `${pkg}-${subset}-${w}-normal.woff2`;
        const src = path.join(root, 'node_modules/@fontsource', pkg, 'files', file);
        if (!fs.existsSync(src)) continue;
        fs.copyFileSync(src, path.join(fontsDir, file));
        const range = subset === 'arabic'
          ? 'U+0600-06FF,U+0750-077F,U+0870-088E,U+0890-0891,U+0897-08E1,U+08E3-08FF,U+200C-200E,U+2010-2011,U+204F,U+2E41,U+FB50-FDFF,U+FE70-FE74,U+FE76-FEFC'
          : 'U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD';
        css += `@font-face{font-family:"${family}";font-style:normal;font-weight:${w};font-display:block;src:url("fonts/${file}") format("woff2");unicode-range:${range};}\n`;
      }
    }
  }
  fs.writeFileSync(path.join(outAssets, 'fonts.css'), css);
}
module.exports = { buildFonts };
