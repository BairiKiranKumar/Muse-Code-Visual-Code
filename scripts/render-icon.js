'use strict';
/** Rasterize media/icon.svg to media/icon.png (256×256) and legibility previews. */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { chromium } = require('playwright');

const root = path.join(__dirname, '..');
const svg = fs.readFileSync(path.join(root, 'media', 'icon.svg'), 'utf8');
const activity = fs.readFileSync(path.join(root, 'media', 'activity.svg'), 'utf8');
const previewDir = path.join(root, 'test', 'integration', 'panel', 'screenshots');

async function main() {
  fs.mkdirSync(previewDir, { recursive: true });
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 256, height: 256 }, deviceScaleFactor: 1 });
  await page.setContent(`<!DOCTYPE html><html><head><style>
    html,body{margin:0;width:256px;height:256px;overflow:hidden;background:#1C1917}
    svg{display:block;width:256px;height:256px}
  </style></head><body>${svg}</body></html>`);
  await page.locator('svg').waitFor();
  await page.screenshot({ path: path.join(root, 'media', 'icon.png'), type: 'png' });

  const boards = [
    { name: '16-light', size: 16, bg: '#ffffff', fg: '#333333' },
    { name: '16-dark', size: 16, bg: '#1e1e1e', fg: '#cccccc' },
    { name: '128-light', size: 128, bg: '#f3f3f3', fg: '#333333' },
    { name: '128-dark', size: 128, bg: '#1e1e1e', fg: '#cccccc' },
  ];
  for (const board of boards) {
    const dim = Math.max(board.size + 32, 160);
    await page.setViewportSize({ width: dim, height: dim });
    await page.setContent(`<!DOCTYPE html><html><head><style>
      html,body{margin:0;background:${board.bg};width:${dim}px;height:${dim}px}
      .wrap{display:flex;align-items:center;justify-content:center;width:${dim}px;height:${dim}px;gap:16px}
      .png{width:${board.size}px;height:${board.size}px;display:block}
      .act{width:${board.size}px;height:${board.size}px;color:${board.fg};display:block}
      .act svg{width:100%;height:100%}
    </style></head><body><div class="wrap">
      <img class="png" alt="icon" src="data:image/svg+xml,${encodeURIComponent(svg)}" width="${board.size}" height="${board.size}"/>
      <div class="act">${activity}</div>
    </div></body></html>`);
    await page.screenshot({ path: path.join(previewDir, `icon-${board.name}.png`), type: 'png' });
  }

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'muse-icon-'));
  for (const board of boards) {
    fs.copyFileSync(path.join(previewDir, `icon-${board.name}.png`), path.join(tmp, `icon-${board.name}.png`));
  }
  await browser.close();
  console.log(`icon.png 256x256 written`);
  console.log(`previews: ${previewDir} and ${tmp}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
