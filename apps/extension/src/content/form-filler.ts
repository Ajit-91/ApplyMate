import type {
  EducationEntry,
  ExperienceEntry,
  ExtensionFieldFillItem,
} from '@applymate/shared-types';
import { isElementVisible } from './dom-extractor';

export interface ResumeAttachmentPayload {
  filename: string;
  base64: string;
}

export interface FillOutcome {
  fieldId: string;
  label: string;
  status: 'FILLED' | 'SKIPPED' | 'NEEDS_MANUAL';
  reason?: string;
}

const APPLY_LINK_PATTERN = /^apply(\s+now|\s+for\s+this\s+(job|position|role))?$/i;
const ADD_EXPERIENCE_PATTERN =
  /^\+?\s*add\s+(employer|experience|work(\s+experience|\s+history)?|position|employment)/i;
const ADD_EDUCATION_PATTERN = /^\+?\s*add\s+(education|qualification|academic|school|degree)/i;
const RESUME_HINT_PATTERN = /resume|curriculum|cv|upload|file|attachment/i;

function escapeAttr(val: string): string {
  return val.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
}

function setNativeValue(
  el: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement,
  value: string,
): void {
  const proto =
    el instanceof HTMLTextAreaElement
      ? HTMLTextAreaElement.prototype
      : el instanceof HTMLSelectElement
        ? HTMLSelectElement.prototype
        : HTMLInputElement.prototype;
  const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
  if (setter) {
    setter.call(el, value);
  } else {
    el.value = value;
  }
  el.dispatchEvent(new Event('input', { bubbles: true }));
  el.dispatchEvent(new Event('change', { bubbles: true }));
  el.dispatchEvent(new Event('blur', { bubbles: true }));
}

function setNativeChecked(el: HTMLInputElement, checked: boolean): void {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'checked')?.set;
  if (setter) {
    setter.call(el, checked);
  } else {
    el.checked = checked;
  }
  el.dispatchEvent(new Event('input', { bubbles: true }));
  el.dispatchEvent(new Event('change', { bubbles: true }));
}

function locateFieldElement(item: ExtensionFieldFillItem): Element | null {
  const { htmlId, name } = item.locatorHint;
  if (htmlId) {
    const byId = document.getElementById(htmlId);
    if (byId) return byId;
  }
  if (name) {
    const escaped = escapeAttr(name);
    const byName = document.querySelector(
      `input[name="${escaped}"], textarea[name="${escaped}"], select[name="${escaped}"]`,
    );
    if (byName) return byName;
  }
  return null;
}

function highlightNeedsManual(el: Element | null): void {
  if (el && el instanceof HTMLElement && isElementVisible(el)) {
    el.style.outline = '2px solid #f59e0b';
    el.style.outlineOffset = '2px';
  }
}

export function revealHiddenApplicationForm(): boolean {
  const controls = Array.from(document.querySelectorAll('a, button'));
  for (const el of controls) {
    if (!isElementVisible(el)) continue;
    const text = (el.textContent ?? '').replace(/\s+/g, ' ').trim();
    if (APPLY_LINK_PATTERN.test(text)) {
      (el as HTMLElement).click();
      return true;
    }
  }
  return false;
}

function base64ToBytes(base64: string): Uint8Array<ArrayBuffer> {
  const binary = atob(base64);
  const buffer = new ArrayBuffer(binary.length);
  const bytes = new Uint8Array(buffer);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function acceptsPdf(acceptAttr: string | null): boolean {
  if (!acceptAttr || acceptAttr.trim().length === 0) return true;
  const lower = acceptAttr.toLowerCase();
  return lower.includes('pdf') || lower.includes('*/*') || lower.includes('application/*');
}

function attachResumePdf(attachment: ResumeAttachmentPayload): FillOutcome | null {
  const inputs = Array.from(
    document.querySelectorAll('form input[type="file"], input[type="file"]'),
  ) as HTMLInputElement[];
  if (inputs.length === 0) return null;

  const eligible = inputs.filter((el) => !el.disabled && acceptsPdf(el.getAttribute('accept')));
  if (eligible.length === 0) return null;

  const preferred =
    eligible.find((el) =>
      RESUME_HINT_PATTERN.test(
        `${el.id} ${el.name} ${el.getAttribute('aria-label') ?? ''} ${el.closest('label')?.textContent ?? ''} ${el.parentElement?.textContent ?? ''}`,
      ),
    ) ??
    eligible.find((el) => Boolean(el.closest('form'))) ??
    (eligible.length === 1 ? eligible[0] : undefined);

  if (!preferred) return null;

  try {
    const bytes = base64ToBytes(attachment.base64);
    const file = new File([bytes], attachment.filename || 'resume.pdf', {
      type: 'application/pdf',
    });
    const dt = new DataTransfer();
    dt.items.add(file);
    preferred.files = dt.files;
    preferred.dispatchEvent(new Event('input', { bubbles: true }));
    preferred.dispatchEvent(new Event('change', { bubbles: true }));
    const ok = Boolean(preferred.files && preferred.files.length > 0);
    return {
      fieldId: 'resume-upload',
      label: `Resume (${attachment.filename})`,
      status: ok ? 'FILLED' : 'NEEDS_MANUAL',
      ...(ok ? {} : { reason: 'Site blocked programmatic file attachment' }),
    };
  } catch {
    return {
      fieldId: 'resume-upload',
      label: `Resume (${attachment.filename})`,
      status: 'NEEDS_MANUAL',
      reason: 'Could not attach resume automatically',
    };
  }
}

async function clickAddControl(pattern: RegExp, currentCount: () => number, desired: number) {
  for (let attempt = 0; attempt < desired; attempt += 1) {
    if (currentCount() >= desired) return;
    const btn = Array.from(document.querySelectorAll('button, a')).find((el) => {
      if (!isElementVisible(el)) return false;
      return pattern.test((el.textContent ?? '').replace(/\s+/g, ' ').trim());
    }) as HTMLElement | undefined;
    if (!btn) return;
    btn.click();
    await new Promise((r) => setTimeout(r, 350));
  }
}

function queryVisible(selectors: string[]): Array<HTMLInputElement | HTMLTextAreaElement> {
  return Array.from(document.querySelectorAll(selectors.join(', '))).filter((el) =>
    isElementVisible(el),
  ) as Array<HTMLInputElement | HTMLTextAreaElement>;
}

function isPresent(val: string | undefined): boolean {
  return Boolean(val && /^(present|current)$/i.test(val.trim()));
}

async function fillRepeatingSections(
  experience: readonly ExperienceEntry[],
  education: readonly EducationEntry[],
): Promise<FillOutcome[]> {
  const outcomes: FillOutcome[] = [];

  const expList = experience.slice(0, 5);
  if (expList.length > 0) {
    const companySel = [
      'input[name*="positions"][name*="company"]',
      'input[name*="experience"][name*="company"]',
      'input[name*="employer"][name*="company"]',
    ];
    await clickAddControl(
      ADD_EXPERIENCE_PATTERN,
      () => queryVisible(companySel).length,
      expList.length,
    );

    const titles = queryVisible([
      'input[name*="positions"][name*="title"]',
      'input[name*="experience"][name*="title"]',
      'input[name*="positions"][name*="designation"]',
    ]);
    const companies = queryVisible(companySel);
    const starts = queryVisible([
      'input[name*="positions"][name*="start_date"]',
      'input[name*="experience"][name*="start"]',
    ]);
    const ends = queryVisible([
      'input[name*="positions"][name*="end_date"]',
      'input[name*="experience"][name*="end"]',
    ]);
    const currents = queryVisible([
      'input[type="checkbox"][name*="positions"][name*="is_current"]',
      'input[type="checkbox"][name*="experience"][name*="current"]',
    ]) as HTMLInputElement[];
    const summaries = queryVisible([
      'textarea[name*="positions"][name*="summary"]',
      'textarea[name*="positions"][name*="description"]',
      'textarea[name*="experience"][name*="summary"]',
      'textarea[name*="experience"][name*="description"]',
    ]);

    const count = Math.min(expList.length, companies.length);
    for (let i = 0; i < count; i += 1) {
      const e = expList[i]!;
      const current = Boolean(e.currentlyWorking) || isPresent(e.endDate);
      if (titles[i] && e.title) {
        setNativeValue(titles[i]!, e.title);
        outcomes.push({
          fieldId: `exp-${i}-title`,
          label: `Employer #${i + 1} Designation`,
          status: 'FILLED',
        });
      }
      if (companies[i] && e.company) {
        setNativeValue(companies[i]!, e.company);
        outcomes.push({
          fieldId: `exp-${i}-company`,
          label: `Employer #${i + 1} Company`,
          status: 'FILLED',
        });
      }
      if (starts[i] && e.startDate) {
        setNativeValue(starts[i]!, e.startDate);
        outcomes.push({
          fieldId: `exp-${i}-start`,
          label: `Employer #${i + 1} Start date`,
          status: 'FILLED',
        });
      }
      if (currents[i]) {
        setNativeChecked(currents[i]!, current);
        outcomes.push({
          fieldId: `exp-${i}-current`,
          label: `Employer #${i + 1} Currently work here`,
          status: 'FILLED',
        });
      }
      if (!current && ends[i] && e.endDate) {
        setNativeValue(ends[i]!, e.endDate);
        outcomes.push({
          fieldId: `exp-${i}-end`,
          label: `Employer #${i + 1} End date`,
          status: 'FILLED',
        });
      }
      if (summaries[i] && e.description) {
        setNativeValue(summaries[i]!, e.description);
        outcomes.push({
          fieldId: `exp-${i}-summary`,
          label: `Employer #${i + 1} Summary`,
          status: 'FILLED',
        });
      }
    }
  }

  const eduList = education.slice(0, 5);
  if (eduList.length > 0) {
    const schoolSel = [
      'input[name*="qualifications"][name*="school"]',
      'input[name*="education"][name*="school"]',
      'input[name*="education"][name*="institution"]',
      'input[name*="education"][name*="college"]',
    ];
    await clickAddControl(
      ADD_EDUCATION_PATTERN,
      () => queryVisible(schoolSel).length,
      eduList.length,
    );

    const degrees = queryVisible([
      'input[name*="qualifications"][name*="degree"]',
      'input[name*="education"][name*="degree"]',
    ]);
    const fieldsOfStudy = queryVisible([
      'input[name*="qualifications"][name*="field_of_study"]',
      'input[name*="education"][name*="field"]',
      'input[name*="education"][name*="major"]',
    ]);
    const schools = queryVisible(schoolSel);
    const starts = queryVisible([
      'input[name*="qualifications"][name*="start_date"]',
      'input[name*="education"][name*="start"]',
    ]);
    const ends = queryVisible([
      'input[name*="qualifications"][name*="end_date"]',
      'input[name*="education"][name*="end"]',
    ]);
    const currents = queryVisible([
      'input[type="checkbox"][name*="qualifications"][name*="is_current"]',
      'input[type="checkbox"][name*="education"][name*="current"]',
    ]) as HTMLInputElement[];
    const grades = queryVisible([
      'input[name*="qualifications"][name*="grade"]',
      'input[name*="education"][name*="gpa"]',
      'input[name*="education"][name*="grade"]',
    ]);

    const count = Math.min(eduList.length, schools.length);
    for (let i = 0; i < count; i += 1) {
      const e = eduList[i]!;
      const current = Boolean(e.currentlyStudying) || isPresent(e.endDate);
      if (degrees[i] && e.degree) {
        setNativeValue(degrees[i]!, e.degree);
        outcomes.push({
          fieldId: `edu-${i}-degree`,
          label: `Education #${i + 1} Degree`,
          status: 'FILLED',
        });
      }
      if (fieldsOfStudy[i] && e.fieldOfStudy) {
        setNativeValue(fieldsOfStudy[i]!, e.fieldOfStudy);
        outcomes.push({
          fieldId: `edu-${i}-field`,
          label: `Education #${i + 1} Field of study`,
          status: 'FILLED',
        });
      }
      if (schools[i] && e.institution) {
        setNativeValue(schools[i]!, e.institution);
        outcomes.push({
          fieldId: `edu-${i}-school`,
          label: `Education #${i + 1} School`,
          status: 'FILLED',
        });
      }
      if (starts[i] && e.startDate) {
        setNativeValue(starts[i]!, e.startDate);
        outcomes.push({
          fieldId: `edu-${i}-start`,
          label: `Education #${i + 1} Start date`,
          status: 'FILLED',
        });
      }
      if (currents[i]) {
        setNativeChecked(currents[i]!, current);
        outcomes.push({
          fieldId: `edu-${i}-current`,
          label: `Education #${i + 1} Currently studying`,
          status: 'FILLED',
        });
      }
      if (!current && ends[i] && e.endDate) {
        setNativeValue(ends[i]!, e.endDate);
        outcomes.push({
          fieldId: `edu-${i}-end`,
          label: `Education #${i + 1} End date`,
          status: 'FILLED',
        });
      }
      if (grades[i] && e.gpa) {
        setNativeValue(grades[i]!, e.gpa);
        outcomes.push({
          fieldId: `edu-${i}-gpa`,
          label: `Education #${i + 1} Grade / GPA`,
          status: 'FILLED',
        });
      }
    }
  }

  return outcomes;
}

export async function applyFillPlan(params: {
  items: readonly ExtensionFieldFillItem[];
  experience: readonly ExperienceEntry[];
  education: readonly EducationEntry[];
  resumeAttachment?: ResumeAttachmentPayload;
}): Promise<FillOutcome[]> {
  const outcomes: FillOutcome[] = [];

  for (const item of params.items) {
    if (item.fieldType === 'file') {
      continue; // Handled via attachResumePdf below (supports hidden dropzones too).
    }
    if (item.fieldType === 'password') {
      outcomes.push({
        fieldId: item.fieldId,
        label: item.label,
        status: 'SKIPPED',
        reason: 'Password skipped',
      });
      continue;
    }

    const el = locateFieldElement(item);
    if (item.resolvedValue === null || item.resolvedValue === undefined) {
      if (item.required) highlightNeedsManual(el);
      outcomes.push({
        fieldId: item.fieldId,
        label: item.label,
        status: 'NEEDS_MANUAL',
        ...(item.reason ? { reason: item.reason } : {}),
      });
      continue;
    }

    if (!el) {
      outcomes.push({
        fieldId: item.fieldId,
        label: item.label,
        status: 'NEEDS_MANUAL',
        reason: 'Element not found',
      });
      continue;
    }

    if (item.fieldType === 'checkbox' && el instanceof HTMLInputElement) {
      setNativeChecked(el, Boolean(item.resolvedValue));
      outcomes.push({ fieldId: item.fieldId, label: item.label, status: 'FILLED' });
      continue;
    }

    if (item.fieldType === 'radio' && item.locatorHint.name) {
      const escapedName = escapeAttr(item.locatorHint.name);
      const escapedVal = escapeAttr(String(item.resolvedValue));
      const target = document.querySelector(
        `input[type="radio"][name="${escapedName}"][value="${escapedVal}"]`,
      ) as HTMLInputElement | null;
      if (target) {
        setNativeChecked(target, true);
        outcomes.push({ fieldId: item.fieldId, label: item.label, status: 'FILLED' });
      } else {
        highlightNeedsManual(el);
        outcomes.push({
          fieldId: item.fieldId,
          label: item.label,
          status: 'NEEDS_MANUAL',
          reason: 'Matching option not found',
        });
      }
      continue;
    }

    if (el instanceof HTMLSelectElement) {
      const val = String(item.resolvedValue).toLowerCase();
      const digitsOnly = val.replace(/^\+/, '');
      const option =
        Array.from(el.options).find(
          (o) => o.value.toLowerCase() === val || o.text.toLowerCase() === val,
        ) ??
        (item.profileKey === 'personal.phoneCountryCode'
          ? Array.from(el.options).find(
              (o) =>
                o.value.toLowerCase() === digitsOnly ||
                o.text.toLowerCase().includes(val) ||
                o.value.toLowerCase().includes(val),
            )
          : undefined);
      if (option) {
        setNativeValue(el, option.value);
        outcomes.push({ fieldId: item.fieldId, label: item.label, status: 'FILLED' });
      } else {
        highlightNeedsManual(el);
        outcomes.push({
          fieldId: item.fieldId,
          label: item.label,
          status: 'NEEDS_MANUAL',
          reason: 'Matching option not found',
        });
      }
      continue;
    }

    if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) {
      setNativeValue(el, String(item.resolvedValue));
      outcomes.push({ fieldId: item.fieldId, label: item.label, status: 'FILLED' });
      continue;
    }

    highlightNeedsManual(el);
    outcomes.push({ fieldId: item.fieldId, label: item.label, status: 'NEEDS_MANUAL' });
  }

  if (params.experience.length > 0 || params.education.length > 0) {
    outcomes.push(...(await fillRepeatingSections(params.experience, params.education)));
  }

  if (params.resumeAttachment) {
    const resumeOutcome = attachResumePdf(params.resumeAttachment);
    if (resumeOutcome) {
      outcomes.push(resumeOutcome);
    }
  }

  return outcomes;
}
