import type {
  EducationEntry,
  ExperienceEntry,
  ExtensionFieldFillItem,
} from '@applymate/shared-types';
import { extractFormSnapshot } from './dom-extractor';
import {
  applyFillPlan,
  revealHiddenApplicationForm,
  type ResumeAttachmentPayload,
} from './form-filler';

type ContentMessage =
  | { type: 'APPLYMATE_SCAN_FORM' }
  | {
      type: 'APPLYMATE_FILL_FORM';
      items: ExtensionFieldFillItem[];
      experience: ExperienceEntry[];
      education: EducationEntry[];
      resumeAttachment?: ResumeAttachmentPayload;
    };

const flagKey = '__applymateContentLoaded';
const win = window as unknown as Record<string, boolean>;

if (!win[flagKey]) {
  win[flagKey] = true;

  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    const msg = message as ContentMessage;
    if (!msg || typeof msg !== 'object' || !('type' in msg)) {
      return false;
    }

    if (msg.type === 'APPLYMATE_SCAN_FORM') {
      void (async () => {
        let snapshot = await extractFormSnapshot();
        let revealed = false;
        const hasVisibleNonFileField = snapshot.fields.some((f) => f.type !== 'file');
        if (!hasVisibleNonFileField) {
          revealed = revealHiddenApplicationForm();
          if (revealed) {
            await new Promise((r) => setTimeout(r, 800));
            snapshot = await extractFormSnapshot();
          }
        }
        sendResponse({ ok: true, snapshot, revealed, pageUrl: location.href });
      })();
      return true;
    }

    if (msg.type === 'APPLYMATE_FILL_FORM') {
      void (async () => {
        const outcomes = await applyFillPlan({
          items: msg.items,
          experience: msg.experience,
          education: msg.education,
          ...(msg.resumeAttachment ? { resumeAttachment: msg.resumeAttachment } : {}),
        });
        sendResponse({ ok: true, outcomes });
      })();
      return true;
    }

    return false;
  });
}
