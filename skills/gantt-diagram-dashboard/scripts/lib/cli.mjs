import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ValidationError } from './manifest.mjs';
import { CorruptStateError } from './store.mjs';
import {
  exportCurrentSnapshot,
  UnsupportedEnvironmentError,
} from './export.mjs';
import { startServer } from './server.mjs';
import {
  addWorkspaceItem,
  initWorkspace,
  ProjectNotInitializedError,
  readSnapshot,
  requireProject,
  setWorkspaceItem,
  syncWorkspace,
  updateWorkspace,
} from './workspace.mjs';

const LIB_DIR = path.dirname(fileURLToPath(import.meta.url));
const BOOLEAN_FLAGS = new Set(['json', 'no-logs', 'no-open', 'help', 'version', 'docs']);
const REPEATABLE_FLAGS = new Set(['source', 'log', 'session', 'codex-root', 'claude-root']);

const HELP_TEXT = `Gantt Diagram Dashboard

Usage:
  gantt-dashboard init [--home DIR] [--name NAME] [--goal TEXT]
                       [--source PATH ...] [--effort-unit hours|points]
                       [--no-logs] [--log FILE ...] [--session FILE ...]
                       [--codex-root DIR ...] [--claude-root DIR ...] [--json]
  gantt-dashboard sync [--home DIR] [--log FILE ...] [--session FILE ...]
                       [--codex-root DIR ...] [--claude-root DIR ...] [--docs] [--json]
  gantt-dashboard status [--home DIR] [--json]
  gantt-dashboard update --task ID --status STATUS [--progress N]
                         [--effort N] [--note TEXT] [--home DIR] [--json]
  gantt-dashboard add requirement --text TEXT [--status STATUS] [--source PATH] [--task ID]
  gantt-dashboard add test --name NAME [--command CMD] [--status STATUS] [--task ID]
  gantt-dashboard add decision --text TEXT [--status open|made] [--task ID]
  gantt-dashboard set requirement|test|decision ID [--status STATUS] [--text TEXT] [--task ID]
  gantt-dashboard serve [--home DIR] [--port N] [--no-open]
                        [--idle-minutes N] [--sync-seconds N] [--json]
  gantt-dashboard export FORMAT --out PATH [--home DIR] [--lang zh|en] [--json]

Commands:
  init    Bootstrap a project from docs, Git history, and local agent logs.
  sync    Rescan Git/logs and apply explicit evidence-gated updates.
  status  Print the current snapshot or emit JSON.
  update  Update a task status, progress, effort, or note.
  add     Add a requirement, test, or decision.
  set     Update a requirement, test, or decision.
  serve   Start the localhost live dashboard server.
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

function packageVersion() {
  try {
    const file = path.resolve(LIB_DIR, '..', '..', '..', '..', 'package.json');
    return JSON.parse(fs.readFileSync(file, 'utf8')).version ?? '0.0.0';
  } catch {
    return '0.0.0';
  }
}

function findProjectHome(flags, cwd) {
  if (flags.home) return path.resolve(cwd, flags.home);
  let current = path.resolve(cwd);
  while (true) {
    if (fs.existsSync(path.join(current, '.gantt-dashboard', 'project.json'))) return current;
    const parent = path.dirname(current);
    if (parent === current) break;
    current = parent;
  }
  return path.resolve(cwd);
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
    `Goal: ${state.goal ?? project.goal}`,
    `Progress: ${state.summary.percent}% (${state.summary.completedTasks}/${state.summary.totalTasks} tasks, remaining weight ${state.summary.remainingWeight})`,
    `Current stage: ${stage ? stage.title : '—'}`,
    `Project timer: ${formatSeconds(timers.project.elapsedSeconds)}`,
    `ETA: ${formatForecast(forecast)}`,
  ];
  if (state.summary.blockedTasks) lines.push(`Blocked: ${state.summary.blockedTasks}`);
  if (snapshot.suggestions?.length) lines.push(`Suggestions: ${snapshot.suggestions.length}`);
  return `${lines.join('\n')}\n`;
}

function writeLine(stream, line) {
  stream.write(`${line}\n`);
}

function outputSummary(io, flags, payload, humanText) {
  if (flags.json) {
    io.stdout.write(`${JSON.stringify(payload, null, 2)}\n`);
  } else {
    io.stdout.write(humanText);
  }
}

async function runInit(flags, cwd, io, now) {
  const home = flags.home ? path.resolve(cwd, flags.home) : path.resolve(cwd);
  const name = flags.name ?? path.basename(home);
  const goal = flags.goal ?? null;
  const effortUnit = flags['effort-unit'] ?? 'hours';
  const sources = flags.source?.length ? flags.source.map((raw) => sourceDescriptor(raw, home)) : undefined;
  const result = await initWorkspace(home, {
    name,
    goal: goal ?? name,
    sources,
    effortUnit,
    collectEvidence: !flags['no-logs'],
    adoptDiscoveredGoal: goal == null,
    logOptions: logOptionsFromFlags(flags),
    now: now(),
  });
  const sessionsAccepted = result.evidence.sessions.filter((session) => session.accepted).length;
  const sessionsScanned = result.evidence.sessions.length;
  const payload = {
    ok: true,
    home,
    project: result.manifest,
    snapshot: result.snapshot,
    diagnostics: result.diagnostics,
    suggestions: result.suggestions,
    sessions: { scanned: sessionsScanned, accepted: sessionsAccepted },
  };
  const text = [
    `Initialized ${result.manifest.name} at ${home}`,
    `Scanned ${result.scan.documents.count} documents, ${result.scan.documents.ticketsCount} tickets, ${result.scan.git.repositories.length} Git repositories.`,
    `Agent sessions: ${sessionsAccepted} accepted / ${sessionsScanned} scanned.`,
    formatSnapshot(result.snapshot),
    `Run "gantt-dashboard serve --home ${JSON.stringify(home)}" to open the live dashboard.`,
    '',
  ].join('\n');
  outputSummary(io, flags, payload, text);
}

async function runSync(flags, cwd, io, now) {
  const home = findProjectHome(flags, cwd);
  requireProject(home);
  const result = await syncWorkspace(home, {
    now: now(),
    logOptions: logOptionsFromFlags(flags),
    rescanDocs: Boolean(flags.docs),
  });
  const payload = {
    ok: true,
    home,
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
    throw new ValidationError('Usage: gantt-dashboard add requirement|test|decision ...', 'kind');
  }
  const kind = positional[0];
  if (!['requirement', 'test', 'decision'].includes(kind)) {
    throw new ValidationError(`Unsupported item kind: ${kind}`, 'kind');
  }
  const home = findProjectHome(flags, cwd);
  requireProject(home);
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
  const home = findProjectHome(flags, cwd);
  requireProject(home);
  const result = setWorkspaceItem(home, kind, id, patch, { now: now() });
  const payload = { ok: true, kind, item: result.item, snapshot: result.snapshot };
  outputSummary(io, flags, payload, `Updated ${kind} ${result.item.id}\n`);
}

function runStatus(flags, cwd, io, now) {
  const home = findProjectHome(flags, cwd);
  const snapshot = readSnapshot(home, { now: now() });
  if (flags.json) {
    io.stdout.write(`${JSON.stringify(snapshot, null, 2)}\n`);
    return;
  }
  io.stdout.write(formatSnapshot(snapshot));
  io.stdout.write(`Stages:\n${snapshot.state.stages.map((stage) => `  - ${stage.title}: ${stage.progress}%`).join('\n')}\n`);
  if (snapshot.suggestions.length) {
    io.stdout.write(`Open suggestions: ${snapshot.suggestions.length}\n`);
  }
}

function runUpdate(flags, cwd, io, now) {
  const home = findProjectHome(flags, cwd);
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
    home,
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
  const home = findProjectHome(flags, cwd);
  requireProject(home);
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
  const payload = { ok: true, home, url: handle.url, port: handle.port };
  if (flags.json) {
    io.stdout.write(`${JSON.stringify(payload)}\n`);
  } else {
    writeLine(io.stdout, `Gantt Dashboard: ${handle.url}`);
    writeLine(io.stdout, `Project: ${home}`);
    writeLine(io.stdout, 'Press Ctrl+C to stop.');
  }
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
  const home = findProjectHome(flags, cwd);
  requireProject(home);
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
  now = () => new Date(),
} = {}) {
  const io = { stdout, stderr };
  let flags = {};
  try {
    const parsed = parseArgv(argv);
    flags = parsed.flags;
    const { command, positional } = parsed;
    if (flags.version) {
      writeLine(stdout, packageVersion());
      return 0;
    }
    if (flags.help || !command || command === 'help') {
      stdout.write(HELP_TEXT);
      return command ? 0 : 1;
    }
    if (command === 'export' || command === 'add') {
      if (positional.length !== 1) {
        throw new ValidationError(
          command === 'export'
            ? 'Usage: gantt-dashboard export FORMAT --out PATH'
            : 'Usage: gantt-dashboard add requirement|test|decision ...',
          command === 'export' ? 'format' : 'kind',
        );
      }
    } else if (command === 'set') {
      if (positional.length !== 2) {
        throw new ValidationError('Usage: gantt-dashboard set requirement|test|decision ID --status ...', 'id');
      }
    } else if (positional.length) {
      throw new ValidationError(`Unexpected argument: ${positional[0]}`, 'arguments');
    }
    if (command === 'init') await runInit(flags, cwd, io, now);
    else if (command === 'sync') await runSync(flags, cwd, io, now);
    else if (command === 'status') runStatus(flags, cwd, io, now);
    else if (command === 'update') runUpdate(flags, cwd, io, now);
    else if (command === 'serve') await runServe(flags, cwd, io, now);
    else if (command === 'export') await runExport(flags, positional, cwd, io, now);
    else if (command === 'add') runAdd(flags, positional, cwd, io, now);
    else if (command === 'set') runSet(flags, positional, cwd, io, now);
    else throw new ValidationError(`Unknown command: ${command}`, 'command');
    return 0;
  } catch (error) {
    if (error instanceof ValidationError || error instanceof ProjectNotInitializedError || error instanceof CorruptStateError) {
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
