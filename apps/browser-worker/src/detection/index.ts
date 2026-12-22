export {
  extractRawFormDom,
  type RawExtractedButton,
  type RawExtractedField,
  type RawExtractedForm,
  type RawExtractedOption,
} from './dom-extractor.js';
export {
  buildFormSnapshotFromRaw,
  diffFormSnapshots,
  inspectPageForm,
  reinspectForm,
  type InspectablePage,
} from './form-detector.js';
export {
  classifyButtonKind,
  computeSnapshotId,
  computeStableButtonId,
  computeStableFieldId,
  normalizeFieldType,
  sanitizeSafeStepKey,
  sanitizeText,
} from './sanitizer.js';
