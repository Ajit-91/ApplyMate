import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getChromiumArgs } from '../browser/playwright-launcher.js';
import { inspectPageForm, reinspectForm } from './form-detector.js';

const fixturesDir = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../../../tests/fixtures/forms',
);

async function runFixtureTests(): Promise<void> {
  const { chromium } = await import('playwright');

  const files = new Map<string, string>();
  for (const name of [
    'standard-application.html',
    'dynamic-conditional.html',
    'unsupported-controls.html',
  ]) {
    files.set(`/${name}`, await readFile(path.join(fixturesDir, name), 'utf8'));
  }

  const server = createServer((req, res) => {
    const pathname = (req.url ?? '/').split('?')[0] ?? '/';
    const html = files.get(pathname);
    if (!html) {
      res.writeHead(404);
      res.end('Not found');
      return;
    }
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(html);
  });

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  const baseUrl = `http://127.0.0.1:${port}`;

  const browser = await chromium.launch({ headless: true, args: getChromiumArgs() });
  try {
    const context = await browser.newContext();
    const page = await context.newPage();

    // 1. Standard application fixture
    await page.goto(`${baseUrl}/standard-application.html?session_token=DO_NOT_LEAK`);
    const std = await inspectPageForm(page);
    const stdJson = JSON.stringify(std);

    assert.equal(std.hasPasswordField, true);
    assert.equal(std.hasFileInput, true);
    assert.ok(!stdJson.includes('SYNTHETIC_CSRF_SECRET_12345'));
    assert.ok(!stdJson.includes('SYNTHETIC_HONEYPOT'));
    assert.ok(!stdJson.includes('SUPER_SECRET_PASSWORD_999'));
    assert.ok(!stdJson.includes('SECRET_PLACEHOLDER'));
    assert.ok(!stdJson.includes('DO_NOT_LEAK'));
    assert.ok(!stdJson.includes('Synthetic Person'));

    const pwField = std.fields.find((f) => f.type === 'password');
    assert.ok(pwField);
    assert.equal(pwField.supported, false);
    assert.equal(pwField.unsupportedReason, 'PASSWORD_FIELD');
    assert.equal(pwField.hasValue, false);

    const submitBtn = std.buttons.find((b) => b.label === 'Submit Application');
    assert.equal(submitBtn?.kind, 'submit');
    const nextBtn = std.buttons.find((b) => b.label === 'Next');
    assert.equal(nextBtn?.kind, 'next');

    // 2. Dynamic conditional reinspection fixture
    await page.goto(`${baseUrl}/dynamic-conditional.html`);
    const before = await inspectPageForm(page);
    assert.equal(before.fields.length, 1);

    await page.selectOption('#sponsorship', 'yes');
    const { snapshot: after, diff } = await reinspectForm(page, before);
    assert.equal(after.fields.length, 2);
    assert.equal(diff.stepChanged, false);
    assert.equal(diff.addedFieldIds.length, 1);
    assert.equal(diff.removedFieldIds.length, 0);

    // 3. Unsupported custom controls fixture
    await page.goto(`${baseUrl}/unsupported-controls.html`);
    const custom = await inspectPageForm(page);
    const combo = custom.fields.find((f) => f.label.includes('Custom Country Picker'));
    assert.ok(combo);
    assert.equal(combo.supported, false);
    assert.equal(combo.type, 'unsupported');
    assert.equal(combo.unsupportedReason, 'CUSTOM_WIDGET');
    assert.equal(custom.buttons.find((b) => b.label === 'Apply Now')?.kind, 'submit');

    console.log(
      JSON.stringify({
        ok: true,
        standardFields: std.fields.length,
        standardButtons: std.buttons.length,
        dynamicAddedFields: diff.addedFieldIds.length,
        unsupportedDetected: custom.fields.filter((f) => !f.supported).length,
      }),
    );
    await context.close();
  } finally {
    await browser.close();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

void runFixtureTests();
