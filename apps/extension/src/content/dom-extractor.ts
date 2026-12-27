import type {
  DetectedButton,
  DetectedButtonKind,
  DetectedField,
  DetectedFieldOption,
  DetectedFieldType,
  FormSnapshot,
} from '@applymate/shared-types';

async function shortHexHash(input: string): Promise<string> {
  const bytes = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest))
    .slice(0, 8)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function cleanText(raw: string | null | undefined): string {
  return (raw ?? '').replace(/\s+/g, ' ').trim();
}

export function isElementVisible(el: Element): boolean {
  if (el.hasAttribute('hidden') || el.getAttribute('aria-hidden') === 'true') {
    return false;
  }
  let cur: Element | null = el;
  while (cur) {
    const style = window.getComputedStyle(cur);
    if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') {
      return false;
    }
    cur = cur.parentElement;
  }
  const rect = el.getBoundingClientRect();
  return rect.width > 0 && rect.height > 0;
}

function getLabelByFor(id: string): string {
  if (!id) return '';
  const labels = document.querySelectorAll('label');
  for (const label of labels) {
    if (label.getAttribute('for') === id && isElementVisible(label)) {
      return cleanText(label.textContent);
    }
  }
  return '';
}

function getAriaLabelledBy(el: Element): string {
  const ids = cleanText(el.getAttribute('aria-labelledby'));
  if (!ids) return '';
  return ids
    .split(/\s+/)
    .map((id) => cleanText(document.getElementById(id)?.textContent))
    .filter(Boolean)
    .join(' ');
}

function getControlLabel(el: Element): string {
  const aria = cleanText(el.getAttribute('aria-label'));
  if (aria) return aria;
  const labelledBy = getAriaLabelledBy(el);
  if (labelledBy) return labelledBy;
  const forLabel = getLabelByFor(el.id);
  if (forLabel) return forLabel;
  const wrapping = el.closest('label');
  if (wrapping && isElementVisible(wrapping)) {
    const t = cleanText(wrapping.textContent);
    if (t) return t;
  }
  const placeholder = cleanText(el.getAttribute('placeholder'));
  if (placeholder) return placeholder;
  return cleanText(el.getAttribute('name')) || cleanText(el.id);
}

function classifyFieldType(el: Element): DetectedFieldType {
  const tag = el.tagName.toLowerCase();
  if (tag === 'textarea') return 'textarea';
  if (tag === 'select') return 'select';
  if (tag === 'input') {
    const t = (el.getAttribute('type') ?? 'text').toLowerCase();
    const map: Record<string, DetectedFieldType> = {
      text: 'text',
      email: 'email',
      tel: 'tel',
      url: 'url',
      number: 'number',
      date: 'date',
      radio: 'radio',
      checkbox: 'checkbox',
      file: 'file',
      password: 'password',
    };
    return map[t] ?? 'unsupported';
  }
  return 'unsupported';
}

function classifyButtonKind(label: string, htmlType: string): DetectedButtonKind {
  const lower = label.toLowerCase();
  if (htmlType === 'submit' && !/\b(next|continue|back|prev)\b/.test(lower)) return 'submit';
  if (/\b(submit|apply\s+now|send\s+application|complete\s+application)\b/.test(lower)) {
    return 'submit';
  }
  if (/\b(next|continue|proceed)\b/.test(lower)) return 'next';
  if (/\b(prev|previous|back)\b/.test(lower)) return 'previous';
  if (/\b(save\s+draft|save\s+for\s+later)\b/.test(lower)) return 'save_draft';
  return 'other';
}

export function humanizeLabel(label: string | undefined, fallback: string): string {
  const raw = label?.trim();
  if (!raw) return fallback;
  let candidate = raw;
  if (candidate.includes('[') && candidate.includes(']')) {
    const parts = candidate
      .split(/[[\]]+/)
      .map((p) => p.trim())
      .filter(Boolean);
    candidate = parts[parts.length - 1] ?? raw;
  }
  const spaced = candidate
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return spaced ? spaced.charAt(0).toUpperCase() + spaced.slice(1) : fallback;
}

/**
 * Strictly read-only DOM extraction for Chrome Extension.
 * Never reads input `.value` text, cookies, storage, or passwords.
 */
export async function extractFormSnapshot(): Promise<FormSnapshot> {
  const forms = Array.from(document.querySelectorAll('form'));
  const heading = Array.from(
    document.querySelectorAll('form h1, form h2, main h1, main h2, h1, h2'),
  ).find((el) => isElementVisible(el));
  const stepTitle = (cleanText(heading?.textContent) || cleanText(document.title)).slice(0, 200);

  const controls = Array.from(document.querySelectorAll('input, textarea, select'));
  const fields: DetectedField[] = [];
  const seenRadios = new Set<string>();

  for (let idx = 0; idx < controls.length; idx += 1) {
    const el = controls[idx]!;
    const tag = el.tagName.toLowerCase();
    const rawType = tag === 'input' ? (el.getAttribute('type') ?? 'text').toLowerCase() : '';

    if (tag === 'input' && ['hidden', 'submit', 'button', 'reset', 'image'].includes(rawType)) {
      continue;
    }
    const form = el.closest('form');
    const isHiddenFileInput =
      tag === 'input' &&
      rawType === 'file' &&
      !(el as HTMLInputElement).disabled &&
      (Boolean(form && isElementVisible(form)) ||
        Boolean(el.parentElement && isElementVisible(el.parentElement)) ||
        Boolean(
          el.parentElement?.parentElement && isElementVisible(el.parentElement.parentElement),
        ));
    if (!isElementVisible(el) && !isHiddenFileInput) {
      continue;
    }

    const formIndex = form ? Math.max(0, forms.indexOf(form)) : 0;
    const htmlId = cleanText(el.id);
    const name = cleanText(el.getAttribute('name'));
    const rawLabel = getControlLabel(el);
    const wrapperFileLabel =
      rawType === 'file'
        ? cleanText(el.closest('label')?.textContent) ||
          cleanText(el.parentElement?.textContent) ||
          'Resume upload'
        : '';
    const useWrapperForFile =
      rawType === 'file' &&
      wrapperFileLabel.length > 0 &&
      /resume|curriculum|\bcv\b|upload/i.test(wrapperFileLabel);
    const label = (useWrapperForFile ? wrapperFileLabel : rawLabel || wrapperFileLabel).slice(
      0,
      240,
    );
    const fieldType = classifyFieldType(el);

    if (tag === 'input' && rawType === 'radio' && name) {
      const groupKey = `${formIndex}:${name}`;
      if (seenRadios.has(groupKey)) continue;
      seenRadios.add(groupKey);

      const radios = controls.filter(
        (other) =>
          other.tagName.toLowerCase() === 'input' &&
          (other.getAttribute('type') ?? '').toLowerCase() === 'radio' &&
          cleanText(other.getAttribute('name')) === name &&
          isElementVisible(other),
      ) as HTMLInputElement[];

      const options: DetectedFieldOption[] = radios.map((r) => ({
        value: cleanText(r.value).slice(0, 200),
        label: getControlLabel(r).slice(0, 200) || cleanText(r.value).slice(0, 200),
      }));

      const fieldId = `fld_${await shortHexHash(`${formIndex}|radio|${name}`)}`;
      fields.push({
        fieldId,
        type: 'radio',
        supported: true,
        label,
        required: radios.some((r) => r.required || r.getAttribute('aria-required') === 'true'),
        disabled: radios.every((r) => r.disabled),
        readOnly: false,
        visible: true,
        options,
        hasValue: radios.some((r) => r.checked),
        locatorHint: {
          ...(htmlId ? { htmlId: htmlId.slice(0, 120) } : {}),
          name: name.slice(0, 120),
          ...(label ? { label } : {}),
          formIndex,
        },
      });
      continue;
    }

    let options: DetectedFieldOption[] | undefined;
    if (tag === 'select') {
      const selectEl = el as HTMLSelectElement;
      options = Array.from(selectEl.options)
        .filter((o) => !o.disabled && o.value !== '')
        .slice(0, 200)
        .map((o) => ({
          value: cleanText(o.value).slice(0, 200),
          label: cleanText(o.text).slice(0, 200),
        }));
    }

    const inputEl = el as HTMLInputElement;
    const hasValue =
      fieldType === 'password'
        ? false
        : fieldType === 'checkbox'
          ? Boolean(inputEl.checked)
          : fieldType === 'file'
            ? Boolean(inputEl.files && inputEl.files.length > 0)
            : Boolean(inputEl.value && inputEl.value.length > 0);

    const fieldId = `fld_${await shortHexHash(`${formIndex}|${fieldType}|${htmlId}|${name}|${label}|${idx}`)}`;
    fields.push({
      fieldId,
      type: fieldType,
      supported: fieldType !== 'unsupported' && fieldType !== 'password',
      ...(fieldType === 'password'
        ? { unsupportedReason: 'PASSWORD_FIELD' }
        : fieldType === 'unsupported'
          ? { unsupportedReason: 'UNSUPPORTED_CONTROL' }
          : {}),
      label,
      required: Boolean(inputEl.required) || el.getAttribute('aria-required') === 'true',
      disabled: Boolean(inputEl.disabled) || el.getAttribute('aria-disabled') === 'true',
      readOnly: Boolean(inputEl.readOnly),
      visible: true,
      ...(options ? { options } : {}),
      hasValue,
      locatorHint: {
        ...(htmlId ? { htmlId: htmlId.slice(0, 120) } : {}),
        ...(name ? { name: name.slice(0, 120) } : {}),
        ...(label ? { label } : {}),
        formIndex,
        nthOfType: idx,
      },
    });
  }

  const buttonEls = Array.from(
    document.querySelectorAll('button, input[type="submit"], input[type="button"]'),
  );
  const buttons: DetectedButton[] = [];
  for (let i = 0; i < buttonEls.length; i += 1) {
    const el = buttonEls[i]!;
    if (!isElementVisible(el)) continue;
    const label = (
      cleanText(el.textContent) ||
      cleanText(el.getAttribute('value')) ||
      cleanText(el.getAttribute('aria-label'))
    ).slice(0, 160);
    if (!label) continue;
    const htmlType = (el.getAttribute('type') ?? '').toLowerCase();
    const kind = classifyButtonKind(label, htmlType);
    const buttonId = `btn_${await shortHexHash(`${i}|${kind}|${label}`)}`;
    buttons.push({
      buttonId,
      label,
      kind,
      disabled: Boolean((el as HTMLButtonElement).disabled),
      visible: true,
    });
  }

  const stepKey = `${location.pathname.toLowerCase()}:${
    stepTitle
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .slice(0, 60) || 'step'
  }`.slice(0, 160);
  const snapshotId = `snp_${await shortHexHash(`${stepKey}|${fields.map((f) => f.fieldId).join(',')}`)}`;

  return {
    snapshotId,
    stepKey,
    stepTitle,
    fields: fields.slice(0, 300),
    buttons: buttons.slice(0, 100),
    hasPasswordField: fields.some((f) => f.type === 'password'),
    hasFileInput: document.querySelectorAll('input[type="file"]').length > 0,
    detectedAt: new Date().toISOString(),
  };
}
