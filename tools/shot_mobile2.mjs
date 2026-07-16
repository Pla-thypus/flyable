import { chromium } from 'playwright';
const browser = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium' });
const m = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
await m.goto('http://localhost:8125/?mock=1&start=1');
await m.waitForTimeout(5000);
await m.screenshot({ path: '/tmp/v3_mobile2.png' });
await browser.close();
