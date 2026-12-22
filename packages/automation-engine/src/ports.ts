import type {
  AutomationEvent,
  DetectedButton,
  DetectedField,
  FormReinspectionDiff,
  FormSnapshot,
  MappingResult,
  TaskCheckpoint,
  UserProfile,
} from '@applymate/shared-types';

export interface ProfileDataProvider {
  getProfile(userId: string): Promise<UserProfile>;
}

export interface ResumeFileHandle {
  filePath: string;
  cleanup: () => Promise<void>;
}

export interface ResumeFileProvider {
  getResumeFileHandle(userId: string, resumeId: string): Promise<ResumeFileHandle>;
}

export interface CheckpointStore {
  save(checkpoint: TaskCheckpoint): Promise<TaskCheckpoint>;
  loadLatest(taskId: string): Promise<TaskCheckpoint | null>;
}

export interface EventPublisher {
  publish(event: AutomationEvent): Promise<void>;
}

export interface FormMappingProvider {
  mapFormSnapshot(snapshot: FormSnapshot): Promise<MappingResult>;
}

export interface FieldReadbackResult {
  filled: boolean;
  value?: string;
  checked?: boolean;
  fileCount?: number;
}

/**
 * Browser control boundary implemented by PlaywrightFormPageDriver in apps/browser-worker
 * or by lightweight fakes in unit tests.
 */
export interface FormPageDriver {
  inspectForm(): Promise<FormSnapshot>;
  reinspectForm(
    previousSnapshot: FormSnapshot,
  ): Promise<{ snapshot: FormSnapshot; diff: FormReinspectionDiff }>;
  fillField(field: DetectedField, value: string | boolean): Promise<void>;
  uploadFile(field: DetectedField, filePath: string): Promise<void>;
  readFieldValue(field: DetectedField): Promise<FieldReadbackResult>;
  clickButton(button: DetectedButton): Promise<void>;
  waitForTransition(previousStepKey: string, timeoutMs: number): Promise<void>;
}
