import { applyEvidenceEvents } from './evidence.mjs';
import { progressSnapshot } from './forecast.mjs';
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
  state.goal = scan.goal || manifest.goal;
  state.definitionOfDone = manifest.definitionOfDone ?? [];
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
} = {}) {
  const diagnostics = [];
  const git = scanGitRepositories(manifest, {
    maxCommits: scanOptions.maxCommits ?? 50,
    diagnostics,
  });
  const evidence = await collectAgentEvidence({
    manifest,
    state: inputState,
    now,
    ...logOptions,
  });
  const events = [...git.activity, ...evidence.events]
    .sort((a, b) => Date.parse(a.ts) - Date.parse(b.ts));
  const applied = applyEvidenceEvents(inputState, events, { now });
  let state = applied.state;
  state.lastActivityAt = latestIso([
    state.lastActivityAt,
    ...events.map((event) => event.ts),
    ...git.repositories.map((repo) => repo.lastCommitAt),
  ]);
  state.updatedAt = now;
  state = recalculateState(state);

  return {
    state,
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
