const { chromium } = require('playwright');
const path = require('path');
const out = process.argv[2];
const ARCH = 'M27 78V45c0-11.6 9.4-21 21-21s21 9.4 21 21v33h-7V45c0-7.7-6.3-14-14-14s-14 6.3-14 14v33h-7Z';
const STAR = 'M48 43.5l2.6 5.2 5.5-1.8-1.8 5.5 5.2 2.6-5.2 2.6 1.8 5.5-5.5-1.8-2.6 5.2-2.6-5.2-5.5 1.8 1.8-5.5-5.2-2.6 5.2-2.6-1.8-5.5 5.5 1.8L48 43.5Z';
// scale: how much of the canvas the 96-unit artboard covers; the glyph itself spans ~44% x 56% of the artboard.
const svg = ({ size, bg, arch, star, scale }) => {
  const s = (size * scale) / 96, off = (size - 96 * s) / 2;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">` +
    (bg ? `<rect width="${size}" height="${size}" fill="${bg}"/>` : '') +
    `<g transform="translate(${off} ${off - size * 0.012}) scale(${s})"><path d="${ARCH}" fill="${arch}"/><path d="${STAR}" fill="${star}"/></g></svg>`;
};
const jobs = [
  { file: 'icon.png', size: 1024, bg: '#8C2F45', arch: '#FBF3E4', star: '#E0B565', scale: 1.34 },
  { file: 'android-icon-foreground.png', size: 1024, bg: null, arch: '#FBF3E4', star: '#E0B565', scale: 1.02 },
  { file: 'android-icon-monochrome.png', size: 1024, bg: null, arch: '#FFFFFF', star: '#FFFFFF', scale: 1.02 },
  { file: 'splash-icon.png', size: 512, bg: null, arch: '#FBF3E4', star: '#E0B565', scale: 1.4 },
  { file: 'favicon.png', size: 96, bg: '#8C2F45', arch: '#FBF3E4', star: '#E0B565', scale: 1.34 },
];
(async () => {
  const b = await chromium.launch();
  for (const j of jobs) {
    const p = await b.newPage({ viewport: { width: j.size, height: j.size }, deviceScaleFactor: 1 });
    await p.setContent(`<style>html,body{margin:0;background:transparent}svg{display:block}</style>${svg(j)}`);
    await p.screenshot({ path: path.join(out, j.file), omitBackground: !j.bg, type: 'png' });
    await p.close();
  }
  await b.close();
})();
