// Run with Playwright and the guide dev server available.
const assert = require('node:assert/strict');
const { chromium } = require('playwright');

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
  try {
    const page = await browser.newPage({ viewport: { width: 320, height: 800 } });
    const base = new URL(process.env.GUIDE_TEST_URL || 'http://127.0.0.1:8080/').origin;
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.route('**/*', route => route.request().url().startsWith(base + '/') ? route.continue() : route.abort());
    await page.goto(base);
    const toggle = page.locator('#languageToggle');
    assert.equal(await toggle.innerText(), 'EN');
    await toggle.click();
    await page.reload();
    assert.equal(await page.locator('html').getAttribute('lang'), 'en');
    await page.fill('#searchInput', 'growth');
    assert.match(await page.locator('#searchResults').innerText(), /Growth planner/);
    await page.fill('#searchInput', '');
    const tools = await page.locator('#toolsMenu button').evaluateAll(buttons => buttons.map(b => b.dataset.page));
    for (const id of ['home', ...tools]) {
      if (id !== 'home') {
        await page.locator('#toolsMenu [data-page="' + id + '"]').evaluate(button => button.click());
        await page.waitForFunction(() => {
          const frame = document.querySelector('#contentIframe');
          return frame.contentDocument?.URL === frame.src && frame.contentDocument.readyState === 'complete';
        });
      }
      const frame = id === 'home' ? page : await (await page.$('#contentIframe')).contentFrame();
      assert.equal(await frame.locator('html').getAttribute('lang'), 'en', id);
      for (const width of [320, 360, 390, 540, 768, 961, 1024, 1280, 1440]) {
        await page.setViewportSize({ width, height: 800 });
        for (const target of new Set([page, frame])) {
          const overflow = await target.evaluate(() => document.documentElement.scrollWidth - innerWidth);
          assert.ok(overflow <= 1, id + ' at ' + width + 'px overflows by ' + overflow);
        }
      }
      if (id === 'calc-forge') await frame.fill('#count', '37');
      await toggle.click();
      assert.equal(await frame.locator('html').getAttribute('lang'), 'ko');
      await toggle.click();
      if (id === 'calc-forge') assert.equal(await frame.inputValue('#count'), '37');
    }
    assert.deepEqual(errors, []);
    console.log('Language switching and responsive layouts passed for home and ' + tools.length + ' tools.');
  } finally {
    await browser.close();
  }
})();
