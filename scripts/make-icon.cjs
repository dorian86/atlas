// Génère build/icon.ico (16 → 256 px) et build/icon.png à partir du logo vectoriel d’Atlas.
// Usage : npx electron scripts/make-icon.cjs
const { app, BrowserWindow } = require('electron');
const fs = require('node:fs');
const path = require('node:path');

const SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 512 512">
  <defs>
    <radialGradient id="bg" cx="50%" cy="45%" r="65%">
      <stop offset="0%" stop-color="#3a2614"/><stop offset="55%" stop-color="#1a120d"/><stop offset="100%" stop-color="#0c0a0f"/>
    </radialGradient>
    <radialGradient id="halo" cx="50%" cy="50%" r="45%">
      <stop offset="0%" stop-color="#ffb84a" stop-opacity="0.38"/><stop offset="100%" stop-color="#ffb84a" stop-opacity="0"/>
    </radialGradient>
        <radialGradient id="ic-sea" cx="38%" cy="32%" r="75%">
          <stop offset="0%" stop-color="#4a3018" />
          <stop offset="60%" stop-color="#22160d" />
          <stop offset="100%" stop-color="#120c08" />
        </radialGradient>
        <linearGradient id="ic-body" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#ffd38a" />
          <stop offset="100%" stop-color="#c9822f" />
        </linearGradient>
        <linearGradient id="ic-ring" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" stop-color="#c9822f" />
          <stop offset="55%" stop-color="#ffd38a" />
          <stop offset="100%" stop-color="#fff1cf" />
        </linearGradient>
        <radialGradient id="ic-glow" cx="50%" cy="50%" r="50%">
          <stop offset="0%" stop-color="#fff4d6" />
          <stop offset="45%" stop-color="#ffc864" stop-opacity="0.7" />
          <stop offset="100%" stop-color="#f08a2c" stop-opacity="0" />
        </radialGradient>
  </defs>
  <rect x="8" y="8" width="496" height="496" rx="112" fill="url(#bg)"/>
  <rect x="8" y="8" width="496" height="496" rx="112" fill="none" stroke="#ffd38a" stroke-opacity="0.18" stroke-width="6"/>
  <circle cx="246" cy="276" r="200" fill="url(#halo)"/>
  <g transform="translate(56 40) scale(6.3)">
      <circle cx="30" cy="34" r="19" fill="url(#ic-sea)" />
      <circle cx="30" cy="34" r="19" stroke="url(#ic-body)" fill="none" stroke-width="2.6" />
      <ellipse cx="30" cy="34" rx="8" ry="19" stroke="url(#ic-body)" fill="none" stroke-width="1.6" stroke-opacity="0.75" />
      <path d="M11 34h38M13.5 24.5h33M13.5 43.5h33" stroke="url(#ic-body)" fill="none" stroke-width="1.5" stroke-opacity="0.6" />
      <ellipse cx="32" cy="34" rx="28.5" ry="8.5" transform="rotate(-24 32 34)" stroke="url(#ic-ring)" fill="none" stroke-width="2.2" stroke-linecap="round" stroke-dasharray="62 7" />
      <circle cx="51" cy="12" r="9" fill="url(#ic-glow)" />
      <path d="M51 4.5l1.9 5.6 5.6 1.9-5.6 1.9L51 19.5l-1.9-5.6-5.6-1.9 5.6-1.9Z" fill="#fff6e0" />
  </g>
</svg>`;

app.disableHardwareAcceleration();
app.whenReady().then(async () => {
  const win = new BrowserWindow({ width: 512, height: 512, show: false, frame: false, transparent: true, webPreferences: { offscreen: true } });
  win.webContents.setZoomFactor(1);
  const html = `<html><body style="margin:0;background:transparent;overflow:hidden">${SVG}</body></html>`;
  await win.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(html));
  await new Promise((r) => setTimeout(r, 500));
  let img = await win.webContents.capturePage();
  const { width } = img.getSize();
  if (width !== 512) img = img.resize({ width: 512, height: 512, quality: 'best' });
  const out = path.resolve(__dirname, '..', 'build');
  fs.mkdirSync(out, { recursive: true });
  fs.writeFileSync(path.join(out, 'icon.png'), img.toPNG());
  // ICO avec des images PNG embarquées (format accepté depuis Windows Vista)
  const sizes = [256, 128, 64, 48, 32, 24, 16];
  const pngs = sizes.map((s) => img.resize({ width: s, height: s, quality: 'best' }).toPNG());
  const header = Buffer.alloc(6 + 16 * sizes.length);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(sizes.length, 4);
  let offset = header.length;
  sizes.forEach((s, i) => {
    const e = 6 + i * 16;
    header.writeUInt8(s >= 256 ? 0 : s, e);
    header.writeUInt8(s >= 256 ? 0 : s, e + 1);
    header.writeUInt8(0, e + 2);
    header.writeUInt8(0, e + 3);
    header.writeUInt16LE(1, e + 4);
    header.writeUInt16LE(32, e + 6);
    header.writeUInt32LE(pngs[i].length, e + 8);
    header.writeUInt32LE(offset, e + 12);
    offset += pngs[i].length;
  });
  fs.writeFileSync(path.join(out, 'icon.ico'), Buffer.concat([header, ...pngs]));
  console.log('icône générée dans', out);
  app.quit();
});
