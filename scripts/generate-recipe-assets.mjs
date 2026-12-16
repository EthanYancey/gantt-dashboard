import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { chromium } from '@playwright/test';

import { startServer } from '../skills/gantt-dashboard/scripts/lib/server.mjs';
import {
  addWorkspaceItem,
  addWorkspaceWorkflowReview,
  configureWorkspaceWorkflowProfile,
  confirmWorkspaceGoal,
  initWorkspace,
  mergeWorkspacePlan,
  updateWorkspace,
} from '../skills/gantt-dashboard/scripts/lib/workspace.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');
const OUT_DIR = path.join(ROOT, 'recipes', 'assets');
const SHOT_NOW = new Date('2026-12-16T12:00:00.000Z');

function write(file, text) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text, 'utf8');
}

async function initSyntheticProject(home, spec, startedAt) {
  await initWorkspace(home, {
    ...spec,
    sources: spec.sources ?? [{ kind: 'folder', path: '.' }],
    collectEvidence: false,
    now: new Date(startedAt),
  });
}

function updateTask(home, taskId, patch, at) {
  updateWorkspace(home, {
    taskId,
    ...patch,
    now: new Date(at),
  });
}

function addItem(home, kind, data, at) {
  addWorkspaceItem(home, kind, data, { now: new Date(at) });
}

const scenarios = [
  {
    slug: 'coding-project',
    name: 'Local Markdown Sync CLI',
    async build(home) {
      await initSyntheticProject(home, {
        name: 'Local Markdown Sync CLI',
        goal: 'Ship a local-first Markdown sync CLI with conflict-safe merges and signed release packaging.',
        inScope: ['CLI commands and local index', 'Conflict-safe merge engine', 'Windows and macOS release packaging'],
        outOfScope: ['Cloud hosting', 'Multi-tenant accounts', 'Mobile apps'],
        definitionOfDone: ['Core sync commands pass automated tests', 'Conflict simulation passes on divergent copies', 'Release archives install and run on Windows and macOS'],
        keyDecisions: ['Keep sync local-first with no hosted service', 'Use zero npm runtime dependencies'],
        preservedBehavior: ['Existing Markdown files remain user-editable'],
        plan: {
          stages: [
            {
              id: 'discovery',
              title: 'Discovery',
              tasks: [
                { id: 'D01', title: 'Confirm CLI contract', effort: 2, status: 'not_started' },
                { id: 'D02', title: 'Map local index schema', effort: 2, status: 'not_started' },
              ],
            },
            {
              id: 'core',
              title: 'Core build',
              tasks: [
                { id: 'C01', title: 'Build command parser', effort: 3, status: 'not_started' },
                { id: 'C02', title: 'Implement diff engine', effort: 4, status: 'not_started' },
                { id: 'C03', title: 'Add conflict-safe merge', effort: 5, status: 'not_started' },
                { id: 'C04', title: 'Write CLI integration tests', effort: 3, status: 'not_started' },
              ],
            },
            {
              id: 'release',
              title: 'Release',
              tasks: [
                { id: 'R01', title: 'Prepare cross-platform build', effort: 2, status: 'not_started' },
                { id: 'R02', title: 'Create Windows and macOS archives', effort: 3, status: 'not_started' },
                { id: 'R03', title: 'Run packaged smoke checks', effort: 2, status: 'not_started' },
              ],
            },
          ],
        },
      }, '2026-12-10T09:00:00.000Z');

      updateTask(home, 'D01', { status: 'done', note: 'CLI contract confirmed with examples' }, '2026-12-10T11:00:00.000Z');
      updateTask(home, 'D02', { status: 'done', note: 'Index schema documented' }, '2026-12-11T10:00:00.000Z');
      updateTask(home, 'C01', { status: 'done', note: 'Argument parsing and help implemented' }, '2026-12-12T14:00:00.000Z');
      updateTask(home, 'C02', { status: 'done', note: 'Diff engine merged with unit tests' }, '2026-12-13T15:00:00.000Z');
      updateTask(home, 'R01', { status: 'done', note: 'Cross-platform build script ready' }, '2026-12-14T10:00:00.000Z');
      updateTask(home, 'C03', { status: 'in_progress', progress: 65, note: 'Merge resolver handles both-sided edits' }, '2026-12-16T09:00:00.000Z');
      updateTask(home, 'C04', { status: 'in_progress', progress: 40, note: 'Core CLI integration cases passing' }, '2026-12-16T09:30:00.000Z');
      updateTask(home, 'R02', { status: 'blocked', progress: 25, note: 'Waiting for signing decision' }, '2026-12-15T16:00:00.000Z');

      configureWorkspaceWorkflowProfile(home, {
        profile: 'coding',
        confirm: true,
        now: new Date('2026-12-10T09:05:00.000Z'),
      });
      addWorkspaceWorkflowReview(home, {
        taskId: 'C02',
        standards: 'pass',
        spec: 'pass',
        risk: 'two-way',
        evidence: ['CLI integration tests passed'],
        note: 'Diff engine reviewed against the CLI contract',
        now: new Date('2026-12-13T17:00:00.000Z'),
      });
      addItem(home, 'requirement', { text: 'Zero runtime npm dependencies', taskId: 'C01', status: 'done' }, '2026-12-10T09:10:00.000Z');
      addItem(home, 'requirement', { text: 'Conflict merge preserves both sides', taskId: 'C03', status: 'in_progress' }, '2026-12-10T09:11:00.000Z');
      addItem(home, 'requirement', { text: 'Packaged build runs offline', taskId: 'R03', status: 'open' }, '2026-12-10T09:12:00.000Z');
      addItem(home, 'test', { name: 'npm test', command: 'npm test', status: 'passed', passedCount: 42, failedCount: 0 }, '2026-12-16T10:00:00.000Z');
      addItem(home, 'test', { name: 'packaged smoke', status: 'not_run' }, '2026-12-16T10:01:00.000Z');
      addItem(home, 'decision', { text: 'Keep sync local-first; no hosted service', status: 'made' }, '2026-12-10T09:20:00.000Z');
    },
  },
  {
    slug: 'non-code-goal',
    name: 'Customer Interview Brief',
    async build(home) {
      await initSyntheticProject(home, {
        name: 'Customer Interview Brief',
        goal: 'Interview 12 support leads and publish an evidence-ranked onboarding improvement brief.',
        inScope: ['Recruit 12 support leads', 'Run structured interviews', 'Rank recurring themes', 'Publish the improvement brief'],
        outOfScope: ['Building the product changes', 'Sales outreach', 'Pricing analysis'],
        definitionOfDone: ['12 interviews completed and logged', 'Top five findings ranked by evidence', 'Brief reviewed by two stakeholders'],
        keyDecisions: ['Use anonymous participant IDs', 'Keep vendor names out of public quotes'],
        preservedBehavior: ['Existing research notes remain unchanged'],
        plan: {
          stages: [
            {
              id: 'research',
              title: 'Research',
              tasks: [
                { id: 'R01', title: 'Confirm interview questions', effort: 1, status: 'not_started' },
                { id: 'R02', title: 'Finalize interview guide', effort: 2, status: 'not_started' },
                { id: 'R03', title: 'Recruit 12 support leads', effort: 3, status: 'not_started' },
                { id: 'R04', title: 'Run structured interviews', effort: 4, status: 'not_started' },
              ],
            },
            {
              id: 'synthesis',
              title: 'Synthesis',
              tasks: [
                { id: 'S01', title: 'Tag recurring onboarding themes', effort: 3, status: 'not_started' },
                { id: 'S02', title: 'Rank recommendations by evidence', effort: 2, status: 'not_started' },
              ],
            },
            {
              id: 'review',
              title: 'Review',
              tasks: [
                { id: 'V01', title: 'Share brief with two stakeholders', effort: 1, status: 'not_started' },
              ],
            },
          ],
        },
      }, '2026-12-10T09:00:00.000Z');

      updateTask(home, 'R01', { status: 'done', note: 'Question set agreed with product lead' }, '2026-12-10T15:00:00.000Z');
      updateTask(home, 'R02', { status: 'done', note: 'Guide and consent text finalized' }, '2026-12-11T14:00:00.000Z');
      updateTask(home, 'R03', { status: 'done', note: '12 support leads scheduled' }, '2026-12-12T17:00:00.000Z');
      updateTask(home, 'R04', { status: 'in_progress', progress: 75, note: '9 of 12 interviews completed' }, '2026-12-15T16:00:00.000Z');
      updateTask(home, 'S01', { status: 'in_progress', progress: 35, note: 'First-pass theme tags in progress' }, '2026-12-16T09:00:00.000Z');

      configureWorkspaceWorkflowProfile(home, {
        profile: 'generic',
        confirm: true,
        now: new Date('2026-12-10T09:05:00.000Z'),
      });
      addItem(home, 'requirement', { text: 'Include support leads from SMB and enterprise teams', taskId: 'R03', status: 'done' }, '2026-12-10T09:10:00.000Z');
      addItem(home, 'requirement', { text: 'Remove participant identity from public quotes', taskId: 'S01', status: 'in_progress' }, '2026-12-10T09:11:00.000Z');
      addItem(home, 'decision', { text: 'Use anonymous participant IDs in the report', status: 'made' }, '2026-12-10T09:20:00.000Z');
    },
  },
  {
    slug: 'multi-folder-project',
    name: 'Community Workshop Kit',
    async build(home) {
      write(path.join(home, 'program', 'README.md'), '# Program\n\nSynthetic workshop program folder.\n');
      write(path.join(home, 'materials', 'README.md'), '# Materials\n\nSynthetic participant material folder.\n');
      write(path.join(home, 'operations', 'README.md'), '# Operations\n\nSynthetic field checklist folder.\n');

      await initSyntheticProject(home, {
        name: 'Community Workshop Kit',
        goal: 'Launch a community workshop kit with a facilitator guide, participant workbook, and field checklist across three source folders.',
        inScope: ['Facilitator program', 'Participant workbook', 'Field operations checklist'],
        outOfScope: ['Venue booking', 'Ticket sales', 'Volunteer payroll'],
        definitionOfDone: ['Facilitator guide is complete', 'Workbook passes a print test', 'Field checklist covers setup and closeout'],
        keyDecisions: ['Keep the program owner separate from the materials and operations folders', 'Use one tracker for the combined launch outcome'],
        preservedBehavior: ['Existing folder ownership stays unchanged'],
        sources: [
          { kind: 'folder', path: 'program', label: 'Program' },
          { kind: 'folder', path: 'materials', label: 'Materials' },
          { kind: 'folder', path: 'operations', label: 'Operations' },
        ],
        plan: {
          stages: [
            {
              id: 'program',
              title: 'Program',
              tasks: [
                { id: 'P01', title: 'Confirm learning outcomes', effort: 2, status: 'not_started' },
                { id: 'P02', title: 'Draft facilitator guide', effort: 4, status: 'not_started' },
              ],
            },
            {
              id: 'materials',
              title: 'Materials',
              tasks: [
                { id: 'M01', title: 'Design participant workbook', effort: 3, status: 'not_started' },
                { id: 'M02', title: 'Run print test pages', effort: 2, status: 'not_started' },
                { id: 'M03', title: 'Finalize accessibility checklist', effort: 2, status: 'not_started' },
              ],
            },
            {
              id: 'delivery',
              title: 'Delivery',
              tasks: [
                { id: 'D01', title: 'Write pilot session runbook', effort: 2, status: 'not_started' },
                { id: 'D02', title: 'Publish field checklist', effort: 2, status: 'not_started' },
                { id: 'D03', title: 'Run the launch dry run', effort: 2, status: 'not_started' },
              ],
            },
          ],
        },
      }, '2026-12-10T09:00:00.000Z');

      updateTask(home, 'P01', { status: 'done', note: 'Learning outcomes confirmed' }, '2026-12-10T12:00:00.000Z');
      updateTask(home, 'M01', { status: 'done', note: 'Workbook layout approved' }, '2026-12-11T16:00:00.000Z');
      updateTask(home, 'M02', { status: 'done', note: 'Print test pages checked' }, '2026-12-12T15:00:00.000Z');
      updateTask(home, 'D01', { status: 'done', note: 'Pilot runbook drafted' }, '2026-12-14T11:00:00.000Z');
      updateTask(home, 'P02', { status: 'in_progress', progress: 70, note: 'Facilitator guide sections 1-4 complete' }, '2026-12-16T09:00:00.000Z');
      updateTask(home, 'M03', { status: 'in_progress', progress: 55, note: 'Accessibility checklist under review' }, '2026-12-15T15:00:00.000Z');

      configureWorkspaceWorkflowProfile(home, {
        profile: 'generic',
        confirm: true,
        now: new Date('2026-12-10T09:05:00.000Z'),
      });
      addItem(home, 'requirement', { text: 'Materials remain usable with screen readers', taskId: 'M03', status: 'in_progress' }, '2026-12-10T09:10:00.000Z');
      addItem(home, 'requirement', { text: 'Field checklist covers setup and closeout', taskId: 'D02', status: 'open' }, '2026-12-10T09:11:00.000Z');
      addItem(home, 'decision', { text: 'Use three source folders under one project tracker', status: 'made' }, '2026-12-10T09:20:00.000Z');
    },
  },
  {
    slug: 'mid-project-adoption',
    name: 'Billing Portal Migration',
    async build(home) {
      await initSyntheticProject(home, {
        name: 'Billing Portal Migration',
        goal: 'Move the billing portal to the new account service without customer-visible downtime.',
        inScope: ['Legacy flow audit', 'Account-service adapters', 'Invoice and payment migration', 'Production cutover'],
        outOfScope: ['New pricing rules', 'Billing UI redesign', 'Mobile billing'],
        definitionOfDone: ['Shadow reconciliation matches legacy invoices', 'Payment update flow passes in staging', 'Cutover rollback drill succeeds'],
        keyDecisions: ['Use dual-read adapters during migration', 'Keep legacy writes behind a feature flag until cutover'],
        preservedBehavior: ['Existing customer invoices remain readable during migration'],
        plan: {
          stages: [
            {
              id: 'discovery',
              title: 'Discovery',
              tasks: [
                { id: 'D01', title: 'Audit legacy billing flows', effort: 3, status: 'not_started' },
                { id: 'D02', title: 'Map account-service contracts', effort: 2, status: 'not_started' },
              ],
            },
            {
              id: 'migration',
              title: 'Migration',
              tasks: [
                { id: 'M01', title: 'Add dual-read adapter', effort: 3, status: 'not_started' },
                { id: 'M02', title: 'Migrate invoice history', effort: 4, status: 'not_started' },
                { id: 'M03', title: 'Migrate payment methods', effort: 4, status: 'not_started' },
                { id: 'M04', title: 'Shadow-test reconciliation', effort: 3, status: 'not_started' },
                { id: 'M05', title: 'Fix reconciliation drift', effort: 3, status: 'not_started' },
              ],
            },
            {
              id: 'cutover',
              title: 'Cutover',
              tasks: [
                { id: 'C01', title: 'Write production cutover plan', effort: 2, status: 'not_started' },
              ],
            },
          ],
        },
      }, '2026-12-08T09:00:00.000Z');

      updateTask(home, 'D01', { status: 'done', note: 'Legacy billing flows mapped' }, '2026-12-09T15:00:00.000Z');
      updateTask(home, 'D02', { status: 'done', note: 'Account-service contracts agreed' }, '2026-12-10T14:00:00.000Z');
      updateTask(home, 'M01', { status: 'done', note: 'Dual-read adapter implemented' }, '2026-12-11T17:00:00.000Z');
      updateTask(home, 'M02', { status: 'done', note: 'Invoice history backfilled' }, '2026-12-12T16:00:00.000Z');
      updateTask(home, 'M03', { status: 'done', note: 'Payment methods migrated in staging' }, '2026-12-13T15:00:00.000Z');
      updateTask(home, 'M04', { status: 'in_progress', progress: 80, note: 'Reconciliation compared on two snapshots' }, '2026-12-16T09:00:00.000Z');
      updateTask(home, 'M05', { status: 'in_progress', progress: 45, note: 'Two drift cases under investigation' }, '2026-12-15T16:00:00.000Z');

      configureWorkspaceWorkflowProfile(home, {
        profile: 'coding',
        confirm: true,
        now: new Date('2026-12-08T09:05:00.000Z'),
      });
      addItem(home, 'requirement', { text: 'Customer invoices remain readable during migration', taskId: 'M01', status: 'done' }, '2026-12-08T09:10:00.000Z');
      addItem(home, 'requirement', { text: 'Reconciliation drift is zero before cutover', taskId: 'M04', status: 'in_progress' }, '2026-12-08T09:11:00.000Z');
      addItem(home, 'test', { name: 'staging reconciliation', command: 'npm run reconcile:staging', status: 'running', passedCount: 2, failedCount: 1 }, '2026-12-16T10:00:00.000Z');
      addItem(home, 'decision', { text: 'Keep legacy writes behind a feature flag until cutover', status: 'made' }, '2026-12-08T09:20:00.000Z');
    },
  },
  {
    slug: 'goal-change',
    name: 'Field Notes Mobile App',
    async build(home) {
      await initSyntheticProject(home, {
        name: 'Field Notes Mobile App',
        goal: 'Ship a field-notes app for offline note capture and sync.',
        inScope: ['Offline note capture', 'Local photo attachments', 'Conflict-safe sync', 'Windows and macOS packaging'],
        outOfScope: ['Team administration', 'Cloud storage resale', 'Web dashboard'],
        definitionOfDone: ['Notes remain editable offline', 'Sync resolves conflicting edits safely', 'Packaged builds pass smoke checks'],
        keyDecisions: ['Keep notes and attachments local first'],
        preservedBehavior: ['Existing local notes remain readable'],
        plan: {
          stages: [
            {
              id: 'capture',
              title: 'Capture',
              tasks: [
                { id: 'C01', title: 'Ship offline note editor', effort: 3, status: 'not_started' },
                { id: 'C02', title: 'Attach photos offline', effort: 2, status: 'not_started' },
              ],
            },
            {
              id: 'sync',
              title: 'Sync',
              tasks: [
                { id: 'S01', title: 'Queue changes while offline', effort: 2, status: 'not_started' },
                { id: 'S02', title: 'Resolve conflicting edits', effort: 3, status: 'not_started' },
              ],
            },
            {
              id: 'release',
              title: 'Release',
              tasks: [
                { id: 'R01', title: 'Package Windows and macOS builds', effort: 3, status: 'not_started' },
              ],
            },
          ],
        },
      }, '2026-12-10T09:00:00.000Z');

      updateTask(home, 'C01', { status: 'done', note: 'Offline editor completed' }, '2026-12-11T15:00:00.000Z');
      updateTask(home, 'C02', { status: 'done', note: 'Photo attachments stored locally' }, '2026-12-12T16:00:00.000Z');
      updateTask(home, 'S01', { status: 'done', note: 'Offline change queue implemented' }, '2026-12-13T14:00:00.000Z');

      confirmWorkspaceGoal(home, {
        goal: 'Ship a field-notes app for offline note capture and sync, with PDF export included in V1.',
        inScope: ['Offline note capture', 'Local photo attachments', 'Conflict-safe sync', 'Offline PDF export', 'Windows and macOS packaging'],
        outOfScope: ['Team administration', 'Cloud storage resale', 'Web dashboard'],
        definitionOfDone: ['Notes remain editable offline', 'Sync resolves conflicting edits safely', 'A field note exports to a readable PDF offline', 'Packaged builds pass smoke checks'],
        keyDecisions: ['Keep notes and attachments local first', 'User confirmed on 2026-12-14 that PDF export is included in V1'],
        preservedBehavior: ['Existing local notes remain readable'],
        confirm: true,
        now: new Date('2026-12-14T10:00:00.000Z'),
      });

      mergeWorkspacePlan(home, {
        stages: [{
          id: 'capture',
          title: 'Capture',
          tasks: [{ id: 'C03', title: 'Add offline PDF export', effort: 3, status: 'not_started' }],
        }],
      }, { now: new Date('2026-12-14T10:05:00.000Z') });

      updateTask(home, 'C03', { status: 'in_progress', progress: 45, note: 'PDF template and offline renderer started' }, '2026-12-16T09:00:00.000Z');
      updateTask(home, 'S02', { status: 'in_progress', progress: 35, note: 'Conflict merge cases under test' }, '2026-12-15T16:00:00.000Z');

      addItem(home, 'requirement', { text: 'PDF export works without network access', taskId: 'C03', status: 'in_progress' }, '2026-12-14T10:10:00.000Z');
      addItem(home, 'decision', { text: 'PDF export added to V1 after user confirmation', status: 'made' }, '2026-12-14T10:15:00.000Z');
      addItem(home, 'test', { name: 'offline export check', status: 'not_run' }, '2026-12-16T10:00:00.000Z');
    },
  },
  {
    slug: 'five-parallel-tasks',
    name: 'Release Readiness Sprint',
    async build(home) {
      await initSyntheticProject(home, {
        name: 'Release Readiness Sprint',
        goal: 'Close five independent release-readiness tracks in parallel without exceeding five active tasks.',
        inScope: ['Security review', 'Installer validation', 'Upgrade guide', 'Network audit', 'Rollback drill'],
        outOfScope: ['New feature development', 'Marketing launch', 'Pricing changes'],
        definitionOfDone: ['All five readiness tracks pass', 'A sixth task is not started until one active task pauses or completes'],
        keyDecisions: ['At most five tasks may be in progress at once'],
        preservedBehavior: ['Release artifacts remain unchanged during readiness checks'],
        plan: {
          stages: [
            {
              id: 'prep',
              title: 'Sprint setup',
              tasks: [
                { id: 'P01', title: 'Confirm release owner', effort: 1, status: 'not_started' },
                { id: 'P02', title: 'Freeze release branch', effort: 1, status: 'not_started' },
                { id: 'P03', title: 'Export baseline checklist', effort: 1, status: 'not_started' },
              ],
            },
            {
              id: 'readiness',
              title: 'Parallel readiness',
              tasks: [
                { id: 'R01', title: 'Complete threat-model review', effort: 3, status: 'not_started' },
                { id: 'R02', title: 'Validate Windows installer', effort: 3, status: 'not_started' },
                { id: 'R03', title: 'Finish upgrade guide', effort: 2, status: 'not_started' },
                { id: 'R04', title: 'Audit runtime network calls', effort: 2, status: 'not_started' },
                { id: 'R05', title: 'Run rollback drill', effort: 3, status: 'not_started' },
              ],
            },
            {
              id: 'gate',
              title: 'Release gate',
              tasks: [
                { id: 'G01', title: 'Prepare go/no-go checklist', effort: 2, status: 'not_started' },
              ],
            },
          ],
        },
      }, '2026-12-10T09:00:00.000Z');

      updateTask(home, 'P01', { status: 'done', note: 'Release owner confirmed' }, '2026-12-10T12:00:00.000Z');
      updateTask(home, 'P02', { status: 'done', note: 'Release branch frozen' }, '2026-12-11T11:00:00.000Z');
      updateTask(home, 'P03', { status: 'done', note: 'Baseline checklist exported' }, '2026-12-12T13:00:00.000Z');
      updateTask(home, 'R01', { status: 'in_progress', progress: 70, note: 'Threat model review in progress' }, '2026-12-15T10:00:00.000Z');
      updateTask(home, 'R02', { status: 'in_progress', progress: 55, note: 'Installer checks on two Windows builds' }, '2026-12-15T11:00:00.000Z');
      updateTask(home, 'R03', { status: 'in_progress', progress: 80, note: 'Upgrade guide near complete' }, '2026-12-15T12:00:00.000Z');
      updateTask(home, 'R04', { status: 'in_progress', progress: 65, note: 'Network audit in progress' }, '2026-12-15T13:00:00.000Z');
      updateTask(home, 'R05', { status: 'in_progress', progress: 40, note: 'Rollback drill started' }, '2026-12-16T09:00:00.000Z');

      configureWorkspaceWorkflowProfile(home, {
        profile: 'generic',
        confirm: true,
        now: new Date('2026-12-10T09:05:00.000Z'),
      });
      addItem(home, 'requirement', { text: 'Never start a sixth in-progress task', taskId: 'G01', status: 'open' }, '2026-12-10T09:10:00.000Z');
      addItem(home, 'test', { name: 'release readiness checks', command: 'npm run release:check', status: 'running', passedCount: 3, failedCount: 0 }, '2026-12-16T09:30:00.000Z');
      addItem(home, 'decision', { text: 'Run exactly five readiness tracks concurrently', status: 'made' }, '2026-12-10T09:20:00.000Z');
    },
  },
];

async function main() {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const channel = process.env.PLAYWRIGHT_CHANNEL || undefined;
  const browser = await chromium.launch({
    headless: true,
    ...(channel ? { channel } : {}),
  });
  let context;

  try {
    context = await browser.newContext({
      viewport: { width: 1440, height: 1000 },
      deviceScaleFactor: 1,
      colorScheme: 'light',
      reducedMotion: 'reduce',
    });
    for (const scenario of scenarios) {
      const home = fs.mkdtempSync(path.join(os.tmpdir(), `gtd-recipe-${scenario.slug}-`));
      let server;
      let page;
      try {
        await scenario.build(home);
        server = await startServer({
          home,
          port: 0,
          idleMs: 0,
          syncIntervalMs: 0,
          now: () => SHOT_NOW,
        });
        page = await context.newPage();
        await page.goto(`${server.url}?lang=en`);
        await page.waitForFunction(
          (name) => document.querySelector('#project-name')?.textContent === name,
          scenario.name,
        );
        await page.waitForFunction(
          () => document.querySelector('#connection-pill')?.textContent === 'Live',
        );
        await page.evaluate(() => document.fonts.ready);
        const outputPath = path.join(OUT_DIR, `${scenario.slug}.png`);
        await page.screenshot({ path: outputPath, fullPage: false });
        process.stdout.write(`Generated ${path.relative(ROOT, outputPath)}\n`);
      } finally {
        await page?.close();
        await server?.close();
        fs.rmSync(home, {
          recursive: true,
          force: true,
          maxRetries: 10,
          retryDelay: 50,
        });
      }
    }
  } finally {
    await context?.close();
    await browser.close();
  }
}

await main();
