import fs from 'node:fs';
import path from 'node:path';
import { createInterface } from 'node:readline/promises';
import { fileURLToPath } from 'node:url';
import { buildAdapterContext } from './adapter.mjs';
import { doctorExitMeta, formatDoctorReport } from './doctor.mjs';
import { inspectDoctor } from './doctor-runtime.mjs';
import { installSkill, uninstallSkill } from './installer-runtime.mjs';
import { ValidationError } from './manifest.mjs';
import {
  addGoalToRegistry,
  goalRegistryPath,
  goalStorageHome,
  listGoalSummaries,
  normalizeGoalId,
  readGoalRegistry,
  resolveGoalContext,
  setDefaultGoal,
  setGoalStatus,
  writeGoalRegistry,
} from './goal-registry.mjs';
import {
  CorruptStateError,
  dashboardPath,
  readOwnershipManifest,
  setOwnershipLastCheckedVersion,
} from './store.mjs';
import {
  currentDashboardDir,
  legacyDashboardDir,
} from './storage-layout.mjs';
import {
  claimQuickActionsPrompt,
  HELP_TRIGGERS,
} from './quick-actions.mjs';
import {
  exportCurrentSnapshot,
  UnsupportedEnvironmentError,
} from './export.mjs';
import {
  checkServerHealth,
  ensureServer,
  readServerRegistry,
  startServer,
  stopServer,
} from './server.mjs';
import {
  buildVersionStatusLocal,
  checkForUpdate,
  claimVersionPrompt,
  installStagedUpdate,
  recordVersionDecision,
  setUpdatePolicy,
} from './update-runtime.mjs';
import { resolveManagedInstall } from './update-store.mjs';
import { SKILL_DIR, packageVersion } from './version.mjs';
import { normalizeShareExpiryDays, validateShareGoalIds } from './share-policy.mjs';
import {
  listLocalBridgeTargets,
  setLocalBridgeProjectEnabled,
} from './local-bridge-store.mjs';
import {
  createHostedShare,
  getLocalShareStatus,
  listLocalShares,
  prepareLocalShare,
  prepareLocalShareSync,
  renewHostedShare,
  revokeHostedShare,
  rotateHostedSharePasscode,
  syncHostedShare,
} from './share-service.mjs';
import { resolveShareOwnerRoot } from './share-store.mjs';
import {
  buildWallSnapshot,
  importWallProjects,
  registerWallProject,
  resolveWallRoot,
  unregisterWallProject,
} from './wall-store.mjs';
import { DEFAULT_WALL_PORT, ensureWallService, startWallServer, stopWallService, wallServiceStatus } from './wall-server.mjs';
import { withWorkspaceLock } from './workspace-lock.mjs';
import {
  addWorkspaceWorkflowRetro,
  addWorkspaceWorkflowReview,
  addWorkspaceWorkflowWaiver,
  addWorkspaceStage,
  addWorkspaceTask,
  addWorkspaceItem,
  bindWorkspaceWorkflowTrack,
  closeWorkspaceGoal,
  confirmWorkspaceGoal,
  configureWorkspaceWorkflowGates,
  configureWorkspaceWorkflowProfile,
  initWorkspace,
  inspectWorkspaceGoal,
  inspectWorkspaceWorkflow,
  mergeWorkspacePlan,
  previewWorkspacePlan,
  ProjectNotInitializedError,
  readSnapshot,
  recordWorkspaceEvent,
  removeWorkspaceTask,
  requireProject,
  setWorkspaceWorkflowWriteback,
  setWorkspaceItem,
  syncWorkspace,
  updateWorkspace,
} from './workspace.mjs';

const LIB_DIR = path.dirname(fileURLToPath(import.meta.url));
const BOOLEAN_FLAGS = new Set([
  'json',
  'no-logs',
  'no-open',
  'help',
  'version',
  'docs',
  'confirm',
  'force',
  'fail-open',
  'global',
  'project',
  'with-adapters',
  'rollback',
  'claim',
  'all',
  'password',
]);
const ORGANIZATION_REPORT_FILENAME = 'organization-report.json';

const REPEATABLE_FLAGS = new Set([
  'source',
  'scope',
  'accept',
  'reject',
  'out-of-scope',
  'acceptance',
  'key-decision',
  'preserved-behavior',
  'context-ref',
  'log',
  'session',
  'codex-root',
  'claude-root',
  'evidence',
  'lesson',
  'writeback',
]);

const HELP_TEXT = `Gantt Dashboard

Usage:
  gantt-dashboard init [--home DIR] [--name NAME] [--goal TEXT]
                       [--scope TEXT ...] [--out-of-scope TEXT ...]
                       [--acceptance TEXT ...] [--context-ref PATH ...]
                       [--key-decision TEXT ...] [--preserved-behavior TEXT ...]
                       [--source PATH ...] [--effort-unit hours|points]
                       [--plan FILE|-]
                       [--no-logs] [--log FILE ...] [--session FILE ...]
                       [--codex-root DIR ...] [--claude-root DIR ...] [--json]
  gantt-dashboard sync [--home DIR] [--log FILE ...] [--session FILE ...]
                       [--codex-root DIR ...] [--claude-root DIR ...] [--docs] [--json]
  gantt-dashboard goal inspect [--home DIR] [--json]
  gantt-dashboard goal list [--home DIR] [--all] [--json]
  gantt-dashboard goal use ID [--home DIR] [--json]
  gantt-dashboard goal confirm [--home DIR] [--goal TEXT]
                               [--scope TEXT ...] [--out-of-scope TEXT ...]
                               [--acceptance TEXT ...] [--context-ref PATH ...]
                               [--key-decision TEXT ...] [--preserved-behavior TEXT ...]
                               [--from-file FILE] --confirm [--json]
  gantt-dashboard goal close --reason completed|deleted|archived
                            --confirm [--home DIR] [--json]
  gantt-dashboard status [--home DIR] [--json]
  gantt-dashboard share prepare --home DIR --goal ID [--preset standard|minimal]
                               [--expires-days 7|14|30] [--password] [--json]
  gantt-dashboard share prepare --home DIR --share-id ID [--json]
  gantt-dashboard share list [--home DIR] [--json]
  gantt-dashboard share status --home DIR --share-id ID [--json]
  gantt-dashboard share create --home DIR --request ID --confirm [--json]
  gantt-dashboard share sync --home DIR --share-id ID --request ID --confirm [--json]
  gantt-dashboard share renew --home DIR --share-id ID --expires-days 7|14|30 --confirm [--json]
  gantt-dashboard share revoke --home DIR --share-id ID --confirm [--json]
  gantt-dashboard share password regenerate --home DIR --share-id ID --confirm [--json]
  gantt-dashboard update --task ID --status STATUS [--progress N]
                         [--effort N] [--note TEXT] [--home DIR] [--json]
  gantt-dashboard add stage --title TEXT [--id ID] [--home DIR] [--json]
  gantt-dashboard add task --title TEXT [--stage STAGE] [--id ID] [--home DIR] [--json]
                           [--effort N] [--status STATUS] [--progress N]
                           [--start DATE] [--due DATE] [--depends ID,ID]
                           [--kind task|milestone] [--blocker TEXT]
  gantt-dashboard add requirement --text TEXT [--status STATUS] [--source PATH] [--task ID]
  gantt-dashboard add test --name NAME [--command CMD] [--status STATUS] [--task ID]
  gantt-dashboard add decision --text TEXT [--status open|made] [--task ID]
  gantt-dashboard set requirement|test|decision ID [--status STATUS] [--text TEXT] [--task ID]
  gantt-dashboard plan inspect --file FILE|- [--home DIR] [--json]
  gantt-dashboard plan merge --file FILE|- [--home DIR] [--json]
  gantt-dashboard workflow inspect [--home DIR] [--json]
  gantt-dashboard workflow set profile --profile generic|coding --confirm [--home DIR] [--json]
  gantt-dashboard workflow set gates --mode advisory|hard
                                      [--require spec,tracks,review,retro] --confirm [--home DIR] [--json]
  gantt-dashboard workflow set track --task ID [--kind track|worktree]
                                      [--label TEXT] [--path PATH] [--branch NAME] --confirm [--home DIR] [--json]
  gantt-dashboard workflow set waiver --scope spec|tracks|review|retro
                                      [--task ID] [--ref ID] --reason TEXT --approved-by NAME --confirm [--home DIR] [--json]
  gantt-dashboard workflow set writeback --id ID
                                      --status proposed|approved|applied|rejected --confirm [--home DIR] [--json]
  gantt-dashboard workflow review --task ID --standards pass|changes_requested|waived
                                  --spec pass|changes_requested|waived --risk two-way|one-way
                                  [--approval pending|approved|rejected] [--approved-by NAME]
                                  [--note TEXT] [--evidence TEXT ...] [--confirm] [--home DIR] [--json]
  gantt-dashboard workflow retro --scope stage|milestone|project [--ref ID]
                                 --summary TEXT [--lesson TEXT ...] [--writeback TARGET:TEXT ...]
                                 [--home DIR] [--json]
  gantt-dashboard remove task ID --confirm [--force] [--home DIR] [--json]
  gantt-dashboard event --type activity|waiting|test.result
                        [--task ID] [--summary TEXT] [--source NAME]
                        [--name NAME] [--command CMD] [--status STATUS]
                        [--passed-count N] [--failed-count N]
                        [--skipped-count N] [--duration-seconds N]
                        [--home DIR] [--json]
  gantt-dashboard serve [--home DIR] [--port N] [--no-open]
                        [--idle-minutes N] [--sync-seconds N] [--json]
  gantt-dashboard ensure [--home DIR] [--port N] [--open system|none]
                         [--idle-minutes N] [--sync-seconds N] [--json]
  gantt-dashboard stop [--home DIR] [--json]
  gantt-dashboard doctor [--home DIR] [--json]
  gantt-dashboard install [--global|--project] [--with-adapters] [--rollback] [--json]
  gantt-dashboard uninstall [--global|--project] [--with-adapters] [--json]
  gantt-dashboard version status [--home DIR] [--json]
  gantt-dashboard version check [--json]
  gantt-dashboard version policy enable|disable [--global|--project] [--json]
  gantt-dashboard version prompt [--home DIR] [--claim] [--json]
  gantt-dashboard version decide later|skip [--home DIR] [--json]
  gantt-dashboard version install [--home DIR] --confirm [--json]
  gantt-dashboard adapter context [--home DIR] [--json]
  gantt-dashboard bridge project enable|disable [--home DIR] [--json]
  gantt-dashboard bridge targets [--json]
  gantt-dashboard wall [ensure|serve|status|stop] [--port PORT] [--no-open] [--json]
  gantt-dashboard wall list [--json]
  gantt-dashboard wall register|unregister [--home DIR] [--json]
  gantt-dashboard wall import [ROOT ...] [--json]
  gantt-dashboard help prompt [--home DIR] [--goal-id ID] [--trigger auto|routine|explicit|unfamiliar]
                              [--lang zh|en] [--claim] [--json]
  gantt-dashboard export FORMAT --out PATH [--home DIR] [--lang zh|en] [--json]

Commands:
  init    Bootstrap a project from docs, Git history, and local agent logs.
  sync    Rescan Git/logs and apply explicit evidence-gated updates.
  goal    Inspect goal candidates, confirm GOAL.md, or close a tracked goal.
  status  Print the current snapshot or emit JSON.
  update  Update a task status, progress, effort, or note.
  add     Add a stage, task, requirement, test, or decision.
  set     Update a requirement, test, or decision.
  plan    Inspect a proposed plan or merge a confirmed plan into a project.
  workflow Inspect and confirm the evidence-derived five-step workflow.
  bridge  Control local quota-page targets and inspect their LRU order.
  wall    Open the local two-line progress wall, list goals, or register projects.
  remove  Remove an empty task after explicit confirmation.
  event   Record an activity, waiting state, or explicit test result.
  serve   Start the localhost live dashboard server.
  ensure  Start or reuse one detached dashboard server for this project.
  stop    Stop the managed dashboard server and clean its registry.
  doctor  Run read-only runtime, install, adapter, project, server, and export checks.
  install Install this npm package's bundled Skill into the managed version store.
  uninstall Remove only the managed npm installation, links, and owned adapters.
  version Inspect versions, update policy, staged updates, or install a confirmed update.
  adapter Emit the proactive tracking reminder for a host hook.
  help    Get the six-row quick-action table when its L2 trigger applies.
  export  Export html, png, pdf, or pptx.
`;

function parseArgv(argv) {
  const flags = {};
  const positional = [];
  let command = null;
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === '--') {
      positional.push(...argv.slice(index + 1));
      break;
    }
    if (arg.startsWith('--')) {
      const raw = arg.slice(2);
      const equalsIndex = raw.indexOf('=');
      const name = equalsIndex >= 0 ? raw.slice(0, equalsIndex) : raw;
      const inlineValue = equalsIndex >= 0 ? raw.slice(equalsIndex + 1) : null;
      if (BOOLEAN_FLAGS.has(name) || name.startsWith('no-')) {
        flags[name] = inlineValue == null ? true : inlineValue !== 'false';
        continue;
      }
      let value = inlineValue;
      if (value == null) {
        index += 1;
        value = argv[index];
      }
      if (value == null) throw new ValidationError(`Missing value for --${name}`, name);
      if (REPEATABLE_FLAGS.has(name)) {
        if (!Array.isArray(flags[name])) flags[name] = [];
        flags[name].push(value);
      } else {
        flags[name] = value;
      }
      continue;
    }
    if (!command) command = arg;
    else positional.push(arg);
  }
  return { command, flags, positional };
}

function findProjectHome(flags, cwd) {
  if (flags.home) return path.resolve(cwd, flags.home);
  let current = path.resolve(cwd);
  while (true) {
    if (
      fs.existsSync(dashboardPath(current, 'project.json'))
      || fs.existsSync(goalRegistryPath(current))
    ) return current;
    const parent = path.dirname(current);
    if (parent === current) break;
    current = parent;
  }
  return path.resolve(cwd);
}

function requireRegisteredProject(projectHome) {
  const registry = readGoalRegistry(projectHome);
  if (!registry) {
    throw new ProjectNotInitializedError(path.resolve(projectHome));
  }
  return registry;
}

function resolveBoardCommand(flags, cwd, { requireTracked = true } = {}) {
  const projectHome = findProjectHome(flags, cwd);
  const registry = requireTracked ? requireRegisteredProject(projectHome) : readGoalRegistry(projectHome);
  if (!registry) return { projectHome, registry: null, goal: null, goalId: null, storageHome: projectHome };
  const context = resolveGoalContext(projectHome, flags['goal-id'] ?? null);
  if (requireTracked) requireProject(context.storageHome);
  return context;
}

function boardPayload(context, extra = {}) {
  return {
    projectHome: context.projectHome,
    goalId: context.goalId,
    home: context.storageHome,
    ...extra,
  };
}

function appendGoalQuery(baseUrl, goalId) {
  const url = new URL(baseUrl);
  url.searchParams.set('goal', goalId);
  return url.toString();
}

function sourceDescriptor(raw, baseDir) {
  if (raw.startsWith('manual:')) {
    return { kind: 'manual', path: null, label: raw.slice('manual:'.length) || 'Manual work' };
  }
  const resolved = path.resolve(baseDir, raw);
  let kind = 'folder';
  try {
    const stat = fs.statSync(resolved);
    if (stat.isFile()) kind = 'file';
    else if (fs.existsSync(path.join(resolved, '.git'))) kind = 'git';
  } catch {
    kind = 'folder';
  }
  return {
    kind,
    path: raw,
    label: path.basename(raw) || raw,
  };
}

function logOptionsFromFlags(flags) {
  const options = {};
  if (flags.log?.length) options.logFiles = flags.log;
  if (flags.session?.length) options.explicitSessions = flags.session;
  if (flags['codex-root']?.length) options.codexRoots = flags['codex-root'];
  if (flags['claude-root']?.length) options.claudeRoots = flags['claude-root'];
  return options;
}

function parseNumberFlag(flags, name, { min, max, integer = false } = {}) {
  if (flags[name] == null) return null;
  const value = Number(flags[name]);
  if (!Number.isFinite(value) || (integer && !Number.isInteger(value))) {
    throw new ValidationError(`--${name} must be a number.`, name);
  }
  if (min != null && value < min) throw new ValidationError(`--${name} must be >= ${min}.`, name);
  if (max != null && value > max) throw new ValidationError(`--${name} must be <= ${max}.`, name);
  return value;
}

async function readJsonInput(source, { cwd, stdin }) {
  let raw;
  if (source === '-') {
    if (typeof stdin === 'string') {
      raw = stdin;
    } else {
      const chunks = [];
      for await (const chunk of stdin) {
        chunks.push(Buffer.isBuffer(chunk) ? chunk.toString('utf8') : String(chunk));
      }
      raw = chunks.join('');
    }
  } else {
    try {
      raw = fs.readFileSync(path.resolve(cwd, source), 'utf8');
    } catch (error) {
      throw new ValidationError(`Cannot read plan file: ${source} (${error.message})`, 'plan');
    }
  }
  try {
    return JSON.parse(raw);
  } catch (error) {
    throw new ValidationError(`Invalid JSON in plan input: ${error.message}`, 'plan');
  }
}

function taskDataFromFlags(flags) {
  return {
    id: flags.id ?? undefined,
    title: flags.title,
    kind: flags.kind ?? undefined,
    status: flags.status ?? undefined,
    progress: parseNumberFlag(flags, 'progress', { min: 0, max: 100 }),
    effort: parseNumberFlag(flags, 'effort', { min: 0 }),
    startDate: flags.start ?? undefined,
    dueDate: flags.due ?? undefined,
    dependencies: flags.depends ?? undefined,
    blocker: flags.blocker ?? undefined,
  };
}

function formatSeconds(seconds) {
  if (seconds == null) return '—';
  const total = Math.max(0, Math.floor(seconds));
  const days = Math.floor(total / 86400);
  const hours = Math.floor((total % 86400) / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  if (days) return `${days}d ${hours}h`;
  if (hours) return `${hours}h ${minutes}m`;
  if (minutes) return `${minutes}m ${secs}s`;
  return `${secs}s`;
}

function formatForecast(forecast) {
  if (forecast.status === 'complete') return 'Complete';
  if (forecast.status === 'insufficient_data') {
    const planned = forecast.plannedDueDate ? `; plan due ${forecast.plannedDueDate}` : '';
    return `Insufficient data${planned}`;
  }
  const { optimistic, expected, pessimistic } = forecast.estimated;
  return `${expected.date} (${optimistic.date} – ${pessimistic.date}, confidence: ${forecast.confidence})`;
}

function formatSnapshot(snapshot) {
  const { project, state, forecast, timers } = snapshot;
  const stage = state.stages.find((item) => item.id === state.summary.activeStageId);
  const lines = [
    `Project: ${project.name}`,
    `Goal: ${project.goal || state.goal}`,
    `Goal status: ${snapshot.goalState?.status ?? 'unconfirmed'}`,
    `Progress: ${state.summary.percent}% (${state.summary.completedTasks}/${state.summary.totalTasks} tasks, remaining weight ${state.summary.remainingWeight})`,
    `Current stage: ${stage ? stage.title : '—'}`,
    `Project timer: ${formatSeconds(timers.project.elapsedSeconds)}`,
    `ETA: ${formatForecast(forecast)}`,
  ];
  if (snapshot.goalState?.file) lines.push(`Goal file: ${snapshot.goalState.file}`);
  if (snapshot.goalState?.readyToClose) {
    lines.push('Goal lifecycle: all tasks complete. Ask the user before running "goal close --reason completed --confirm".');
  }
  if (state.summary.blockedTasks) lines.push(`Blocked: ${state.summary.blockedTasks}`);
  if (snapshot.suggestions?.length) lines.push(`Suggestions: ${snapshot.suggestions.length}`);
  if (snapshot.concurrency?.overLimit) {
    lines.push(`Warning: ${snapshot.concurrency.active} tasks are in progress (limit ${snapshot.concurrency.limit}).`);
  }
  if (snapshot.emptyTasks?.length) {
    lines.push(`Empty tasks awaiting confirmation: ${snapshot.emptyTasks.map((task) => task.id).join(', ')}`);
  }
  if (snapshot.workflow?.configured) {
    lines.push(`Workflow: ${snapshot.workflow.profileLabel} (${snapshot.workflow.gates.mode} gates)`);
    if (snapshot.workflow.nextStep) lines.push(`Workflow next: ${snapshot.workflow.nextStep}`);
    if (snapshot.workflow.gates?.blockers?.length) {
      lines.push(`Workflow blockers: ${snapshot.workflow.gates.blockers.length}`);
    }
  }
  return `${lines.join('\n')}\n`;
}

function formatOrganizationLines(organization) {
  if (!organization || !organization.candidates?.length) return [];
  return [
    'Gantt Dashboard organization review:',
    `Report: ${organization.reportPath}`,
    ...organization.candidates.map((candidate) => (
      `  - ${candidate.id} | ${candidate.relativePath} | ${candidate.reason} | suggested: ${candidate.suggestedDestination}`
    )),
    'Ask the user which candidates to organize. Use "gantt-dashboard organize decide --accept ID --reject ID --confirm --home DIR --json".',
  ];
}

function attachOrganization(payload, organization) {
  return organization ? { ...payload, organization } : payload;
}

function writeLine(stream, line) {
  stream.write(`${line}\n`);
}

function formatUpdatePolicy(policy) {
  if (!policy) return 'not available';
  if (policy.consent === 'allowed') return 'background downloads enabled (explicit consent)';
  if (policy.consent === 'declined') return 'background downloads off (user declined)';
  return 'background downloads off (not answered)';
}

function outputSummary(io, flags, payload, humanText) {
  if (flags.json) {
    io.stdout.write(`${JSON.stringify(payload, null, 2)}\n`);
  } else {
    io.stdout.write(humanText);
  }
}

async function runInit(flags, cwd, io, now, stdin) {
  const projectHome = flags.home ? path.resolve(cwd, flags.home) : path.resolve(cwd);
  const name = flags.name ?? path.basename(projectHome);
  const goal = String(flags.goal ?? '').trim();
  if (!goal) {
    throw new ValidationError(
      'A user-confirmed goal is required. Run "goal inspect", guide the user through goal, scope, and acceptance confirmation, then pass --goal (and the confirmed lists) to init.',
      'goal',
    );
  }
  const effortUnit = flags['effort-unit'] ?? 'hours';
  const sources = flags.source?.length ? flags.source.map((raw) => sourceDescriptor(raw, projectHome)) : undefined;
  const plan = flags.plan ? await readJsonInput(flags.plan, { cwd, stdin }) : null;
  const requestedGoalId = flags['goal-id'] ? normalizeGoalId(flags['goal-id'], 'goal-id') : null;
  const result = await withWorkspaceLock(projectHome, 'registry', async () => {
    const existing = readGoalRegistry(projectHome);
    let goalId = requestedGoalId ?? existing?.defaultGoalId ?? 'main';
    let storageHome = projectHome;
    let nextRegistry = null;
    if (existing && requestedGoalId && !existing.goals.some((item) => item.id === requestedGoalId)) {
      nextRegistry = addGoalToRegistry(existing, { id: requestedGoalId, now: now() });
      storageHome = goalStorageHome(projectHome, nextRegistry.goals.find((item) => item.id === requestedGoalId));
    } else if (existing) {
      const context = resolveGoalContext(projectHome, requestedGoalId);
      goalId = context.goalId;
      storageHome = context.storageHome;
    } else if (goalId !== 'main') {
      storageHome = goalStorageHome(projectHome, {
        id: goalId,
        boardDir: `boards/${goalId}`,
      });
      nextRegistry = {
        schemaVersion: 1,
        defaultGoalId: goalId,
        goals: [{
          id: goalId,
          boardDir: `boards/${goalId}`,
          status: 'active',
          createdAt: now().toISOString(),
        }],
      };
    }
    const boardExisted = fs.existsSync(storageHome);
    try {
      const initialized = await initWorkspace(storageHome, {
        projectHome,
        name,
        goal,
        inScope: flags.scope ?? [],
        outOfScope: flags['out-of-scope'] ?? [],
        definitionOfDone: flags.acceptance ?? [],
        keyDecisions: flags['key-decision'] ?? [],
        preservedBehavior: flags['preserved-behavior'] ?? [],
        contextRefs: flags['context-ref'] ?? [],
        sources,
        effortUnit,
        plan,
        collectEvidence: !flags['no-logs'],
        logOptions: logOptionsFromFlags(flags),
        now: now(),
      });
      if (nextRegistry) writeGoalRegistry(projectHome, nextRegistry);
      return {
        ...initialized,
        projectHome,
        goalId,
        storageHome,
      };
    } catch (error) {
      if (!boardExisted && storageHome !== projectHome) {
        fs.rmSync(storageHome, { recursive: true, force: true });
      }
      throw error;
    }
  });
  setOwnershipLastCheckedVersion(projectHome, packageVersion());
  const sessionsAccepted = result.evidence.sessions.filter((session) => session.accepted).length;
  const sessionsScanned = result.evidence.sessions.length;
  const payload = {
    ok: true,
    projectHome,
    goalId: result.goalId,
    home: result.storageHome,
    project: result.manifest,
    snapshot: result.snapshot,
    diagnostics: result.diagnostics,
    suggestions: result.suggestions,
    sessions: { scanned: sessionsScanned, accepted: sessionsAccepted },
  };
  if (result.planSummary) payload.plan = result.planSummary;
  const text = [
    result.planSummary
      ? `Initialized ${result.manifest.name} from confirmed plan (${result.planSummary.addedStages} stages, ${result.planSummary.addedTasks} tasks).`
      : `Initialized ${result.manifest.name} at ${result.storageHome}`,
    ...(result.planSummary
      ? []
      : [
        `Scanned ${result.scan.documents.count} documents, ${result.scan.documents.ticketsCount} tickets, ${result.scan.git.repositories.length} Git repositories.`,
        `Agent sessions: ${sessionsAccepted} accepted / ${sessionsScanned} scanned.`,
      ]),
    formatSnapshot(result.snapshot),
    `Run "gantt-dashboard ensure --home ${JSON.stringify(projectHome)}${result.goalId === 'main' ? '' : ` --goal-id ${result.goalId}`} --json" to open and reuse the live dashboard.`,
    '',
  ].join('\n');
  outputSummary(io, flags, payload, text);
}

async function runSync(flags, cwd, io, now) {
  const context = resolveBoardCommand(flags, cwd);
  const home = context.storageHome;
  const result = await syncWorkspace(home, {
    now: now(),
    logOptions: logOptionsFromFlags(flags),
    rescanDocs: Boolean(flags.docs),
  });
  const payload = {
    ok: true,
    ...boardPayload(context),
    newEvents: result.newEvents.length,
    snapshot: result.snapshot,
    suggestions: result.suggestions,
    diagnostics: result.diagnostics,
  };
  const text = [
    `Synced ${result.snapshot.project.name} (${result.newEvents.length} new evidence events).`,
    formatSnapshot(result.snapshot),
    '',
  ].join('\n');
  outputSummary(io, flags, payload, text);
}

function sourceRefsFromFlags(flags) {
  const values = Array.isArray(flags.source) ? flags.source : flags.source ? [flags.source] : [];
  return values.map((value) => ({ path: value, label: path.basename(value) || value }));
}

function runAdd(flags, positional, cwd, io, now) {
  if (positional.length !== 1) {
    throw new ValidationError('Usage: gantt-dashboard add stage|task|requirement|test|decision ...', 'kind');
  }
  const kind = positional[0];
  if (!['stage', 'task', 'requirement', 'test', 'decision'].includes(kind)) {
    throw new ValidationError(`Unsupported item kind: ${kind}`, 'kind');
  }
  const context = resolveBoardCommand(flags, cwd);
  const home = context.storageHome;
  if (kind === 'stage') {
    const result = addWorkspaceStage(home, {
      id: flags.id ?? undefined,
      title: flags.title,
    }, { now: now() });
    const payload = { ok: true, kind, stage: result.stage, snapshot: result.snapshot };
    outputSummary(io, flags, payload, `Added stage ${result.stage.id} (${result.stage.title})\n`);
    return;
  }
  if (kind === 'task') {
    const result = addWorkspaceTask(home, taskDataFromFlags(flags), {
      stage: flags.stage ?? null,
      now: now(),
    });
    const payload = {
      ok: true,
      kind,
      task: result.task,
      stage: result.stage,
      snapshot: result.snapshot,
    };
    outputSummary(io, flags, payload, `Added task ${result.task.id} (${result.task.title})\n`);
    return;
  }
  const sourceRefs = sourceRefsFromFlags(flags);
  let data;
  if (kind === 'requirement') {
    data = {
      text: flags.text,
      status: flags.status ?? 'open',
      linkedTasks: flags.task ? [flags.task] : [],
      sourceRefs,
    };
  } else if (kind === 'test') {
    data = {
      name: flags.name ?? flags.text,
      command: flags.command ?? null,
      status: flags.status ?? 'not_run',
      taskId: flags.task ?? null,
      sourceRefs,
    };
  } else {
    data = {
      text: flags.text,
      status: flags.status ?? 'made',
      taskId: flags.task ?? null,
      sourceRefs,
    };
  }
  const result = addWorkspaceItem(home, kind, data, { now: now() });
  const payload = { ok: true, kind, item: result.item, snapshot: result.snapshot };
  outputSummary(io, flags, payload, `Added ${kind} ${result.item.id}\n`);
}

function runSet(flags, positional, cwd, io, now) {
  if (positional.length !== 2) {
    throw new ValidationError('Usage: gantt-dashboard set requirement|test|decision ID --status ...', 'id');
  }
  const [kind, id] = positional;
  if (!['requirement', 'test', 'decision'].includes(kind)) {
    throw new ValidationError(`Unsupported item kind: ${kind}`, 'kind');
  }
  const patch = {};
  if (flags.status != null) patch.status = flags.status;
  if (flags.text != null) patch.text = flags.text;
  if (flags.name != null) patch.name = flags.name;
  if (flags.command != null) patch.command = flags.command;
  if (flags.task != null) patch.taskId = flags.task;
  if (!Object.keys(patch).length) {
    throw new ValidationError('Provide at least one of --status, --text, --name, --command, or --task.', 'patch');
  }
  const context = resolveBoardCommand(flags, cwd);
  const home = context.storageHome;
  const result = setWorkspaceItem(home, kind, id, patch, { now: now() });
  const payload = { ok: true, kind, item: result.item, snapshot: result.snapshot };
  outputSummary(io, flags, payload, `Updated ${kind} ${result.item.id}\n`);
}

function formatPlanPreview(result) {
  const { summary, changes, notice } = result;
  const lines = ['Plan preview (read-only; no files changed).'];
  if (!summary.changed) {
    lines.push(`Result: ${notice.reason}`);
    return `${lines.join('\n')}\n`;
  }
  lines.push(`Why this appears: ${notice.reason}`);
  lines.push(`If confirmed: ${notice.effect}`);
  lines.push(`If cancelled: ${notice.cancellation}`);
  if (changes.addedStages.length) {
    lines.push(`New stages: ${changes.addedStages.map((stage) => stage.title).join(', ')}`);
  }
  if (changes.addedTasks.length) {
    lines.push(`New tasks: ${changes.addedTasks.map((task) => `${task.id} (${task.stageTitle})`).join(', ')}`);
  }
  if (changes.updatedTasks.length) {
    lines.push(`Updated tasks: ${changes.updatedTasks.map((task) => `${task.id} (${task.fields.join(', ')})`).join(', ')}`);
  }
  if (changes.renamedStages?.length) {
    lines.push(`Renamed stages: ${changes.renamedStages.map((stage) => `${stage.from} → ${stage.to}`).join(', ')}`);
  }
  if (changes.renamedGroups?.length) {
    lines.push(`Renamed groups: ${changes.renamedGroups.map((group) => `${group.from} → ${group.to}`).join(', ')}`);
  }
  if (changes.movedTasks?.length) {
    lines.push(`Moved tasks: ${changes.movedTasks.map((task) => `${task.taskId} (${task.from.stageTitle} → ${task.to.stageTitle}${task.to.groupTitle ? ` / ${task.to.groupTitle}` : ''})`).join(', ')}`);
  }
  if (changes.obsoleteTasks?.length) {
    lines.push(`Moved out of scope tasks: ${changes.obsoleteTasks.map((task) => `${task.taskId} (${task.reason})`).join(', ')}`);
  }
  if (changes.obsoleteStages?.length) {
    lines.push(`Moved out of scope stages: ${changes.obsoleteStages.map((stage) => `${stage.title} (${stage.reason})`).join(', ')}`);
  }
  lines.push(`Question: ${notice.question}`);
  return `${lines.join('\n')}\n`;
}

async function runPlan(flags, positional, cwd, io, now, stdin) {
  const action = positional[0];
  if (positional.length !== 1 || !['inspect', 'merge'].includes(action)) {
    throw new ValidationError('Usage: gantt-dashboard plan inspect|merge --file FILE|-', 'plan');
  }
  if (!flags.file) {
    throw new ValidationError('--file FILE|- is required for plan inspect or merge.', 'file');
  }
  const context = resolveBoardCommand(flags, cwd);
  const home = context.storageHome;
  const plan = await readJsonInput(flags.file, { cwd, stdin });
  if (action === 'inspect') {
    const result = previewWorkspacePlan(home, plan, { now: now() });
    const payload = {
      ok: true,
      ...boardPayload(context, { home: result.home }),
      previewOnly: true,
      requiresConfirmation: result.notice.requiresConfirmation,
      summary: result.summary,
      changes: result.changes,
      notice: result.notice,
    };
    outputSummary(io, flags, payload, formatPlanPreview(result));
    return;
  }
  const result = mergeWorkspacePlan(home, plan, { now: now() });
  const payload = {
    ok: true,
    ...boardPayload(context),
    summary: result.summary,
    snapshot: result.snapshot,
  };
  const mergedParts = [
    `+${result.summary.addedStages} stages`,
    `+${result.summary.addedTasks} tasks`,
    `${result.summary.updatedTasks} metadata updates`,
  ];
  if (result.summary.renamedStages) mergedParts.push(`${result.summary.renamedStages} stage renames`);
  if (result.summary.renamedGroups) mergedParts.push(`${result.summary.renamedGroups} group renames`);
  if (result.summary.movedTasks) mergedParts.push(`${result.summary.movedTasks} task moves`);
  if (result.summary.obsoletedTasks) mergedParts.push(`${result.summary.obsoletedTasks} tasks moved out of scope`);
  if (result.summary.obsoletedStages) mergedParts.push(`${result.summary.obsoletedStages} stages moved out of scope`);
  const text = [`Merged plan: ${mergedParts.join(', ')}.`];
  if (result.summary.emptyTasks.length) {
    text.push(`Empty tasks awaiting confirmation: ${result.summary.emptyTasks.map((task) => task.id).join(', ')}`);
  }
  text.push(formatSnapshot(result.snapshot).trimEnd());
  outputSummary(io, flags, payload, `${text.join('\n')}\n`);
}

function singleFlagValue(value, name) {
  if (!Array.isArray(value)) return value;
  if (value.length > 1) {
    throw new ValidationError(`--${name} accepts only one value here.`, name);
  }
  return value[0];
}

function parseOptionalGateList(value) {
  if (value == null) return undefined;
  const text = String(value).trim();
  if (!text || text.toLowerCase() === 'none') return [];
  return text.split(',').map((item) => item.trim()).filter(Boolean);
}

function formatWorkflowInspect(result) {
  const lines = [];
  const suggestion = result.suggestedProfile;
  if (!result.configured) {
    lines.push('Workflow: not configured');
    lines.push(`Suggested profile: ${suggestion.profile} (${suggestion.confidence} confidence)`);
    for (const reason of suggestion.reasons) lines.push(`  - ${reason}`);
    if (result.suggestedTracks.length) {
      lines.push(`Local worktree candidates: ${result.suggestedTracks.length}`);
      for (const candidate of result.suggestedTracks.slice(0, 5)) {
        const match = candidate.suggestedTaskId ? ` -> ${candidate.suggestedTaskId}` : '';
        lines.push(`  - ${candidate.label}${candidate.branch ? ` (${candidate.branch})` : ''}${match}`);
      }
    }
    lines.push(`Next: confirm with "workflow set profile --profile ${suggestion.profile} --confirm" after user approval.`);
    return `${lines.join('\n')}\n`;
  }
  const workflow = result.workflow;
  lines.push(`Workflow: ${workflow.profileLabel} (${workflow.gates.mode} gates)`);
  lines.push(`Profile detection suggestion: ${suggestion.profile} (${suggestion.confidence} confidence)`);
  lines.push(`Required gates: ${workflow.gates.required.length ? workflow.gates.required.join(', ') : 'none'}`);
  if (workflow.workflowState?.status === 'pending_confirmation') {
    lines.push('Authority status: pending confirmation (WORKFLOW.md changed since last confirmed write)');
  }
  lines.push('Steps:');
  for (const step of workflow.steps) {
    lines.push(`  - ${step.label}: ${step.status}${step.required ? ' [required]' : ''}`);
    for (const reason of step.reasons) lines.push(`      ${reason}`);
  }
  if (workflow.nextStep) lines.push(`Next: ${workflow.nextStep}`);
  if (workflow.gates.blockers.length) {
    lines.push('Blockers:');
    for (const blocker of workflow.gates.blockers) lines.push(`  - ${blocker.message}`);
  }
  if (workflow.missingEvidence.length) {
    lines.push(`Missing evidence: ${workflow.missingEvidence.length}`);
  }
  if (result.suggestedTracks.length) {
    lines.push(`Local worktree candidates: ${result.suggestedTracks.length}`);
    for (const candidate of result.suggestedTracks.slice(0, 5)) {
      const match = candidate.suggestedTaskId ? ` -> ${candidate.suggestedTaskId}` : '';
      lines.push(`  - ${candidate.label}${candidate.branch ? ` (${candidate.branch})` : ''}${match}`);
    }
  }
  return `${lines.join('\n')}\n`;
}

function runWorkflow(flags, positional, cwd, io, now) {
  const action = positional[0];
  const home = resolveBoardCommand(flags, cwd).storageHome;
  if (action === 'inspect' && positional.length === 1) {
    const result = inspectWorkspaceWorkflow(home, { now: now() });
    outputSummary(io, flags, result, formatWorkflowInspect(result));
    return;
  }
  if (action === 'set' && positional.length === 2) {
    const subject = positional[1];
    if (subject === 'profile') {
      const result = configureWorkspaceWorkflowProfile(home, {
        profile: flags.profile,
        confirm: Boolean(flags.confirm),
        now: now(),
      });
      outputSummary(
        io,
        flags,
        result,
        `Confirmed workflow profile: ${result.profile} (revision ${result.revision}).\n`,
      );
      return;
    }
    if (subject === 'gates') {
      const result = configureWorkspaceWorkflowGates(home, {
        mode: flags.mode,
        required: parseOptionalGateList(flags.require),
        confirm: Boolean(flags.confirm),
        now: now(),
      });
      outputSummary(
        io,
        flags,
        result,
        `Configured workflow gates: ${result.gates.mode} (${result.gates.required.join(', ') || 'none'}).\n`,
      );
      return;
    }
    if (subject === 'track') {
      if (!flags.task) throw new ValidationError('--task is required for workflow set track.', 'task');
      const kind = flags.kind ?? (flags.path || flags.branch ? 'worktree' : 'track');
      const result = bindWorkspaceWorkflowTrack(home, {
        taskId: flags.task,
        kind,
        label: flags.label,
        path: flags.path ?? null,
        branch: flags.branch ?? null,
        confirm: Boolean(flags.confirm),
        now: now(),
      });
      outputSummary(
        io,
        flags,
        result,
        `Bound ${result.track.kind} ${result.track.label} to task ${result.track.taskId}.\n`,
      );
      return;
    }
    if (subject === 'waiver') {
      const scope = singleFlagValue(flags.scope, 'scope');
      const result = addWorkspaceWorkflowWaiver(home, {
        scope,
        taskId: flags.task ?? null,
        refId: flags.ref ?? null,
        reason: flags.reason,
        approvedBy: flags['approved-by'],
        confirm: Boolean(flags.confirm),
        now: now(),
      });
      outputSummary(
        io,
        flags,
        result,
        `Recorded ${result.waiver.scope} waiver ${result.waiver.id}.\n`,
      );
      return;
    }
    if (subject === 'writeback') {
      if (!flags.id) throw new ValidationError('--id is required for workflow set writeback.', 'id');
      const result = setWorkspaceWorkflowWriteback(home, {
        id: flags.id,
        status: flags.status,
        approvedBy: flags['approved-by'] ?? null,
        confirm: Boolean(flags.confirm),
        now: now(),
      });
      outputSummary(
        io,
        flags,
        result,
        `Writeback ${result.writeback.id}: ${result.writeback.status}.\n`,
      );
      return;
    }
    throw new ValidationError(
      'Usage: gantt-dashboard workflow set profile|gates|track|waiver|writeback ...',
      'kind',
    );
  }
  if (action === 'review' && positional.length === 1) {
    if (!flags.task) throw new ValidationError('--task is required for workflow review.', 'task');
    const result = addWorkspaceWorkflowReview(home, {
      taskId: flags.task,
      standards: flags.standards,
      spec: flags.spec,
      risk: flags.risk,
      approval: flags.approval,
      approvedBy: flags['approved-by'] ?? null,
      note: flags.note ?? null,
      evidence: flags.evidence ?? [],
      confirm: Boolean(flags.confirm),
      now: now(),
    });
    outputSummary(
      io,
      flags,
      result,
      `Recorded review ${result.review.id} for task ${result.review.taskId}: ${result.review.standards}/${result.review.spec}, ${result.review.risk}, approval ${result.review.approval}.\n`,
    );
    return;
  }
  if (action === 'retro' && positional.length === 1) {
    const scope = singleFlagValue(flags.scope, 'scope');
    const result = addWorkspaceWorkflowRetro(home, {
      scope,
      refId: flags.ref ?? null,
      summary: flags.summary,
      lessons: flags.lesson ?? [],
      writebacks: flags.writeback ?? [],
      now: now(),
    });
    outputSummary(
      io,
      flags,
      result,
      `Recorded ${result.retro.scope} retro ${result.retro.id}${result.writebacks.length ? ` with ${result.writebacks.length} writeback proposal(s)` : ''}.\n`,
    );
    return;
  }
  throw new ValidationError(
    'Usage: gantt-dashboard workflow inspect|set|review|retro ...',
    'kind',
  );
}

function runRemove(flags, positional, cwd, io, now) {
  if (positional.length !== 2 || positional[0] !== 'task') {
    throw new ValidationError('Usage: gantt-dashboard remove task ID --confirm [--force]', 'task');
  }
  const context = resolveBoardCommand(flags, cwd);
  const home = context.storageHome;
  const result = removeWorkspaceTask(home, positional[1], {
    confirm: Boolean(flags.confirm),
    force: Boolean(flags.force),
    now: now(),
  });
  const payload = {
    ok: true,
    ...boardPayload(context),
    removed: result.removedTask,
    wasEmpty: result.wasEmpty,
    snapshot: result.snapshot,
  };
  outputSummary(io, flags, payload, `Removed task ${result.removedTask.id}\n`);
}

function runEvent(flags, cwd, io, now) {
  if (!flags.type) throw new ValidationError('--type is required for event.', 'type');
  const context = resolveBoardCommand(flags, cwd);
  const home = context.storageHome;
  const result = recordWorkspaceEvent(home, {
    type: flags.type,
    source: flags.source,
    taskId: flags.task,
    summary: flags.summary,
    name: flags.name,
    command: flags.command,
    status: flags.status,
    passedCount: parseNumberFlag(flags, 'passed-count', { min: 0, integer: true }),
    failedCount: parseNumberFlag(flags, 'failed-count', { min: 0, integer: true }),
    skippedCount: parseNumberFlag(flags, 'skipped-count', { min: 0, integer: true }),
    durationSeconds: parseNumberFlag(flags, 'duration-seconds', { min: 0, integer: true }),
  }, { now: now() });
  const payload = {
    ok: true,
    ...boardPayload(context),
    event: result.event,
    applied: result.applied,
    suggestion: result.suggestion ?? null,
    snapshot: result.snapshot,
  };
  const lines = [`Recorded ${result.event.type}`];
  if (!result.applied && result.suggestion) lines.push(`Suggestion: ${result.suggestion.reason}`);
  lines.push(formatSnapshot(result.snapshot));
  outputSummary(io, flags, payload, lines.join('\n'));
}

async function runStatus(flags, cwd, io, now) {
  const context = resolveBoardCommand(flags, cwd);
  const home = context.storageHome;
  const snapshot = readSnapshot(home, { now: now() });
  const { organizationPresentation } = await import('./organization.mjs');
  const organization = organizationPresentation(context.projectHome, {
    surface: 'cli',
    now: now(),
  });
  if (flags.json) {
    io.stdout.write(`${JSON.stringify(attachOrganization(snapshot, organization), null, 2)}\n`);
    return;
  }
  io.stdout.write(formatSnapshot(snapshot));
  io.stdout.write(`Stages:\n${snapshot.state.stages.map((stage) => `  - ${stage.title}: ${stage.progress}%`).join('\n')}\n`);
  if (snapshot.suggestions.length) {
    io.stdout.write(`Open suggestions: ${snapshot.suggestions.length}\n`);
  }
  const organizationLines = formatOrganizationLines(organization);
  if (organizationLines.length) io.stdout.write(`${organizationLines.join('\n')}\n`);
}

function runUpdate(flags, cwd, io, now) {
  const context = resolveBoardCommand(flags, cwd);
  const home = context.storageHome;
  if (!flags.task) throw new ValidationError('--task is required for update.', 'task');
  const status = flags.status ?? null;
  const progress = parseNumberFlag(flags, 'progress', { min: 0, max: 100 });
  const effort = parseNumberFlag(flags, 'effort', { min: 0 });
  const note = flags.note ?? null;
  const result = updateWorkspace(home, {
    taskId: flags.task,
    status,
    progress,
    effort,
    note,
    now: now(),
  });
  const payload = {
    ok: true,
    ...boardPayload(context),
    task: result.task,
    events: result.events,
    snapshot: result.snapshot,
  };
  const text = [
    `Updated ${result.task.id}: ${result.task.status} (${result.task.progress}%)`,
    formatSnapshot(result.snapshot),
    '',
  ].join('\n');
  outputSummary(io, flags, payload, text);
}

async function runServe(flags, cwd, io, now) {
  const context = resolveBoardCommand(flags, cwd);
  const home = context.projectHome;
  const port = parseNumberFlag(flags, 'port', { min: 0, max: 65535, integer: true }) ?? 4276;
  const idleMinutes = parseNumberFlag(flags, 'idle-minutes', { min: 0 }) ?? 60;
  const syncSeconds = parseNumberFlag(flags, 'sync-seconds', { min: 0 }) ?? 15;
  const handle = await startServer({
    home,
    port,
    idleMs: idleMinutes * 60_000,
    open: !flags['no-open'],
    syncIntervalMs: syncSeconds * 1000,
    syncLogOptions: logOptionsFromFlags(flags),
    now,
  });
  const urlish = (flags['goal-id'] || fs.existsSync(goalRegistryPath(context.projectHome)))
    ? appendGoalQuery(handle.url, context.goalId)
    : handle.url;
  const payload = { ok: true, home, goalId: context.goalId, url: urlish, port: handle.port, pid: handle.pid };
  if (flags.json) {
    io.stdout.write(`${JSON.stringify(payload)}\n`);
  } else {
    writeLine(io.stdout, `Gantt Dashboard: ${urlish}`);
    writeLine(io.stdout, `Project: ${home}`);
    writeLine(io.stdout, 'Press Ctrl+C to stop.');
  }
}

async function runEnsure(flags, cwd, io) {
  const context = resolveBoardCommand(flags, cwd);
  const home = context.projectHome;
  const port = parseNumberFlag(flags, 'port', { min: 0, max: 65535, integer: true }) ?? 4276;
  const idleMinutes = parseNumberFlag(flags, 'idle-minutes', { min: 0 }) ?? 60;
  const syncSeconds = parseNumberFlag(flags, 'sync-seconds', { min: 0 }) ?? 15;
  const open = flags.open ?? 'none';
  if (!['none', 'system'].includes(open)) {
    throw new ValidationError('Usage: gantt-dashboard ensure [--open system|none]', 'open');
  }
  const result = await ensureServer({
    home,
    goalId: context.goalId,
    port,
    idleMinutes,
    syncSeconds,
    open,
  });
  const { organizationPresentation } = await import('./organization.mjs');
  const organization = organizationPresentation(context.projectHome, {
    surface: 'cli',
    now: new Date(),
  });
  const payload = attachOrganization({
    ...result,
    goalId: context.goalId,
    home,
    url: result.url,
    opened: Boolean(result.opened),
  }, organization);
  if (flags.json) {
    io.stdout.write(`${JSON.stringify(payload, null, 2)}\n`);
    return;
  }
  writeLine(io.stdout, `Gantt Dashboard: ${payload.url}`);
  writeLine(io.stdout, `Project: ${payload.home}`);
  writeLine(io.stdout, `Reused: ${payload.reused ? 'yes' : 'no'}`);
  if (payload.opened) writeLine(io.stdout, 'Opened in the system browser.');
  else writeLine(io.stdout, 'Open this URL with the agent browser or run ensure with --open system.');
  const organizationLines = formatOrganizationLines(organization);
  if (organizationLines.length) writeLine(io.stdout, organizationLines.join('\n'));
}

async function runStop(flags, cwd, io) {
  const home = findProjectHome(flags, cwd);
  requireRegisteredProject(home);
  const result = await stopServer({ home });
  const payload = { ...result, ok: true };
  if (flags.json) {
    io.stdout.write(`${JSON.stringify(payload, null, 2)}\n`);
    return;
  }
  if (payload.stopped) writeLine(io.stdout, `Stopped Gantt Dashboard server ${payload.pid}.`);
  else if (payload.cleaned) writeLine(io.stdout, 'Removed stale dashboard server registry.');
  else writeLine(io.stdout, 'No managed dashboard server was running.');
}

async function runDoctor(flags, cwd, io, now) {
  const allowedFlags = new Set(['home', 'json', 'help', 'version']);
  const unknownFlag = Object.keys(flags).find((name) => !allowedFlags.has(name));
  if (unknownFlag) {
    throw new ValidationError(`Unknown flag for doctor: --${unknownFlag}`, 'flag');
  }
  const home = findProjectHome(flags, cwd);
  const report = await inspectDoctor(home, {
    now: now(),
    version: packageVersion(),
  });
  if (flags.json) {
    io.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
  } else {
    io.stdout.write(formatDoctorReport(report));
  }
  return report.exitCode;
}

function installModeFromFlags(flags) {
  if (flags.global && flags.project) {
    throw new ValidationError('Use either --global or --project, not both.', 'mode');
  }
  return flags.project ? 'project' : 'global';
}

function validateInstallerFlags(flags, { allowRollback = false } = {}) {
  const allowed = new Set([
    'global',
    'project',
    'with-adapters',
    'json',
    'help',
    'version',
    ...(allowRollback ? ['rollback'] : []),
  ]);
  const unknown = Object.keys(flags).find((name) => !allowed.has(name));
  if (unknown) {
    throw new ValidationError(`Unknown flag for this install command: --${unknown}`, 'flag');
  }
}

async function promptForUpdatePolicy(stdin, stdout, prompt) {
  if (!stdin?.isTTY || !stdout?.isTTY || !prompt) return null;
  const readline = createInterface({ input: stdin, output: stdout });
  try {
    const answer = await readline.question(`${prompt.question} [y/N] `);
    return /^(?:y|yes)$/i.test(answer.trim());
  } catch {
    return null;
  } finally {
    readline.close();
  }
}

async function runInstall(flags, cwd, io, now, stdin) {
  validateInstallerFlags(flags, { allowRollback: true });
  const mode = installModeFromFlags(flags);
  if (flags.rollback && flags['with-adapters']) {
    throw new ValidationError('Use --rollback without --with-adapters; adapter links stay on the stable current path.', 'rollback');
  }
  const version = packageVersion();
  const sourceSkillDir = path.resolve(LIB_DIR, '..', '..');
  const result = await installSkill({
    mode,
    projectHome: mode === 'project' ? path.resolve(cwd) : null,
    version,
    sourceSkillDir,
    withAdapters: Boolean(flags['with-adapters']),
    rollback: Boolean(flags.rollback),
    now: now(),
  });
  if (!flags.json && result.updatePolicyPrompt) {
    const allow = await promptForUpdatePolicy(stdin, io.stdout, result.updatePolicyPrompt);
    if (allow != null) {
      const policyResult = setUpdatePolicy({
        root: result.root,
        allow,
        now: now(),
      });
      result.updatePolicy = policyResult.policy;
      result.updatePolicyPrompt = null;
    }
  }
  const lines = [];
  if (result.action === 'rolled_back') {
    lines.push(`Rolled back Gantt Dashboard to v${result.version} (${result.mode}).`);
  } else if (result.upgraded) {
    lines.push(`Upgraded Gantt Dashboard to v${result.version} from v${result.previousVersion} (${result.mode}).`);
  } else if (result.reinstalled) {
    lines.push(`Reinstalled Gantt Dashboard v${result.version} (${result.mode}).`);
  } else {
    lines.push(`Installed Gantt Dashboard v${result.version} (${result.mode}).`);
  }
  lines.push(`Current: ${result.currentLink}`);
  lines.push(`Skill: ${result.skillPath}`);
  if (result.updatePolicy) {
    lines.push(`Update policy: ${formatUpdatePolicy(result.updatePolicy)}`);
  }
  if (result.updatePolicyPrompt) {
    lines.push(`Update policy question (asked once): ${result.updatePolicyPrompt.question}`);
    lines.push('Enable: npx gantt-dashboard@latest version policy enable --json');
    lines.push('Keep off: npx gantt-dashboard@latest version policy disable --json');
  }
  for (const warning of result.cleanupWarnings ?? []) {
    lines.push(`Warning: ${warning}`);
  }
  outputSummary(io, flags, result, `${lines.join('\n')}\n`);
}

async function runUninstall(flags, cwd, io, now) {
  validateInstallerFlags(flags);
  const mode = installModeFromFlags(flags);
  const result = await uninstallSkill({
    mode,
    projectHome: mode === 'project' ? path.resolve(cwd) : null,
    withAdapters: Boolean(flags['with-adapters']),
    now: now(),
  });
  let text;
  if (result.uninstalled) {
    const lines = [`Uninstalled Gantt Dashboard v${result.version} (${result.mode}).`];
    lines.push(result.rootRemoved ? `Removed: ${result.root}` : `Retained managed root: ${result.root}`);
    for (const warning of result.cleanupWarnings ?? []) {
      lines.push(`Warning: ${warning}`);
    }
    text = `${lines.join('\n')}\n`;
  } else {
    text = `No managed Gantt Dashboard installation found for ${result.mode} mode.\n`;
  }
  outputSummary(io, flags, result, text);
}

function validateVersionFlags(flags, allowed, subcommand) {
  const unknown = Object.keys(flags).find((name) => !allowed.has(name));
  if (unknown) {
    throw new ValidationError(
      `Unknown flag for version ${subcommand}: --${unknown}`,
      'flag',
    );
  }
}

function optionalProjectHome(flags, cwd) {
  if (flags.home) return path.resolve(cwd, flags.home);
  const home = findProjectHome({}, cwd);
  return fs.existsSync(dashboardPath(home, 'project.json')) ? home : null;
}

async function serverVersionStatus(home, installedVersion) {
  if (!home) {
    return {
      running: false,
      registryPresent: false,
      stale: false,
      version: null,
      url: null,
      pid: null,
    };
  }
  const registry = readServerRegistry(home);
  if (!registry) {
    return {
      running: false,
      registryPresent: false,
      stale: false,
      version: null,
      url: null,
      pid: null,
    };
  }
  const health = registry.url
    ? await checkServerHealth(registry.url, home, { timeoutMs: 600 })
    : null;
  const version = health?.version ?? registry.version ?? null;
  return {
    running: Boolean(health),
    registryPresent: true,
    stale: Boolean(health && version !== installedVersion),
    version,
    url: registry.url ?? null,
    pid: Number(registry.pid) || null,
  };
}

function formatVersionStatus(result) {
  const lines = [
    `Installed: v${result.installed.version} (${result.installed.mode})`,
  ];
  if (result.installed.previousVersion) {
    lines.push(`Rollback version: v${result.installed.previousVersion}`);
  }
  if (result.policy) {
    lines.push(`Update policy: ${formatUpdatePolicy(result.policy)}`);
  }
  lines.push(
    result.staged
      ? `Staged update: v${result.staged.version} (verified, awaiting confirmation)`
      : 'Staged update: none',
  );
  lines.push(
    result.latest?.version
      ? `Last check: v${result.latest.version} (${result.latest.status})`
      : 'Last check: not checked',
  );
  if (result.server?.running) {
    const serverVersion = result.server.version ? `v${result.server.version}` : 'unknown version';
    lines.push(
      `Dashboard server: ${serverVersion}${result.server.stale ? ' (stale; reopen after upgrade)' : ' (current)'}`,
    );
  } else if (result.server?.registryPresent) {
    lines.push('Dashboard server: registry exists, but the server is not healthy');
  } else {
    lines.push('Dashboard server: not running');
  }
  if (result.policyPrompt) {
    lines.push(`Update policy question (asked once): ${result.policyPrompt.question}`);
  }
  return `${lines.join('\n')}\n`;
}

async function runVersion(flags, positional, cwd, io, now, fetchImpl) {
  const subcommand = positional[0];
  if (!subcommand) {
    throw new ValidationError(
      'Usage: gantt-dashboard version status|check|policy|prompt|decide|install ...',
      'kind',
    );
  }
  if (subcommand === 'status') {
    validateVersionFlags(flags, new Set(['home', 'json', 'help', 'version']), 'status');
    const home = optionalProjectHome(flags, cwd);
    const result = buildVersionStatusLocal({
      home,
      skillDir: SKILL_DIR,
      now: now(),
    });
    result.server = await serverVersionStatus(home, result.installed.version);
    outputSummary(io, flags, result, formatVersionStatus(result));
    return 0;
  }
  if (subcommand === 'check') {
    validateVersionFlags(flags, new Set(['json', 'help', 'version']), 'check');
    const result = await checkForUpdate({
      skillDir: SKILL_DIR,
      fetchImpl,
      now: now(),
    });
    let text;
    if (result.status === 'unavailable') {
      text = `Update check unavailable: ${result.error}\nInstalled: v${result.currentVersion}\n`;
    } else {
      const lines = [
        `Installed: v${result.currentVersion}`,
        `Latest: v${result.latestVersion}`,
        `Status: ${result.status}`,
      ];
      if (result.updateAvailable) lines.push(`Recommended: ${result.recommendedAction}`);
      text = `${lines.join('\n')}\n`;
    }
    outputSummary(io, flags, result, text);
    return 0;
  }
  if (subcommand === 'policy') {
    if (positional.length !== 2 || !['enable', 'disable'].includes(positional[1])) {
      throw new ValidationError(
        'Usage: gantt-dashboard version policy enable|disable [--global|--project] [--json]',
        'arguments',
      );
    }
    validateVersionFlags(
      flags,
      new Set(['global', 'project', 'json', 'help', 'version']),
      'policy',
    );
    const scopeMode = flags.global || flags.project ? installModeFromFlags(flags) : null;
    const install = resolveManagedInstall({
      skillDir: SKILL_DIR,
      scopeMode,
      projectHome: findProjectHome({}, cwd),
    });
    if (!install) {
      throw new ValidationError(
        'No managed Gantt Dashboard installation was found. Run install first.',
        'install',
      );
    }
    const result = setUpdatePolicy({
      root: install.root,
      allow: positional[1] === 'enable',
      now: now(),
    });
    const text = [
      `Update policy: ${formatUpdatePolicy(result.policy)}`,
      `Scope: ${install.mode}`,
      `Root: ${install.root}`,
      result.policy.backgroundDownload
        ? 'Activation: the running dashboard server will use this policy after its next restart.'
        : 'Activation: background preparation is disabled.',
      '',
    ].join('\n');
    outputSummary(io, flags, result, text);
    return 0;
  }
  if (subcommand === 'prompt') {
    validateVersionFlags(flags, new Set(['home', 'claim', 'json', 'help', 'version']), 'prompt');
    const home = findProjectHome(flags, cwd);
    requireProject(home);
    const result = claimVersionPrompt({
      home,
      skillDir: SKILL_DIR,
      claim: Boolean(flags.claim),
      now: now(),
    });
    let text;
    if (result.shouldAsk && result.prompt) {
      text = [
        result.prompt.question,
        ...result.prompt.options.map((option) => `- ${option.label}: ${option.command}`),
        '',
      ].join('\n');
    } else {
      text = `No update prompt: ${result.reason}\n`;
    }
    outputSummary(io, flags, result, text);
    return 0;
  }
  if (subcommand === 'decide') {
    if (positional.length !== 2 || !['later', 'skip'].includes(positional[1])) {
      throw new ValidationError(
        'Usage: gantt-dashboard version decide later|skip [--home DIR] [--json]',
        'arguments',
      );
    }
    validateVersionFlags(flags, new Set(['home', 'json', 'help', 'version']), 'decide');
    const home = findProjectHome(flags, cwd);
    requireProject(home);
    const result = recordVersionDecision({
      home,
      decision: positional[1],
      skillDir: SKILL_DIR,
      now: now(),
    });
    const text = [
      `Staged update v${result.version}: ${result.decision}`,
      result.deferredUntil ? `Next prompt after: ${result.deferredUntil}` : null,
      '',
    ].filter((line) => line != null).join('\n');
    outputSummary(io, flags, result, text);
    return 0;
  }
  if (subcommand === 'install') {
    if (positional.length !== 1) {
      throw new ValidationError(
        'Usage: gantt-dashboard version install [--home DIR] --confirm [--json]',
        'arguments',
      );
    }
    validateVersionFlags(flags, new Set(['home', 'confirm', 'json', 'help', 'version']), 'install');
    if (!flags.confirm) {
      throw new ValidationError(
        'User confirmation is required for a staged update. Re-run with --confirm after the user agrees.',
        'confirm',
      );
    }
    const home = optionalProjectHome(flags, cwd);
    const install = resolveManagedInstall({
      skillDir: SKILL_DIR,
      projectHome: home,
    });
    if (!install) {
      throw new ValidationError(
        'No managed Gantt Dashboard installation was found. Run install first.',
        'install',
      );
    }
    const result = await installStagedUpdate({
      home: home ?? (install.mode === 'project' ? path.resolve(install.root, '..', '..') : null),
      skillDir: SKILL_DIR,
      now: now(),
    });
    const stopHome = home ?? (install.mode === 'project' ? path.resolve(install.root, '..', '..') : null);
    let serverStopped = false;
    let serverStopWarning = null;
    if (stopHome) {
      try {
        const stop = await stopServer({ home: stopHome });
        serverStopped = Boolean(stop.stopped);
      } catch (error) {
        serverStopWarning = error?.message ?? String(error);
      }
    }
    const payload = {
      ...result,
      serverStopped,
      serverStopWarning,
    };
    const lines = [
      `Updated Gantt Dashboard to v${result.version} (${result.mode}).`,
      `Previous version retained: v${result.previousVersion}`,
      result.serverStopped
        ? 'Stopped the old local dashboard server; run ensure to reopen it with the new version.'
        : null,
      result.serverStopWarning ? `Warning: could not stop the old dashboard server: ${result.serverStopWarning}` : null,
      'Restart this Agent session before relying on the updated Skill instructions.',
      '',
    ].filter((line) => line != null).join('\n');
    outputSummary(io, flags, payload, lines);
    return 0;
  }
  throw new ValidationError(`Unknown version command: ${subcommand}`, 'kind');
}

function runAdapter(flags, positional, cwd, io) {
  if (positional.length !== 1 || positional[0] !== 'context') {
    throw new ValidationError('Usage: gantt-dashboard adapter context [--home DIR] [--json]', 'kind');
  }
  const context = buildAdapterContext({
    home: flags.home ?? undefined,
    cwd,
  });
  if (flags.json) {
    io.stdout.write(`${JSON.stringify(context, null, 2)}\n`);
  } else {
    io.stdout.write(`${context.instruction}\n`);
  }
}

function runHelpPrompt(flags, cwd, io, now) {
  return runHelpPromptInternal(flags, cwd, io, now);
}

function formatOrganizationReport(report) {
  if (!report) return 'No organization report found.\n';
  const lines = [
    `Organization status: ${report.status}`,
    `Report: Gantt Dashboard/${ORGANIZATION_REPORT_FILENAME}`,
    `Candidates: ${report.candidates.length}`,
    ...report.candidates.map((candidate) => (
      `  - [${candidate.state}] ${candidate.id} | ${candidate.relativePath} | ${candidate.reason} | suggested: ${candidate.suggestedDestination}`
    )),
  ];
  return `${lines.join('\n')}\n`;
}

async function runOrganize(flags, positional, cwd, io, now) {
  const action = positional[0];
  const { decideOrganizationCandidates, organizationStatus } = await import('./organization.mjs');
  const allowed = new Set(['home', 'json', 'help', 'version', 'confirm', 'accept', 'reject']);
  const unknown = Object.keys(flags).find((name) => !allowed.has(name));
  if (unknown) {
    throw new ValidationError(`Unknown flag for organize ${action}: --${unknown}`, 'flag');
  }
  const projectHome = findProjectHome(flags, cwd);
  if (action === 'status') {
    if (flags.confirm || flags.accept || flags.reject) {
      throw new ValidationError('organize status is read-only.', 'flag');
    }
    const report = organizationStatus(projectHome);
    outputSummary(
      io,
      flags,
      { ok: true, organization: report },
      formatOrganizationReport(report),
    );
    return;
  }
  if (action === 'decide') {
    if (!flags.confirm) {
      throw new ValidationError(
        'organize decide requires explicit user confirmation (--confirm).',
        'confirm',
      );
    }
    if (!flags.accept?.length && !flags.reject?.length) {
      throw new ValidationError('Provide at least one --accept or --reject candidate id.', 'id');
    }
    const report = decideOrganizationCandidates({
      projectHome,
      accept: flags.accept ?? [],
      reject: flags.reject ?? [],
      now: now(),
    });
    outputSummary(
      io,
      flags,
      { ok: true, organization: report },
      formatOrganizationReport(report),
    );
    return;
  }
  throw new ValidationError('Usage: gantt-dashboard organize status|decide ...', 'kind');
}

function runHelpPromptInternal(flags, cwd, io, now) {
  const allowed = new Set(['home', 'goal-id', 'trigger', 'lang', 'claim', 'json', 'help', 'version']);
  const unknown = Object.keys(flags).find((name) => !allowed.has(name));
  if (unknown) {
    throw new ValidationError(`Unknown flag for help prompt: --${unknown}`, 'flag');
  }
  const context = resolveBoardCommand(flags, cwd);
  const trigger = flags.trigger ?? 'auto';
  if (!HELP_TRIGGERS.includes(trigger)) {
    throw new ValidationError(
      `--trigger must be one of ${HELP_TRIGGERS.join(', ')}.`,
      'trigger',
    );
  }
  const language = flags.lang === 'zh' ? 'zh' : 'en';
  let updatePrompt = null;
  try {
    updatePrompt = claimVersionPrompt({
      home: context.projectHome,
      skillDir: SKILL_DIR,
      claim: false,
      now: now(),
    });
  } catch {
    updatePrompt = null;
  }
  const result = updatePrompt?.shouldAsk
    ? {
      ok: true,
      show: false,
      kind: 'none',
      reason: 'update_prompt',
      suppressedBy: 'update_prompt',
      claimed: false,
      rows: [],
      catalog: [],
      goalId: context.goalId,
      generatedAt: now().toISOString(),
    }
    : claimQuickActionsPrompt({
      home: context.storageHome,
      goalId: context.goalId,
      now: now(),
      trigger,
      claim: Boolean(flags.claim),
      language,
    });
  const payload = {
    ...result,
    projectHome: context.projectHome,
    home: context.storageHome,
  };
  let text;
  if (result.show) {
    const header = language === 'zh' ? '快捷操作：' : 'Quick actions:';
    text = `${[
      header,
      ...result.rows.map((row) => `${row.word} | ${row.label} | ${row.prompt}`),
      '',
    ].join('\n')}\n`;
  } else if (result.suppressedBy === 'update_prompt') {
    text = 'No shortcut table now: the update prompt takes precedence.\n';
  } else {
    text = `No shortcut table now (${result.reason}).\n`;
  }
  outputSummary(io, flags, payload, text);
}

async function runGoal(flags, positional, cwd, io, now) {
  const action = positional[0];
  const projectHome = findProjectHome(flags, cwd);
  if (action === 'list') {
    requireRegisteredProject(projectHome);
    const goals = listGoalSummaries(projectHome, { all: Boolean(flags.all) });
    const payload = { ok: true, projectHome, defaultGoalId: readGoalRegistry(projectHome)?.defaultGoalId ?? null, goals };
    const text = goals.length
      ? [
        'Goals:',
        ...goals.map((goal) => `  ${goal.isDefault ? '*' : ' '} ${goal.id} | ${goal.status} | ${goal.progress == null ? '—' : `${goal.progress}%`} | ${goal.goal ?? goal.name}`),
        '',
      ].join('\n')
      : 'No tracked goals found.\n';
    outputSummary(io, flags, payload, text);
    return;
  }
  if (action === 'use') {
    if (positional.length !== 2) {
      throw new ValidationError('Usage: gantt-dashboard goal use ID [--json]', 'goalId');
    }
    const registry = requireRegisteredProject(projectHome);
    const result = await withWorkspaceLock(projectHome, 'registry', () => {
      const next = setDefaultGoal(registry, positional[1]);
      writeGoalRegistry(projectHome, next);
      return next;
    });
    const payload = { ok: true, projectHome, defaultGoalId: result.defaultGoalId };
    outputSummary(io, flags, payload, `Default goal: ${result.defaultGoalId}\n`);
    return;
  }
  let home = projectHome;
  const registry = readGoalRegistry(projectHome);
  if (registry) {
    home = resolveGoalContext(projectHome, flags['goal-id'] ?? null).storageHome;
  }
  if (action === 'inspect') {
    const result = inspectWorkspaceGoal(home, { now: now() });
    const { organizationPresentation } = await import('./organization.mjs');
    const organization = organizationPresentation(projectHome, {
      surface: 'cli',
      now: now(),
    });
    if (flags.json) {
      io.stdout.write(`${JSON.stringify(attachOrganization(result, organization), null, 2)}\n`);
      return;
    }
    const lines = [`Goal status: ${result.goalState.status}`];
    const nextStep = result.confirmationFlow?.nextStep ?? null;
    const nextStepHints = {
      goal: 'Ask only about the project goal first. Do not report progress, ETA, or task-plan changes yet.',
      scope: 'Ask the user to confirm in-scope work, PRD coverage if relevant, and exclusions.',
      acceptance: 'Ask the user to confirm or revise acceptance criteria.',
      review_manual_edit: 'Show the old-to-new GOAL.md differences and ask the user to confirm them.',
      confirm_close: 'All tasks are complete. Ask before closing tracking and deleting GOAL.md.',
    };
    if (nextStep) lines.push(`Next step: ${nextStepHints[nextStep] ?? nextStep}`);
    if (result.confirmed?.goal && nextStep !== 'review_manual_edit') {
      lines.push(`Confirmed goal: ${result.confirmed.goal}`);
    }
    if (nextStep === 'goal') {
      if (result.candidate.goal) {
        lines.push(`Candidate goal: ${result.candidate.goal}`);
      } else if (result.legacyProjection?.goal) {
        lines.push(`Legacy candidate (unconfirmed): ${result.legacyProjection.goal}`);
      } else {
        lines.push('No goal candidate found. Ask the user what outcome the project should produce.');
      }
      if (result.prdFiles.length) {
        lines.push(`PRD context: ${result.prdFiles.join(', ')}`);
        lines.push('Ask whether the confirmed goal includes all relevant PRD content during the scope step.');
      }
    } else if (Object.keys(result.candidateChanges ?? {}).length) {
      lines.push(`Context changes: ${Object.keys(result.candidateChanges).join(', ')}`);
    } else if (result.pendingEdit) {
      lines.push(`Unconfirmed GOAL.md edits: ${Object.keys(result.pendingEditChanges ?? {}).join(', ') || 'content'}`);
    }
    const organizationLines = formatOrganizationLines(organization);
    io.stdout.write(`${[...lines, ...organizationLines].join('\n')}\n`);
    return;
  }
  if (action === 'confirm') {
    const context = resolveBoardCommand(flags, cwd);
    const boardHome = context.storageHome;
    requireProject(home);
    if (flags['from-file'] && (
      flags.goal
      || flags.scope?.length
      || flags['out-of-scope']?.length
      || flags.acceptance?.length
      || flags['key-decision']?.length
      || flags['preserved-behavior']?.length
      || flags['context-ref']?.length
    )) {
      throw new ValidationError(
        'Use --from-file alone when confirming a reviewed GOAL.md edit.',
        'from-file',
      );
    }
    const result = confirmWorkspaceGoal(boardHome, {
      goal: flags.goal,
      inScope: flags.scope ?? [],
      outOfScope: flags['out-of-scope'] ?? [],
      definitionOfDone: flags.acceptance ?? [],
      keyDecisions: flags['key-decision'] ?? [],
      preservedBehavior: flags['preserved-behavior'] ?? [],
      contextRefs: flags['context-ref'] ?? [],
      fromFile: flags['from-file'] ? path.resolve(cwd, flags['from-file']) : null,
      confirm: Boolean(flags.confirm),
      now: now(),
    });
    outputSummary(
      io,
      flags,
      result,
      `Confirmed project goal in ${result.goalFile} (revision ${result.revision}).\n`,
    );
    return;
  }
  if (action === 'close') {
    const context = resolveBoardCommand(flags, cwd);
    const boardHome = context.storageHome;
    const result = closeWorkspaceGoal(boardHome, {
      reason: flags.reason,
      confirm: Boolean(flags.confirm),
      now: now(),
    });
    if (fs.existsSync(goalRegistryPath(context.projectHome))) {
      await withWorkspaceLock(context.projectHome, 'registry', () => {
        const current = readGoalRegistry(context.projectHome);
        const status = flags.reason === 'completed'
          ? 'completed'
          : flags.reason === 'deleted' ? 'deleted' : 'archived';
        writeGoalRegistry(context.projectHome, setGoalStatus(current, context.goalId, status));
      });
    }
    outputSummary(
      io,
      flags,
      result,
      `Closed tracked goal (${result.reason}); ${result.removed ? 'removed GOAL.md' : 'GOAL.md was already absent'}.\n`,
    );
    return;
  }
  throw new ValidationError('Usage: gantt-dashboard goal list|use|inspect|confirm|close ...', 'kind');
}

async function runWall(flags, positional, cwd, io, now) {
  const action = positional[0] ?? 'ensure';
  const root = resolveWallRoot();
  if (action === 'list') {
    const snapshot = buildWallSnapshot({ root, now: now() });
    if (flags.json) {
      io.stdout.write(`${JSON.stringify({ ok: true, ...snapshot }, null, 2)}\n`);
      return;
    }
    const lines = [
      `Local active goals: ${snapshot.capacity.activeGoalCount}/${snapshot.limits.maxLocalGoals}`,
      ...snapshot.lines.map((line, index) => `Line ${index + 1}: ${line.length ? line.map((item) => `${item.projectName} ${Math.round(item.progress)}%`).join(' | ') : '(empty)'}`),
      ...(snapshot.overflow.length ? [`Overflow (legacy data preserved): ${snapshot.overflow.map((item) => item.projectName).join(' | ')}`] : []),
    ];
    io.stdout.write(`${lines.join('\n')}\n`);
    return;
  }
  if (action === 'register' || action === 'unregister') {
    const target = flags.home ? path.resolve(cwd, flags.home) : (action === 'register' ? findProjectHome(flags, cwd) : path.resolve(cwd));
    const registry = action === 'register'
      ? registerWallProject(target, { root, now: now() })
      : unregisterWallProject(target, { root, now: now() });
    const payload = { ok: true, action, projectHome: target, projects: registry.projects.length };
    outputSummary(io, flags, payload, `${action === 'register' ? 'Registered' : 'Unregistered'} on wall: ${target}\n`);
    return;
  }
  if (action === 'import') {
    const requested = positional.slice(1).map((value) => path.resolve(cwd, value));
    const homeDir = process.env.HOME ?? process.env.USERPROFILE ?? '';
    const roots = requested.length ? requested : [path.join(homeDir, 'Documents'), path.join(homeDir, 'Desktop')].filter((value) => fs.existsSync(value));
    const result = importWallProjects({ roots, root, now: now() });
    const payload = { ok: true, roots, projects: result.projects, registered: result.registered, visited: result.visited, truncated: result.truncated };
    outputSummary(io, flags, payload, `Imported ${result.projects.length} tracked projects into the wall (${result.registered} registered, ${result.visited} directories inspected).\n`);
    return;
  }
  const port = parseNumberFlag(flags, 'port', { min: 0, max: 65535, integer: true }) ?? DEFAULT_WALL_PORT;
  if (action === 'status') {
    const status = await wallServiceStatus({ root });
    const payload = { ok: true, ...status };
    outputSummary(io, flags, payload, status.running ? `Progress wall running: ${status.registry.url}\n` : 'Progress wall is not running.\n');
    return;
  }
  if (action === 'stop') {
    const result = await stopWallService({ root });
    const payload = { ok: true, ...result };
    outputSummary(io, flags, payload, result.stopped ? `Stopped progress wall: ${result.url}\n` : `Progress wall not stopped: ${result.reason}\n`);
    return;
  }
  if (action === 'ensure') {
    try {
      const target = findProjectHome(flags, cwd);
      if (readGoalRegistry(target)) registerWallProject(target, { root, now: now() });
    } catch {}
    const started = await ensureWallService({ root, port, open: !flags['no-open'] });
    const payload = { ok: true, url: started.url, port: started.port, pid: started.pid, root, reused: started.reused };
    outputSummary(io, flags, payload, `Progress wall: ${started.url}\n`);
    return;
  }
  const handle = await startWallServer({ root, port, open: !flags['no-open'], now });
  const payload = { ok: true, url: handle.url, port: handle.port, root };
  outputSummary(io, flags, payload, `Progress wall: ${handle.url}\n`);
}

async function runExport(flags, positional, cwd, io, now) {
  if (positional.length !== 1) {
    throw new ValidationError('Usage: gantt-dashboard export FORMAT --out PATH', 'format');
  }
  const format = String(positional[0]).toLowerCase();
  if (!['html', 'png', 'pdf', 'pptx'].includes(format)) {
    throw new ValidationError(`Unsupported export format: ${format}`, 'format');
  }
  if (!flags.out) throw new ValidationError('--out PATH is required for export.', 'out');
  const home = resolveBoardCommand(flags, cwd).storageHome;
  const lang = flags.lang === 'zh' ? 'zh' : 'en';
  const outPath = path.resolve(cwd, flags.out);
  const result = await exportCurrentSnapshot(home, format, outPath, { lang, now: now() });
  const payload = { ok: true, format, path: result.path, bytes: result.bytes, lang };
  outputSummary(io, flags, payload, `Exported ${format.toUpperCase()} to ${result.path}\n`);
  return result;
}

export async function runCli(argv, {
  cwd = process.cwd(),
  stdout = process.stdout,
  stderr = process.stderr,
  stdin = process.stdin,
  now = () => new Date(),
  fetchImpl = fetch,
  shareRoot = resolveShareOwnerRoot(),
} = {}) {
  const io = { stdout, stderr };
  let flags = {};
  let activeCommand = null;
  let exitCode = 0;
  try {
    if (argv[0] && !argv[0].startsWith('--')) activeCommand = argv[0];
    const parsed = parseArgv(argv);
    flags = parsed.flags;
    const { command, positional } = parsed;
    activeCommand = command;
    if (flags.version) {
      writeLine(stdout, packageVersion());
      return 0;
    }
    if (flags.help || !command || (command === 'help' && positional.length === 0)) {
      stdout.write(HELP_TEXT);
      return command ? 0 : 1;
    }
    if (command === 'export') {
      if (positional.length !== 1) {
        throw new ValidationError('Usage: gantt-dashboard export FORMAT --out PATH', 'format');
      }
    } else if (command === 'add') {
      if (positional.length !== 1) {
        throw new ValidationError('Usage: gantt-dashboard add stage|task|requirement|test|decision ...', 'kind');
      }
    } else if (command === 'set') {
      if (positional.length !== 2) {
        throw new ValidationError('Usage: gantt-dashboard set requirement|test|decision ID --status ...', 'id');
      }
    } else if (command === 'plan') {
      if (positional.length !== 1 || !['inspect', 'merge'].includes(positional[0])) {
        throw new ValidationError('Usage: gantt-dashboard plan inspect|merge --file FILE|-', 'plan');
      }
    } else if (command === 'remove') {
      if (positional.length !== 2 || positional[0] !== 'task') {
        throw new ValidationError('Usage: gantt-dashboard remove task ID --confirm [--force]', 'task');
      }
    } else if (command === 'doctor') {
      if (positional.length) {
        throw new ValidationError('Usage: gantt-dashboard doctor [--home DIR] [--json]', 'arguments');
      }
    } else if (command === 'install') {
      if (positional.length) {
        throw new ValidationError('Usage: gantt-dashboard install [--global|--project] [--with-adapters] [--rollback] [--json]', 'arguments');
      }
    } else if (command === 'uninstall') {
      if (positional.length) {
        throw new ValidationError('Usage: gantt-dashboard uninstall [--global|--project] [--with-adapters] [--json]', 'arguments');
      }
    } else if (command === 'version') {
      if (!positional.length) {
        throw new ValidationError(
          'Usage: gantt-dashboard version status|check|policy|prompt|decide|install ...',
          'kind',
        );
      }
    } else if (command === 'adapter') {
      if (positional.length !== 1 || positional[0] !== 'context') {
        throw new ValidationError('Usage: gantt-dashboard adapter context [--home DIR] [--json]', 'kind');
      }
    } else if (command === 'share') {
      const valid = (
        (positional.length === 1 && ['prepare', 'list', 'status', 'create', 'sync', 'renew', 'revoke'].includes(positional[0]))
        || (positional.length === 2 && positional[0] === 'password' && positional[1] === 'regenerate')
      );
      if (!valid) {
        throw new ValidationError(
          'Usage: gantt-dashboard share prepare|list|status|create|sync|renew|revoke|password regenerate ...',
          'kind',
        );
      }
    } else if (command === 'bridge') {
      const valid = (
        (positional.length === 1 && positional[0] === 'targets')
        || (positional.length === 2
          && positional[0] === 'project'
          && ['enable', 'disable'].includes(positional[1]))
      );
      if (!valid) {
        throw new ValidationError(
          'Usage: gantt-dashboard bridge project enable|disable | bridge targets',
          'kind',
        );
      }
    } else if (command === 'wall') {
      const valid = (
        positional.length === 0
        || (positional.length >= 1 && positional[0] === 'import')
        || (positional.length === 1 && ['ensure', 'serve', 'status', 'stop', 'list', 'register', 'unregister'].includes(positional[0]))
      );
      if (!valid) {
        throw new ValidationError('Usage: gantt-dashboard wall [ensure|serve|status|stop|list|register|unregister|import] ...', 'kind');
      }
    } else if (command === 'help') {
      if (positional.length !== 1 || positional[0] !== 'prompt') {
        throw new ValidationError('Usage: gantt-dashboard help prompt [--home DIR] [--json]', 'kind');
      }
    } else if (command === 'organize') {
      const valid = (
        (positional.length === 1 && positional[0] === 'status')
        || (positional.length === 1 && positional[0] === 'decide')
      );
      if (!valid) {
        throw new ValidationError('Usage: gantt-dashboard organize status|decide ...', 'kind');
      }
    } else if (command === 'goal') {
      const valid = (
        (positional.length === 1 && ['list', 'inspect', 'confirm', 'close'].includes(positional[0]))
        || (positional.length === 2 && positional[0] === 'use')
      );
      if (!valid) {
        throw new ValidationError('Usage: gantt-dashboard goal list|use|inspect|confirm|close ...', 'kind');
      }
    } else if (command === 'workflow') {
      const valid = (
        (positional.length === 1 && ['inspect', 'review', 'retro'].includes(positional[0]))
        || (positional.length === 2 && positional[0] === 'set'
          && ['profile', 'gates', 'track', 'waiver', 'writeback'].includes(positional[1]))
      );
      if (!valid) {
        throw new ValidationError(
          'Usage: gantt-dashboard workflow inspect|set|review|retro ...',
          'kind',
        );
      }
    } else if (positional.length) {
      throw new ValidationError(`Unexpected argument: ${positional[0]}`, 'arguments');
    }
    const autoOrganize = (
      ['status', 'sync', 'update', 'serve', 'ensure', 'stop', 'export', 'init', 'add', 'set', 'remove', 'event'].includes(command)
      || ['goal', 'workflow', 'plan'].includes(command)
      || (command === 'share' && !['list', 'status'].includes(positional[0]))
      || (command === 'help' && positional[0] === 'prompt' && flags.claim)
    );
    if (autoOrganize) {
      const projectHome = flags.home ? path.resolve(cwd, flags.home) : findProjectHome(flags, cwd);
      const hasCurrent = fs.existsSync(currentDashboardDir(projectHome));
      if (hasCurrent || fs.existsSync(legacyDashboardDir(projectHome))) {
        let manifest = null;
        if (hasCurrent) {
          try { manifest = readOwnershipManifest(projectHome); } catch { manifest = null; }
        }
        const version = packageVersion();
        if (!manifest || manifest.lastCheckedVersion !== version) {
          const { organizeProjectOnUse } = await import('./organization.mjs');
          const organization = await organizeProjectOnUse({
            projectHome,
            version,
            now: now(),
            stopServerImpl: stopServer,
          });
          if (organization?.restartServer?.port && !['stop', 'serve'].includes(command)) {
            try {
              await ensureServer({
                home: projectHome,
                port: organization.restartServer.port,
                open: 'none',
                now: now(),
              });
            } catch {
              // Store migration already succeeded; do not block the user's command.
            }
          }
        }
      }
    }
    const execute = async () => {
      if (command === 'init') await runInit(flags, cwd, io, now, stdin);
      else if (command === 'sync') await runSync(flags, cwd, io, now);
      else if (command === 'status') await runStatus(flags, cwd, io, now);
      else if (command === 'update') runUpdate(flags, cwd, io, now);
      else if (command === 'serve') await runServe(flags, cwd, io, now);
      else if (command === 'ensure') await runEnsure(flags, cwd, io);
      else if (command === 'stop') await runStop(flags, cwd, io);
      else if (command === 'doctor') exitCode = await runDoctor(flags, cwd, io, now);
      else if (command === 'install') await runInstall(flags, cwd, io, now, stdin);
      else if (command === 'uninstall') await runUninstall(flags, cwd, io, now);
      else if (command === 'version') await runVersion(flags, positional, cwd, io, now, fetchImpl);
      else if (command === 'goal') await runGoal(flags, positional, cwd, io, now);
      else if (command === 'workflow') runWorkflow(flags, positional, cwd, io, now);
      else if (command === 'adapter') runAdapter(flags, positional, cwd, io);
      else if (command === 'share') await runShare(flags, positional, cwd, io, now, {
        fetchImpl,
        shareRoot,
      });
      else if (command === 'bridge') runBridge(flags, positional, cwd, io, now);
      else if (command === 'wall') await runWall(flags, positional, cwd, io, now);
      else if (command === 'help') runHelpPrompt(flags, cwd, io, now);
      else if (command === 'organize') await runOrganize(flags, positional, cwd, io, now);
      else if (command === 'export') await runExport(flags, positional, cwd, io, now);
      else if (command === 'add') runAdd(flags, positional, cwd, io, now);
      else if (command === 'set') runSet(flags, positional, cwd, io, now);
      else if (command === 'plan') await runPlan(flags, positional, cwd, io, now, stdin);
      else if (command === 'remove') runRemove(flags, positional, cwd, io, now);
      else if (command === 'event') runEvent(flags, cwd, io, now);
      else throw new ValidationError(`Unknown command: ${command}`, 'command');
    };
    const shouldLock = (
      ['sync', 'update', 'add', 'set', 'remove', 'event'].includes(command)
      || (command === 'plan' && positional[0] === 'merge')
      || (command === 'workflow' && positional[0] !== 'inspect')
      || (command === 'goal' && ['confirm', 'close'].includes(positional[0]))
      || (command === 'help' && positional[0] === 'prompt' && flags.claim)
    );
    if (shouldLock) {
      const context = resolveBoardCommand(flags, cwd);
      await withWorkspaceLock(context.projectHome, `goal-${context.goalId}`, execute);
    } else {
      await execute();
    }
    return exitCode;
  } catch (error) {
    if (activeCommand === 'adapter' && flags?.['fail-open']) return 0;
    if (error instanceof ValidationError || error instanceof ProjectNotInitializedError || error instanceof CorruptStateError) {
      if (activeCommand === 'doctor') {
        const exit = doctorExitMeta(2);
        const wantsJson = Boolean(flags?.json) || argv.includes('--json');
        if (wantsJson) {
          stderr.write(`${JSON.stringify({
            ok: false,
            code: error.code ?? 'INVALID_INPUT',
            error: error.message,
            ...exit,
          })}\n`);
        } else {
          stderr.write(`Error: ${error.message}\nExit: ${exit.exitDisplay} — ${exit.exitMeaning} / ${exit.exitMeaningZh}\n`);
        }
        return 2;
      }
      if (flags?.json) {
        stderr.write(`${JSON.stringify({ ok: false, code: error.code ?? 'INVALID_INPUT', error: error.message })}\n`);
      } else {
        stderr.write(`Error: ${error.message}\n`);
      }
      return 2;
    }
    if (error instanceof UnsupportedEnvironmentError) {
      stderr.write(`Unsupported environment: ${error.message}\n`);
      return 3;
    }
    stderr.write(`Error: ${error?.message ?? String(error)}\n`);
    return 1;
  }
}

function shareConfirmationBaseUrl(home) {
  const registry = readServerRegistry(home);
  if (
    !registry
    || typeof registry.url !== 'string'
    || path.resolve(String(registry.home ?? '')) !== path.resolve(home)
  ) {
    return null;
  }
  try {
    const url = new URL(registry.url);
    if (url.hostname !== '127.0.0.1' && url.hostname !== 'localhost') return null;
    return `${url.origin}/`;
  } catch {
    return null;
  }
}

function formatPublicShare(share) {
  const lines = [
    `Share: ${share.shareId}`,
    `Status: ${share.status}`,
    `Goals: ${share.goalIds.join(', ')}`,
    `Preset: ${share.preset}`,
    `Expires: ${share.expiresAt}`,
    `Password protected: ${share.passwordProtected ? 'yes' : 'no'}`,
    `Last synced: ${share.lastSyncedAt ?? 'not yet'}`,
  ];
  if (share.pendingSync) {
    lines.push('Pending local changes: run share sync when ready.');
  }
  if (share.removedGoalIds?.length) {
    lines.push(`Removed goals: ${share.removedGoalIds.join(', ')}`);
  }
  if (share.revoked) {
    lines.push(`Revocation reason: ${share.reason ?? 'Sharer requested'}`);
  }
    lines.push('Secrets and the complete viewer link stay in the local sharer dashboard.');
  return `${lines.join('\n')}\n`;
}

function requireShareId(flags) {
  const shareId = String(flags['share-id'] ?? '').trim();
  if (!shareId) {
    throw new ValidationError('This share command requires --share-id ID.', 'share-id');
  }
  return shareId;
}

function requireOwnerConfirmation(flags, action) {
  if (!flags.confirm) {
    throw new ValidationError(
      `${action} requires explicit user confirmation (--confirm).`,
      'confirm',
    );
  }
}

function shareOutput(io, flags, payload, humanText) {
  if (flags.json) {
    writeLine(io.stdout, JSON.stringify({ ok: true, ...payload }, null, 2));
  } else {
    io.stdout.write(humanText);
  }
}

async function runShare(flags, positional, cwd, io, now, {
  fetchImpl,
  shareRoot,
}) {
  const home = path.resolve(flags.home ?? cwd);
  const subcommand = positional[0];
  if (subcommand === 'prepare') {
    const shareId = String(flags['share-id'] ?? '').trim();
    const hasCreateOptions = flags.goal || flags.goals || flags.preset
      || flags['expires-days'] || flags.password;
    let result;
    if (shareId) {
      if (hasCreateOptions) {
        throw new ValidationError(
          'share prepare --share-id reuses the existing share settings. Do not pass create-only options.',
          'share-id',
        );
      }
      result = await prepareLocalShareSync({
        shareId,
        root: shareRoot,
        now: now(),
        confirmationBaseUrl: shareConfirmationBaseUrl(home),
      });
    } else {
      if (flags.goal != null && flags.goals != null) {
        throw new ValidationError('Use either --goal ID or the legacy --goals ID alias.', 'goal');
      }
      const rawGoal = String(flags.goal ?? flags.goals ?? '').trim();
      let goalIds = rawGoal ? rawGoal.split(',').map((item) => item.trim()).filter(Boolean) : [];
      if (!goalIds.length) {
        throw new ValidationError('share prepare requires --goal ID or --share-id ID.', 'goal');
      }
      goalIds = validateShareGoalIds(goalIds);
      result = await prepareLocalShare({
        projectHome: home,
        root: shareRoot,
        goalIds,
        preset: flags.preset ?? 'standard',
        expiresDays: flags['expires-days'] ?? 14,
        passwordProtected: Boolean(flags.password),
        now: now(),
        confirmationBaseUrl: shareConfirmationBaseUrl(home),
      });
    }
    const previewHeading = result.preview.result === 'revoke'
      ? 'Share link revocation preview ready'
      : `Share preview ready: ${result.preview.goalTitles.map((goal) => goal.title).join(', ')}`;
    const text = [
      previewHeading,
      `Request: ${result.requestId}`,
      `Operation: ${result.preview.operation}`,
      `Destination: ${result.preview.relayOrigin}`,
      `Preset: ${result.preview.preset}`,
      `Expires: ${result.preview.expiresAt}`,
      `Password protected: ${result.preview.passwordProtected ? 'yes' : 'no'}`,
      ...(result.preview.result === 'revoke'
        ? ['Result: No shareable goals remain; confirming will revoke the share link.']
        : []),
      `Revocation: ${result.preview.revocation.revoke}`,
      `Expiry: ${result.preview.revocation.expiry}`,
      `Credits: ${result.preview.revocation.credits}`,
      'Included:',
      ...result.preview.includedFields.map((field) => `- ${field}`),
      'Excluded:',
      ...result.preview.excludedFields.map((field) => `- ${field}`),
      `Preview hash: ${result.previewHash}`,
      `Local confirmation: ${result.confirmationUrl ?? result.confirmationPath}`,
      result.confirmationUrl
        ? 'Open the local confirmation page and explicitly approve before creating the share link.'
        : 'Run "gantt-dashboard serve" for this project, then open the confirmation path in the local dashboard.',
      'No network request was made.',
      '',
    ].join('\n');
    shareOutput(io, flags, result, text);
    return;
  }
  if (subcommand === 'list') {
    const shares = listLocalShares({ root: shareRoot, now: now() });
    const text = shares.length
      ? `${shares.map(formatPublicShare).join('\n')}\n`
      : 'No share links are stored on this device.\n';
    shareOutput(io, flags, { shares }, text);
    return;
  }
  if (subcommand === 'status') {
    const share = getLocalShareStatus(requireShareId(flags), {
      root: shareRoot,
      now: now(),
    });
    shareOutput(io, flags, { share }, formatPublicShare(share));
    return;
  }
  if (subcommand === 'create') {
    requireOwnerConfirmation(flags, 'Creating a share link');
    const requestId = String(flags.request ?? '').trim();
    if (!requestId) {
      throw new ValidationError('share create requires --request ID from share prepare.', 'request');
    }
    const share = await createHostedShare({
      requestId,
      root: shareRoot,
      projectHome: home,
      confirm: true,
      now: now(),
      fetchImpl,
    });
    shareOutput(io, flags, { share }, formatPublicShare(share));
    return;
  }
  if (subcommand === 'sync') {
    requireOwnerConfirmation(flags, 'Syncing a share link');
    const requestId = String(flags.request ?? '').trim();
    if (!requestId) {
      throw new ValidationError(
        'share sync requires --request ID from share prepare --share-id.',
        'request',
      );
    }
    const share = await syncHostedShare({
      shareId: requireShareId(flags),
      requestId,
      root: shareRoot,
      confirm: true,
      now: now(),
      fetchImpl,
    });
    shareOutput(io, flags, { share }, formatPublicShare(share));
    return;
  }
  if (subcommand === 'renew') {
    requireOwnerConfirmation(flags, 'Renewing a share link');
    const expiresDays = normalizeShareExpiryDays(flags['expires-days'] ?? 14);
    const share = await renewHostedShare({
      shareId: requireShareId(flags),
      expiresDays,
      root: shareRoot,
      confirm: true,
      now: now(),
      fetchImpl,
    });
    shareOutput(io, flags, { share }, formatPublicShare(share));
    return;
  }
  if (subcommand === 'revoke') {
    requireOwnerConfirmation(flags, 'Revoking a share link');
    const share = await revokeHostedShare({
      shareId: requireShareId(flags),
      root: shareRoot,
      confirm: true,
      now: now(),
      fetchImpl,
    });
    shareOutput(io, flags, { share }, formatPublicShare(share));
    return;
  }
  if (subcommand === 'password' && positional[1] === 'regenerate') {
    requireOwnerConfirmation(flags, 'Regenerating a share passcode');
    const share = await rotateHostedSharePasscode({
      shareId: requireShareId(flags),
      root: shareRoot,
      confirm: true,
      now: now(),
      fetchImpl,
    });
    shareOutput(io, flags, { share }, formatPublicShare(share));
    return;
  }
  throw new ValidationError('Unsupported share command.', 'kind');
}

function runBridge(flags, positional, cwd, io, now) {
  if (positional.length === 1 && positional[0] === 'targets') {
    const targets = listLocalBridgeTargets({ now: now() });
    const text = targets.length
      ? [
        'Local quota targets (LRU):',
        ...targets.map((target, index) => `  ${index + 1}. ${target.name}`),
        '',
      ].join('\n')
      : 'No local quota targets.\n';
    outputSummary(io, flags, { targets }, text);
    return;
  }
  if (
    positional.length === 2
    && positional[0] === 'project'
    && ['enable', 'disable'].includes(positional[1])
  ) {
    const projectHome = findProjectHome(flags, cwd);
    requireProject(projectHome);
    const enabled = positional[1] === 'enable';
    setLocalBridgeProjectEnabled(projectHome, enabled, { now: now() });
    outputSummary(
      io,
      flags,
      { projectHome, enabled },
      `${enabled ? 'Enabled' : 'Disabled'} local quota targets for ${projectHome}.\n`,
    );
    return;
  }
  throw new ValidationError(
    'Usage: gantt-dashboard bridge project enable|disable | bridge targets',
    'kind',
  );
}
