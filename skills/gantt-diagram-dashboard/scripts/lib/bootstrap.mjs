import { applyEvidenceEvents } from './evidence.mjs';
import { progressSnapshot } from './forecast.mjs';
import {
  applyTestResults,
  mergeDecisions,
  mergeRequirements,
  mergeTests,
} from './insights.mjs';
import { collectAgentEvidence } from './logs.mjs';
import { createState, recalculateState } from './progress.mjs';
import { scanGitRepositories, scanProject } from './scanner.mjs';
import { latestIso } from './time.mjs';

function discoveredManifest(manifest, scan, { adoptDiscovered = true } = {}) {
  if (!adoptDiscovered) return manifest;
  const autoGoal = !manifest.goal || manifest.goal === manifest.name;
  return {
    ...manifest,
    goal: autoGoal && scan.goal ? scan.goal : manifest.goal,
    definitionOfDone: manifest.definitionOfDone?.length
      ? manifest.definitionOfDone
      : (scan.definitionOfDone ?? []),
    outOfScope: manifest.outOfScope?.length
      ? manifest.outOfScope
      : (scan.outOfScope ?? []),
    startedAt: manifest.startedAt ?? scan.startedAt ?? null,
  };
}

export function createDraftState(manifest, scan, {
  now = new Date().toISOString(),
  startedAt = null,
} = {}) {
  const state = createState(manifest, {
    stages: scan.stages,
    startedAt: startedAt ?? scan.startedAt ?? manifest.startedAt ?? now,
    now,
  });
  state.goal = manifest.goal;
  state.definitionOfDone = manifest.definitionOfDone ?? [];
  state.outOfScope = manifest.outOfScope ?? [];
  state.requirements = mergeRequirements([], scan.requirements ?? []);
  state.tests = mergeTests([], scan.tests ?? []);
  state.decisions = mergeDecisions([], scan.decisions ?? []);
  state.bootstrap = {
    scannedAt: scan.scannedAt,
    documents: scan.documents.count,
    tickets: scan.documents.ticketsCount,
    taskCount: scan.documents.taskCount,
    gitRepositories: scan.git.repositories.length,
  };
  return recalculateState(state);
}

export function mergeSuggestions(existing = [], incoming = []) {
  const merged = new Map();
  for (const item of [...existing, ...incoming]) {
    if (!item?.id) continue;
    if (!merged.has(item.id)) {
      merged.set(item.id, item);
    } else if (item.status === 'open' && merged.get(item.id).status !== 'open') {
      merged.set(item.id, item);
    }
  }
  return [...merged.values()];
}

export async function bootstrapProject(manifest, {
  now = new Date().toISOString(),
  adoptDiscoveredGoal = true,
  collectEvidence = true,
  scanOptions = {},
  logOptions = {},
} = {}) {
  const scan = scanProject(manifest, { now, ...scanOptions });
  const effectiveManifest = discoveredManifest(manifest, scan, { adoptDiscovered: adoptDiscoveredGoal });
  let state = createDraftState(effectiveManifest, scan, { now });

  let evidence = {
    events: [],
    suggestions: [],
    diagnostics: [],
    sessions: [],
  };
  if (collectEvidence) {
    evidence = await collectAgentEvidence({
      manifest: effectiveManifest,
      state,
      now,
      ...logOptions,
    });
  }

  const allEvents = [...scan.activity, ...evidence.events]
    .sort((a, b) => Date.parse(a.ts) - Date.parse(b.ts));
  state = applyTestResults(state, evidence.testResults ?? [], { now });
  const applied = applyEvidenceEvents(state, allEvents, { now });
  state = applied.state;
  state.lastActivityAt = latestIso([
    state.lastActivityAt,
    ...allEvents.map((event) => event.ts),
    ...scan.git.repositories.map((repo) => repo.lastCommitAt),
  ]);
  state.updatedAt = now;
  state = recalculateState(state);

  const diagnostics = [...scan.diagnostics, ...(evidence.diagnostics ?? [])];
  const suggestions = mergeSuggestions([], [
    ...applied.suggestions,
    ...(evidence.suggestions ?? []),
  ]);

  return {
    manifest: effectiveManifest,
    state,
    scan,
    evidence,
    events: allEvents,
    suggestions,
    diagnostics,
    historyEntry: progressSnapshot(state, now),
  };
}

export async function syncProjectState(manifest, inputState, {
  now = new Date().toISOString(),
  scanOptions = {},
  logOptions = {},
  rescanDocs = false,
} = {}) {
  const diagnostics = [];
  let baseState = structuredClone(inputState);
  let effectiveManifest = manifest;
  let scan = null;
  if (rescanDocs) {
    scan = scanProject(manifest, { now, ...scanOptions });
    if (scan.goalExplicit && scan.goal) {
      effectiveManifest = { ...effectiveManifest, goal: scan.goal };
    }
    if (scan.outOfScopeExplicit) {
      effectiveManifest = { ...effectiveManifest, outOfScope: scan.outOfScope ?? [] };
    }
    if (effectiveManifest.goal !== baseState.goal) {
      baseState.goal = effectiveManifest.goal;
    }
    if (scan.outOfScopeExplicit) {
      baseState.outOfScope = effectiveManifest.outOfScope ?? [];
    }
    baseState.requirements = mergeRequirements(baseState.requirements, scan.requirements ?? []);
    baseState.tests = mergeTests(baseState.tests, scan.tests ?? []);
    baseState.decisions = mergeDecisions(baseState.decisions, scan.decisions ?? []);
    diagnostics.push(...(scan.diagnostics ?? []));
  }
  const git = scanGitRepositories(manifest, {
    maxCommits: scanOptions.maxCommits ?? 50,
    diagnostics,
  });
  const evidence = await collectAgentEvidence({
    manifest,
    state: baseState,
    now,
    ...logOptions,
  });
  const withTests = applyTestResults(baseState, evidence.testResults ?? [], { now });
  const events = [...git.activity, ...evidence.events]
    .sort((a, b) => Date.parse(a.ts) - Date.parse(b.ts));
  const applied = applyEvidenceEvents(withTests, events, { now });
  let state = applied.state;
  state.lastActivityAt = latestIso([
    state.lastActivityAt,
    ...events.map((event) => event.ts),
    ...git.repositories.map((repo) => repo.lastCommitAt),
  ]);
  state.updatedAt = now;
  state = recalculateState(state);

  return {
    manifest: effectiveManifest,
    state,
    scan,
    git,
    evidence,
    events,
    suggestions: mergeSuggestions([], [
      ...applied.suggestions,
      ...(evidence.suggestions ?? []),
    ]),
    diagnostics: [...diagnostics, ...(evidence.diagnostics ?? [])],
    historyEntry: progressSnapshot(state, now),
  };
}
