import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { Writable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import {
  FormExecutionEngine,
  type CheckpointStore,
  type EventPublisher,
} from '@applymate/automation-engine';
import { createLogger } from '@applymate/logger';
import type {
  AutomationEvent,
  FormSnapshot,
  TaskCheckpoint,
  UserProfile,
} from '@applymate/shared-types';
import { getChromiumArgs } from '../browser/playwright-launcher.js';
import { PlaywrightFormPageDriver } from './playwright-page-driver.js';

const fixturePath = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../../../tests/fixtures/forms/multi-step-application.html',
);

async function runEngineFixture(): Promise<void> {
  const { chromium } = await import('playwright');
  const html = await readFile(fixturePath, 'utf8');

  const tempDir = await mkdtemp(path.join(os.tmpdir(), 'applymate-engine-'));
  const pdfPath = path.join(tempDir, 'synthetic-resume.pdf');
  await writeFile(pdfPath, '%PDF-1.7\n%synthetic\n%%EOF');

  const server = createServer((_req, res) => {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(html);
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  const formUrl = `http://127.0.0.1:${port}/apply`;

  let profile: UserProfile = {
    userId: 'user-synthetic',
    personal: {
      fullName: 'Synthetic Candidate',
      email: 'candidate@example.test',
      phone: '+1-555-0100',
      githubUrl: 'https://github.example/synthetic',
      summary: 'Synthetic software engineer profile for fixture test.',
    },
    education: [],
    experience: [],
    skills: [],
    projects: [],
    customAnswers: [],
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };

  const checkpoints: TaskCheckpoint[] = [];
  const checkpointStore: CheckpointStore = {
    async save(cp) {
      const cloned = structuredClone(cp);
      checkpoints.push(cloned);
      return cloned;
    },
    async loadLatest(taskId) {
      const matching = checkpoints.filter((c) => c.taskId === taskId);
      return matching.length > 0 ? structuredClone(matching[matching.length - 1]!) : null;
    },
  };

  const events: AutomationEvent[] = [];
  const eventPublisher: EventPublisher = {
    async publish(event) {
      events.push(event);
    },
  };

  const logger = createLogger({
    service: 'engine-fixture-test',
    level: 'silent',
    destination: new Writable({
      write(_c, _e, cb) {
        cb();
      },
    }),
  });

  const mappingProvider = {
    async mapFormSnapshot(snapshot: FormSnapshot) {
      return {
        rejectedCount: 0,
        telemetry: { provider: 'fixture-mock', model: 'mock', latencyMs: 1 },
        suggestions: snapshot.fields.map((f) => {
          const map: Record<string, string> = {
            fullName: 'personal.fullName',
            email: 'personal.email',
            phone: 'personal.phone',
            githubUrl: 'personal.githubUrl',
            summary: 'personal.summary',
          };
          const key = f.locatorHint.name ? map[f.locatorHint.name] : undefined;
          return {
            fieldId: f.fieldId,
            profileKey: key ?? null,
            mappingKind: key ? ('DIRECT' as const) : ('UNRESOLVED' as const),
            confidence: key ? 0.99 : 0,
            requiresReview: !key,
          };
        }),
      };
    },
  };

  const engine = new FormExecutionEngine({
    profileProvider: { getProfile: async () => profile },
    resumeProvider: {
      getResumeFileHandle: async () => ({
        filePath: pdfPath,
        cleanup: async () => {},
      }),
    },
    mappingProvider,
    checkpointStore,
    eventPublisher,
    logger,
  });

  const browser = await chromium.launch({ headless: true, args: getChromiumArgs() });
  try {
    // Run 1: Multi-step fill -> upload resume -> stop at READY_FOR_REVIEW (never submit!)
    const ctx1 = await browser.newContext();
    const page1 = await ctx1.newPage();
    await page1.goto(formUrl);

    const run1 = await engine.run({
      taskId: 'task-e2e-1',
      userId: 'user-synthetic',
      applicationUrl: formUrl,
      driver: new PlaywrightFormPageDriver(page1),
      selectedResumeId: 'resume-1',
      browserSessionId: 'session-1',
    });

    assert.equal(run1.status, 'READY_FOR_REVIEW');
    const submitClicked1 = await page1.evaluate(
      () => (globalThis as unknown as { __SUBMIT_CLICKED__: boolean }).__SUBMIT_CLICKED__,
    );
    assert.equal(submitClicked1, false);
    assert.equal(run1.checkpoint.steps.length, 2);
    assert.equal(await page1.inputValue('#summary'), profile.personal.summary);

    // Simulate browser crash: destroy context 1 completely!
    await ctx1.close();

    // Update user profile before resuming!
    profile = {
      ...profile,
      personal: {
        ...profile.personal,
        phone: '+1-555-0199',
      },
    };

    // Run 2: Resume in a brand-new context (fresh empty DOM) -> must refill updated phone & stop safely
    const ctx2 = await browser.newContext();
    const page2 = await ctx2.newPage();
    await page2.goto(formUrl);

    const run2 = await engine.resume({
      taskId: 'task-e2e-1',
      userId: 'user-synthetic',
      applicationUrl: formUrl,
      driver: new PlaywrightFormPageDriver(page2),
      selectedResumeId: 'resume-1',
      browserSessionId: 'session-2',
    });

    assert.equal(run2.status, 'READY_FOR_REVIEW');
    assert.ok(run2.checkpoint.version > run1.checkpoint.version);
    const submitClicked2 = await page2.evaluate(
      () => (globalThis as unknown as { __SUBMIT_CLICKED__: boolean }).__SUBMIT_CLICKED__,
    );
    assert.equal(submitClicked2, false);

    // Verify zero PII leaked into checkpoints or events!
    const dumped = JSON.stringify({ checkpoints, events });
    assert.ok(!dumped.includes('Synthetic Candidate'));
    assert.ok(!dumped.includes('candidate@example.test'));
    assert.ok(!dumped.includes('+1-555-0100'));
    assert.ok(!dumped.includes('+1-555-0199'));

    await ctx2.close();
    console.log(
      JSON.stringify({
        ok: true,
        run1Status: run1.status,
        run1Steps: run1.checkpoint.steps.length,
        run2Status: run2.status,
        checkpointCount: checkpoints.length,
        eventCount: events.length,
        submitClicked: false,
        piiInCheckpointsOrEvents: false,
      }),
    );
  } finally {
    await browser.close();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await rm(tempDir, { recursive: true, force: true });
  }
}

void runEngineFixture();
