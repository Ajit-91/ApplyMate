import type { Locator, Page } from 'playwright';
import {
  SubmissionNotApprovedError,
  type FieldReadbackResult,
  type FormPageDriver,
} from '@applymate/automation-engine';
import type {
  DetectedButton,
  DetectedField,
  FormReinspectionDiff,
  FormSnapshot,
} from '@applymate/shared-types';
import { inspectPageForm, reinspectForm } from '../detection/form-detector.js';

function escapeCssAttributeValue(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
}

function resolveFieldLocator(page: Page, field: DetectedField): Locator {
  const hint = field.locatorHint;
  if (hint.htmlId) {
    return page.locator(`[id="${escapeCssAttributeValue(hint.htmlId)}"]`).first();
  }
  if (hint.name) {
    const escaped = escapeCssAttributeValue(hint.name);
    if (field.type === 'select') {
      return page.locator(`select[name="${escaped}"]`).first();
    }
    if (field.type === 'textarea') {
      return page.locator(`textarea[name="${escaped}"]`).first();
    }
    return page.locator(`input[name="${escaped}"]`).first();
  }
  if (hint.label) {
    return page.getByLabel(hint.label, { exact: false }).first();
  }
  throw new Error(`No safe locator hint available for field ${field.fieldId}`);
}

/**
 * Playwright adapter for FormExecutionEngine.
 * Uses only structured locatorHint fields (never arbitrary AI selectors or eval).
 * Explicitly refuses to click submit buttons in Phase 6.
 */
export class PlaywrightFormPageDriver implements FormPageDriver {
  private readonly page: Page;

  constructor(page: Page) {
    this.page = page;
  }

  async inspectForm(): Promise<FormSnapshot> {
    return inspectPageForm(this.page);
  }

  async reinspectForm(
    previousSnapshot: FormSnapshot,
  ): Promise<{ snapshot: FormSnapshot; diff: FormReinspectionDiff }> {
    return reinspectForm(this.page, previousSnapshot);
  }

  async fillField(field: DetectedField, value: string | boolean): Promise<void> {
    if (field.type === 'checkbox') {
      const locator = resolveFieldLocator(this.page, field);
      await locator.setChecked(Boolean(value), { timeout: 10000 });
      return;
    }

    if (field.type === 'radio') {
      if (field.locatorHint.name) {
        const escapedName = escapeCssAttributeValue(field.locatorHint.name);
        const escapedVal = escapeCssAttributeValue(String(value));
        await this.page
          .locator(`input[type="radio"][name="${escapedName}"][value="${escapedVal}"]`)
          .first()
          .check({ timeout: 10000 });
        return;
      }
      await this.page.getByLabel(String(value), { exact: false }).first().check({ timeout: 10000 });
      return;
    }

    const locator = resolveFieldLocator(this.page, field);
    if (field.type === 'select') {
      await locator.selectOption(String(value), { timeout: 10000 });
      return;
    }

    await locator.fill(String(value), { timeout: 10000 });
  }

  async uploadFile(field: DetectedField, filePath: string): Promise<void> {
    const locator = resolveFieldLocator(this.page, field);
    await locator.setInputFiles(filePath, { timeout: 15000 });
  }

  async readFieldValue(field: DetectedField): Promise<FieldReadbackResult> {
    if (field.type === 'file') {
      const locator = resolveFieldLocator(this.page, field);
      const count = await locator.evaluate((el) => {
        const input = el as { files?: { length: number } | null };
        return input.files ? input.files.length : 0;
      });
      return { filled: count > 0, fileCount: count };
    }

    if (field.type === 'checkbox') {
      const locator = resolveFieldLocator(this.page, field);
      const checked = await locator.isChecked({ timeout: 10000 });
      return { filled: checked, checked };
    }

    if (field.type === 'radio') {
      if (field.locatorHint.name) {
        const escapedName = escapeCssAttributeValue(field.locatorHint.name);
        const radios = this.page.locator(`input[type="radio"][name="${escapedName}"]:checked`);
        const count = await radios.count();
        if (count === 0) {
          return { filled: false };
        }
        const val = await radios.first().inputValue({ timeout: 10000 });
        return { filled: true, value: val };
      }
      return { filled: false };
    }

    const locator = resolveFieldLocator(this.page, field);
    const val = await locator.inputValue({ timeout: 10000 });
    return { filled: val.length > 0, value: val };
  }

  async clickButton(button: DetectedButton): Promise<void> {
    if (button.kind === 'submit') {
      throw new SubmissionNotApprovedError();
    }
    await this.page
      .getByRole('button', { name: button.label, exact: false })
      .first()
      .click({ timeout: 10000 });
  }

  async waitForTransition(previousStepKey: string, timeoutMs: number): Promise<void> {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      const current = await inspectPageForm(this.page);
      if (current.stepKey !== previousStepKey) {
        return;
      }
      await this.page.waitForTimeout(100);
    }
  }
}
