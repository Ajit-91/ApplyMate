export interface RawExtractedOption {
  value: string;
  label: string;
}

export interface RawExtractedField {
  tagName: string;
  inputType?: string;
  role?: string;
  htmlId?: string;
  name?: string;
  label: string;
  description?: string;
  placeholder?: string;
  groupLabel?: string;
  required: boolean;
  disabled: boolean;
  readOnly: boolean;
  visible: boolean;
  accept?: string;
  multiple?: boolean;
  options?: RawExtractedOption[];
  validationMessage?: string;
  hasValue: boolean;
  formIndex: number;
}

export interface RawExtractedButton {
  label: string;
  htmlType?: string;
  disabled: boolean;
  visible: boolean;
  formIndex: number;
}

export interface RawExtractedForm {
  stepTitle: string;
  fields: RawExtractedField[];
  buttons: RawExtractedButton[];
}

/**
 * Self-contained browser-context extraction function passed to Playwright's `page.evaluate`.
 *
 * Security invariants:
 * - Strictly read-only DOM traversal (no eval, no mutations, no scripts/cookies/storage).
 * - Skips hidden inputs (`type="hidden"`), `display:none`, `visibility:hidden`, `aria-hidden="true"`,
 *   and zero-sized elements.
 * - NEVER reads raw `.value` text of any input; returns boolean `hasValue` only (always false for
 *   password inputs).
 */
export function extractRawFormDom(): RawExtractedForm {
  interface DomRectLike {
    width: number;
    height: number;
  }
  interface StyleLike {
    display: string;
    visibility: string;
    opacity: string;
  }
  interface ElLike {
    tagName: string;
    id: string;
    textContent: string | null;
    getAttribute(name: string): string | null;
    hasAttribute(name: string): boolean;
    getBoundingClientRect(): DomRectLike;
    closest(selector: string): ElLike | null;
    querySelector(selector: string): ElLike | null;
    querySelectorAll(selector: string): ArrayLike<ElLike>;
    parentElement: ElLike | null;
    nextElementSibling: ElLike | null;
    type?: string;
    name?: string;
    value?: string;
    checked?: boolean;
    required?: boolean;
    disabled?: boolean;
    readOnly?: boolean;
    multiple?: boolean;
    accept?: string;
    placeholder?: string;
    validationMessage?: string;
    files?: ArrayLike<unknown> | null;
    options?: ArrayLike<{ value: string; text: string; disabled?: boolean }>;
  }
  interface DocLike {
    title: string;
    querySelector(selector: string): ElLike | null;
    querySelectorAll(selector: string): ArrayLike<ElLike>;
    getElementById(id: string): ElLike | null;
  }
  interface WinLike {
    getComputedStyle(el: ElLike): StyleLike;
  }

  const doc = (globalThis as unknown as { document: DocLike }).document;
  const win = globalThis as unknown as WinLike;

  function isVisible(el: ElLike): boolean {
    if (el.hasAttribute('hidden')) return false;
    if (el.getAttribute('aria-hidden') === 'true') return false;
    let cur: ElLike | null = el;
    while (cur) {
      const style = win.getComputedStyle(cur);
      if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') {
        return false;
      }
      cur = cur.parentElement;
    }
    const rect = el.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0;
  }

  function cleanText(raw: string | null | undefined): string {
    return (raw ?? '').replace(/\s+/g, ' ').trim();
  }

  function getLabelByFor(id: string): string {
    if (!id) return '';
    const labels = Array.from(doc.querySelectorAll('label'));
    for (const label of labels) {
      if (label.getAttribute('for') === id && isVisible(label)) {
        return cleanText(label.textContent);
      }
    }
    return '';
  }

  function getAriaLabelledBy(el: ElLike): string {
    const ids = cleanText(el.getAttribute('aria-labelledby'));
    if (!ids) return '';
    const parts: string[] = [];
    for (const id of ids.split(' ')) {
      const target = doc.getElementById(id);
      if (target) {
        const text = cleanText(target.textContent);
        if (text) parts.push(text);
      }
    }
    return parts.join(' ');
  }

  function getAriaDescribedBy(el: ElLike): string {
    const ids = cleanText(el.getAttribute('aria-describedby'));
    if (!ids) return '';
    const parts: string[] = [];
    for (const id of ids.split(' ')) {
      const target = doc.getElementById(id);
      if (target && isVisible(target)) {
        const text = cleanText(target.textContent);
        if (text) parts.push(text);
      }
    }
    return parts.join(' ');
  }

  function getGroupLabel(el: ElLike): string {
    const fieldset = el.closest('fieldset');
    if (fieldset) {
      const legend = fieldset.querySelector('legend');
      if (legend && isVisible(legend)) {
        const text = cleanText(legend.textContent);
        if (text) return text;
      }
    }
    const radioGroup = el.closest('[role="radiogroup"], [role="group"]');
    if (radioGroup) {
      const label =
        cleanText(radioGroup.getAttribute('aria-label')) || getAriaLabelledBy(radioGroup);
      if (label) return label;
    }
    return '';
  }

  function getControlLabel(el: ElLike): string {
    const ariaLabel = cleanText(el.getAttribute('aria-label'));
    if (ariaLabel) return ariaLabel;
    const labelledBy = getAriaLabelledBy(el);
    if (labelledBy) return labelledBy;
    const forLabel = getLabelByFor(el.id);
    if (forLabel) return forLabel;
    const wrappingLabel = el.closest('label');
    if (wrappingLabel && isVisible(wrappingLabel)) {
      const text = cleanText(wrappingLabel.textContent);
      if (text) return text;
    }
    return '';
  }

  function getFormIndex(el: ElLike, forms: ElLike[]): number {
    const form = el.closest('form');
    if (!form) return 0;
    const idx = forms.indexOf(form);
    return idx >= 0 ? idx : 0;
  }

  function getValidationMessage(el: ElLike): string {
    const errId = cleanText(el.getAttribute('aria-errormessage'));
    if (errId) {
      const target = doc.getElementById(errId);
      if (target && isVisible(target)) {
        return cleanText(target.textContent);
      }
    }
    // Never include raw user input from value in validation text; read only browser validity string.
    if (typeof el.validationMessage === 'string' && el.validationMessage.trim().length > 0) {
      return cleanText(el.validationMessage);
    }
    return '';
  }

  const forms = Array.from(doc.querySelectorAll('form'));
  const headingCandidates = Array.from(
    doc.querySelectorAll('form h1, form h2, main h1, main h2, h1, h2'),
  );
  const headingEl = headingCandidates.find((el) => isVisible(el)) ?? null;
  const stepTitle = headingEl ? cleanText(headingEl.textContent) : cleanText(doc.title);

  const controls = Array.from(
    doc.querySelectorAll(
      'input, textarea, select, [role="combobox"], [role="listbox"], [role="textbox"], [role="checkbox"], [role="radio"]',
    ),
  );

  const fields: RawExtractedField[] = [];
  const seenRadioGroups = new Set<string>();

  for (const el of controls) {
    const tagName = el.tagName.toLowerCase();
    const inputType =
      tagName === 'input'
        ? (el.type ?? el.getAttribute('type') ?? 'text').toLowerCase()
        : undefined;

    // Never inspect hidden inputs, submit/button/reset inputs as data fields.
    if (tagName === 'input' && inputType) {
      if (['hidden', 'submit', 'button', 'reset', 'image'].includes(inputType)) {
        continue;
      }
    }

    if (!isVisible(el)) {
      continue;
    }

    const formIndex = getFormIndex(el, forms);
    const name = cleanText(el.name ?? el.getAttribute('name'));
    const htmlId = cleanText(el.id);
    const role = cleanText(el.getAttribute('role'));
    const groupLabel = getGroupLabel(el);

    // Group radio inputs sharing the same name within a form into one logical field.
    if (tagName === 'input' && inputType === 'radio' && name) {
      const radioKey = `${formIndex}:${name}`;
      if (seenRadioGroups.has(radioKey)) {
        continue;
      }
      seenRadioGroups.add(radioKey);

      const radios = controls.filter(
        (other) =>
          other.tagName.toLowerCase() === 'input' &&
          (other.type ?? other.getAttribute('type') ?? '').toLowerCase() === 'radio' &&
          cleanText(other.name ?? other.getAttribute('name')) === name &&
          getFormIndex(other, forms) === formIndex &&
          isVisible(other),
      );

      const options: RawExtractedOption[] = radios.map((radio) => ({
        value: cleanText(radio.value ?? radio.getAttribute('value')),
        label: getControlLabel(radio) || cleanText(radio.value ?? radio.getAttribute('value')),
      }));

      const anyChecked = radios.some((radio) => Boolean(radio.checked));
      const anyRequired = radios.some(
        (radio) => Boolean(radio.required) || radio.getAttribute('aria-required') === 'true',
      );
      const allDisabled = radios.every(
        (radio) => Boolean(radio.disabled) || radio.getAttribute('aria-disabled') === 'true',
      );
      const validationMessage = getValidationMessage(el);

      fields.push({
        tagName,
        inputType: 'radio',
        ...(role ? { role } : {}),
        ...(htmlId ? { htmlId } : {}),
        name,
        label: groupLabel || name,
        ...(groupLabel ? { groupLabel } : {}),
        required: anyRequired,
        disabled: allDisabled,
        readOnly: false,
        visible: true,
        options,
        ...(validationMessage ? { validationMessage } : {}),
        hasValue: anyChecked,
        formIndex,
      });
      continue;
    }

    const isPassword = tagName === 'input' && inputType === 'password';
    const isFile = tagName === 'input' && inputType === 'file';
    const isCheckbox = tagName === 'input' && inputType === 'checkbox';
    const isSelect = tagName === 'select';

    let hasValue = false;
    if (!isPassword) {
      if (isFile) {
        hasValue = Boolean(el.files && el.files.length > 0);
      } else if (isCheckbox) {
        hasValue = Boolean(el.checked);
      } else {
        hasValue = Boolean(typeof el.value === 'string' && el.value.length > 0);
      }
    }

    let options: RawExtractedOption[] | undefined;
    if (isSelect && el.options) {
      options = Array.from(el.options)
        .filter((opt) => !opt.disabled)
        .slice(0, 200)
        .map((opt) => ({
          value: cleanText(opt.value),
          label: cleanText(opt.text),
        }));
    }

    const description = getAriaDescribedBy(el);
    const placeholder = !isPassword
      ? cleanText(el.placeholder ?? el.getAttribute('placeholder'))
      : '';
    const validationMessage = !isPassword ? getValidationMessage(el) : '';
    const accept = isFile ? cleanText(el.accept ?? el.getAttribute('accept')) : '';
    const label = getControlLabel(el) || placeholder || name || htmlId || 'Untitled field';

    fields.push({
      tagName,
      ...(inputType ? { inputType } : {}),
      ...(role ? { role } : {}),
      ...(htmlId ? { htmlId } : {}),
      ...(name ? { name } : {}),
      label,
      ...(description ? { description } : {}),
      ...(placeholder ? { placeholder } : {}),
      ...(groupLabel ? { groupLabel } : {}),
      required: Boolean(el.required) || el.getAttribute('aria-required') === 'true',
      disabled: Boolean(el.disabled) || el.getAttribute('aria-disabled') === 'true',
      readOnly: Boolean(el.readOnly) || el.getAttribute('aria-readonly') === 'true',
      visible: true,
      ...(accept ? { accept } : {}),
      ...(isFile || isSelect ? { multiple: Boolean(el.multiple) } : {}),
      ...(options ? { options } : {}),
      ...(validationMessage ? { validationMessage } : {}),
      hasValue,
      formIndex,
    });
  }

  const buttonEls = Array.from(
    doc.querySelectorAll(
      'button, input[type="submit"], input[type="button"], input[type="reset"], a[role="button"]',
    ),
  );
  const buttons: RawExtractedButton[] = [];
  for (const el of buttonEls) {
    if (!isVisible(el)) continue;
    const tag = el.tagName.toLowerCase();
    const htmlType =
      tag === 'button' || tag === 'input'
        ? cleanText(el.type ?? el.getAttribute('type') ?? 'button').toLowerCase()
        : 'button';
    const label =
      cleanText(el.getAttribute('aria-label')) ||
      (tag === 'input'
        ? cleanText(el.value ?? el.getAttribute('value'))
        : cleanText(el.textContent));
    if (!label) continue;
    buttons.push({
      label,
      htmlType,
      disabled: Boolean(el.disabled) || el.getAttribute('aria-disabled') === 'true',
      visible: true,
      formIndex: getFormIndex(el, forms),
    });
  }

  return {
    stepTitle,
    fields,
    buttons,
  };
}
