import { chromium } from 'playwright';
const browser = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium' });
const errors = [];

// Desktop, browse mode with hour slider
const d1 = await browser.newPage({ viewport: { width: 1400, height: 900 } });
d1.on('pageerror', e => errors.push('browse: ' + String(e).slice(0, 150)));
await d1.goto('http://localhost:8124/?mock=1');
await d1.waitForTimeout(3000);
await d1.screenshot({ path: '/tmp/v2_desktop_browse.png' });

// Desktop, planning mode (mock start = Luzern)
const d2 = await browser.newPage({ viewport: { width: 1400, height: 900 } });
d2.on('pageerror', e => errors.push('plan: ' + String(e).slice(0, 150)));
await d2.goto('http://localhost:8124/?mock=1&start=1');
await d2.waitForTimeout(4500);
await d2.screenshot({ path: '/tmp/v2_desktop_plan.png' });

// Click first plan list item to test focus + popup
const item = d2.locator('.plan-item').first();
if (await item.count()) { await item.click(); await d2.waitForTimeout(2500); }
await d2.screenshot({ path: '/tmp/v2_desktop_popup.png' });

// Mobile, planning mode
const m = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
m.on('pageerror', e => errors.push('mobile: ' + String(e).slice(0, 150)));
await m.goto('http://localhost:8124/?mock=1&start=1');
await m.waitForTimeout(4500);
await m.screenshot({ path: '/tmp/v2_mobile_plan.png' });
// collapse the sheet
await m.locator('.sheet-handle').click();
await m.waitForTimeout(600);
await m.screenshot({ path: '/tmp/v2_mobile_collapsed.png' });

console.log('pageerrors:', JSON.stringify(errors));
await browser.close();
