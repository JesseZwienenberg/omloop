// Draws the app icons from one vector: two loops through one heart, bright going out and dark coming back.
import { writeFileSync } from 'node:fs';
import { chromium } from 'playwright';
const mark = (pad) => {
  const s = (512 - 2 * pad) / 512;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><defs><linearGradient id="a" x1="0" x2="1"><stop offset="0" stop-color="#7b5cd6"/><stop offset=".45" stop-color="#c2508a"/><stop offset="1" stop-color="#ff6f52"/></linearGradient><radialGradient id="b" cx=".5" cy=".42" r=".75"><stop offset="0" stop-color="#18223a"/><stop offset="1" stop-color="#070a12"/></radialGradient></defs><rect width="512" height="512" ${pad > 60 ? '' : 'rx="112"'} fill="url(#b)"/><g transform="translate(${pad} ${pad}) scale(${s})" fill="none" stroke-linecap="round"><circle cx="256" cy="330" r="134" stroke="url(#a)" stroke-width="58"/><circle cx="256" cy="122" r="66" stroke="url(#a)" stroke-width="36"/><circle cx="256" cy="194" r="33" fill="#efe6d8" stroke="#0b101c" stroke-width="16"/></g></svg>`;
};
writeFileSync('public/icons/icon.svg', mark(36));
const b = await chromium.launch();
for (const [name, size, pad] of [['icon-192', 192, 36], ['icon-512', 512, 36], ['maskable-192', 192, 96], ['maskable-512', 512, 96]]) {
  const p = await b.newPage({ viewport: { width: size, height: size } });
  await p.setContent(`<body style="margin:0">${mark(pad).replace('<svg ', `<svg width="${size}" height="${size}" style="display:block" `)}`);
  await p.screenshot({ path: `public/icons/${name}.png`, omitBackground: true });
}
await b.close();
