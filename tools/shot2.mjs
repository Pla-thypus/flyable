import { chromium } from 'playwright';
const browser = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium' });
const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
await page.goto('http://localhost:8123/?mock=1');
await page.waitForTimeout(3500);
const pt = await page.evaluate(() => {
  const map = window.__map;
  const feats = map.queryRenderedFeatures({ layers: ['takeoff-markers'] });
  const good = feats.find(f => f.properties.status === 'good') ?? feats[0];
  const p = map.project(good.geometry.coordinates);
  return { x: p.x, y: p.y, n: feats.length, name: good.properties.id };
});
console.log('features rendered:', pt.n, 'clicking site', pt.name, 'at', Math.round(pt.x), Math.round(pt.y));
await page.mouse.click(pt.x, pt.y);
await page.waitForTimeout(800);
await page.screenshot({ path: '/tmp/prototype_popup.png' });
await browser.close();
