import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  goalRegistryPath,
  listGoalSummaries,
  readGoalRegistry,
  resolveGoal,
} from './goal-registry.mjs';
import { MAX_ACTIVE_TASKS } from './planner.mjs';
import { dashboardPath } from './store.mjs';

const LIB_DIR = path.dirname(fileURLToPath(import.meta.url));
export const CLI_ENTRY = path.resolve(LIB_DIR, '..', 'gantt-dashboard.mjs');
export const MANAGED_HOOK_MARKER = '--managed-by gantt-dashboard';
export const INSTRUCTION_START = '<!-- gantt-dashboard-adapter:start -->';
export const INSTRUCTION_END = '<!-- gantt-dashboard-adapter:end -->';

function shellQuote(value) {
  return `"${String(value).replace(/(["\\$`])/g, '\\$1')}"`;
}

export function managedHookCommand({ nodePath = process.execPath, cliPath = CLI_ENTRY } = {}) {
  return `${shellQuote(nodePath)} ${shellQuote(cliPath)} adapter context --fail-open ${MANAGED_HOOK_MARKER}`;
}

export function genericHookCommand({ nodePath = 'node', cliPath = CLI_ENTRY } = {}) {
  return `${shellQuote(nodePath)} ${shellQuote(cliPath)} adapter context --fail-open`;
}

function findTrackedHome(cwd) {
  let current = path.resolve(cwd);
  while (true) {
    if (
      fs.existsSync(dashboardPath(current, 'project.json'))
      || fs.existsSync(goalRegistryPath(current))
    ) return current;
    const parent = path.dirname(current);
    if (parent === current) return null;
    current = parent;
  }
}

function projectNameFor(home) {
  try {
    const project = JSON.parse(fs.readFileSync(dashboardPath(home, 'project.json'), 'utf8'));
    return typeof project.name === 'string' && project.name.trim() ? project.name.trim() : null;
  } catch {
    return null;
  }
}

function goalRoutingFor(home) {
  const registry = readGoalRegistry(home);
  if (!registry) return null;
  const selected = resolveGoal(registry, null);
  const summaries = listGoalSummaries(home);
  return {
    selected,
    goals: summaries.map((goal) => ({
      id: goal.id,
      name: goal.name,
      goal: goal.goal,
      status: goal.status,
      isDefault: goal.isDefault,
    })),
  };
}

function trackedInstruction({ home, cliPath, projectName, routing }) {
  const label = projectName ? `${projectName} (${home})` : home;
  const currentGoal = routing?.selected?.id ?? 'main';
  const goalLabel = routing?.goals?.find((goal) => goal.id === currentGoal);
  const otherGoals = (routing?.goals ?? []).filter((goal) => goal.id !== currentGoal);
  return [
    'GANTT DASHBOARD — TRACKING ACTIVE',
    `Project: ${label}`,
    `Current goal: ${currentGoal}${goalLabel?.goal ? ` — ${goalLabel.goal}` : ''}`,
    otherGoals.length
      ? `Other tracked goals: ${otherGoals.map((goal) => `${goal.id} (${goal.status})`).join(', ')}`
      : 'Other tracked goals: none',
    `CLI: node ${shellQuote(cliPath)}`,
    'Do not ask again whether to track this project.',
    'Run goal list --home <project> --json when user wording suggests another goal, a new goal, a goal switch, or a scope change. Ask one confirmation question before acting; never switch silently. Use --goal-id only for that operation. Run goal use only when the user explicitly says to change the default goal.',
    'When the user continues this goal or asks to see progress, run:',
    `  node ${shellQuote(cliPath)} goal inspect --home ${shellQuote(home)} --json`,
    `  node ${shellQuote(cliPath)} wall --no-open --json`,
    'The progress wall is the default overview entry: it auto-registers the current tracked project. Open the returned wall URL in your built-in browser/in-app browser tool when available. If no browser tool exists, run wall without --no-open or show the URL.',
    `Run ensure --home ${shellQuote(home)} --goal-id ${shellQuote(currentGoal)} --json only when the user asks for the full single-project dashboard or its Gantt view; the wall opens that board on demand. Reuse the returned URL; updates refresh automatically. Keep at most ${MAX_ACTIVE_TASKS} tasks in_progress.`,
    'GOAL.md is the only authoritative goal. If goal inspect reports confirmationFlow.nextStep, start a short guided confirmation immediately instead of dumping progress metrics or the task plan. Ask only one stage per turn: goal first, then scope (including optional PRD coverage and exclusions), then acceptance criteria. If nextStep is review_manual_edit, show old-to-new differences and ask before goal confirm --from-file --confirm. Never write GOAL.md before confirmation; after all three goal stages are confirmed run goal confirm --confirm. Then present task-tree changes separately and ask before plan merge.',
    `Optional five-step workflow: run node ${shellQuote(cliPath)} workflow inspect --home ${shellQuote(home)} --json and explain its generic/coding suggestion. Never create WORKFLOW.md before user confirmation through workflow set profile --confirm. Five steps are evidence-derived; record structured workflow review, explicit test results, Retro writebacks, and one-way approvals with the CLI. Confirmations and hard gates apply identically in every shell-capable harness.`,
    `Before showing any task tree or merge preview, never present a bare tree. Run node ${shellQuote(cliPath)} plan inspect --home ${shellQuote(home)} --file plan.json --json for tracked projects, then explain in the user language: (1) why it appeared, naming the concrete gap between current tree and verified project evidence; (2) what confirmation will do, naming destination stage(s), preserved existing progress/evidence, and the boundary for continued tracking; (3) cancellation changes nothing; (4) ask explicitly whether to merge into those destination stage(s) and continue tracking. If summary.changed is false, show no task-tree prompt.`,
    'If goalState.readyToClose is true, ask whether to close tracking and delete GOAL.md. If the user deletes or archives the goal, ask for confirmation first. Only after confirmation run goal close with --reason completed|archived|deleted and --confirm.',
    'Encrypted read-only sharing: when the user says share, send to boss/client, create a link, external view, or equivalent Chinese wording, run share prepare first. It is local-only and makes zero network requests. One share link contains exactly one confirmed/completed goal; its task tree may contain many tasks. Show the destination, selected goal, exact included/excluded fields, preset, expiry, password choice, preview hash, and revoke behavior, then open the returned local confirmation path. Only the sharer clicking confirm on that local page creates consent. Run share create only after that confirmation and an explicit request to publish. For sync, run share prepare --share-id ID first, require local sharer confirmation of that refreshed preview, then run share sync with the new request id; never auto-sync. Never expose passcodes, encryption keys, management tokens, or complete #k viewer links in Agent output.',
    `After a normal tracking response that is not a goal/plan/workflow/gate/close/export confirmation, run node ${shellQuote(cliPath)} version prompt --home ${shellQuote(home)} --claim --json. Ask only when shouldAsk is true, using its localized question and options; never enable background updates without an explicit user answer, and restart the Agent session after a confirmed install. Only when no update prompt is due, run node ${shellQuote(cliPath)} help prompt --home ${shellQuote(home)} --goal-id ${shellQuote(currentGoal)} --claim --json; show its six-row table only when kind is "table". Use --trigger explicit when the user says "快捷", and --trigger unfamiliar for a new plan/goal workflow.`,
  ].join('\n');
}

function untrackedInstruction({ home, cliPath }) {
  return [
    'GANTT DASHBOARD — NOT TRACKED',
    `Project folder: ${home}`,
    `CLI: node ${shellQuote(cliPath)}`,
    `When the user states a multi-step or outcome-based goal, ask once in the user's language whether to track it, and state that at most ${MAX_ACTIVE_TASKS} tasks can run in parallel.`,
    `Example (zh): "要我用 Gantt Dashboard 追踪这个目标吗？最多可并行追踪 ${MAX_ACTIVE_TASKS} 个任务。"`,
    'Do not create Gantt Dashboard tracking files or start a server before the user confirms. If the user declines, do not ask again for the same goal in this session.',
    `If accepted, run node ${shellQuote(cliPath)} goal inspect --home ${shellQuote(home)} --json and inspect conversation/docs without writing. Immediately start a short guided confirmation, one stage per turn: goal first (candidate or open question), then scope (including whether all relevant PRD content is included and what is excluded), then acceptance criteria. Do not lead with progress metrics or a combined goal-and-plan checklist. Only after all three stages are confirmed, present the task plan separately. Before showing that initial task tree, explain why it appears (the goal is confirmed and no task tree exists yet), name the proposed destination stage(s) and continuation boundary, state what confirmation does (create the initial tree and continue tracking from that boundary), and state what cancellation preserves (no files or server); ask explicitly whether to merge into those destination stage(s) before init --plan. After tracking starts, run workflow inspect --json and ask before confirming a workflow profile or hard gates; five steps remain evidence-derived. After tracking starts, run node ${shellQuote(cliPath)} wall --no-open --json (the wall auto-registers the current tracked project) and open the returned localhost wall URL in the host's built-in browser when available; if no browser tool exists, run wall without --no-open or show the URL. Run ensure --json only when the user asks for the full single-project dashboard.`,
  ].join('\n');
}

export function buildAdapterContext({ home, cwd = process.cwd(), cliPath = CLI_ENTRY } = {}) {
  let targetHome;
  let tracked = false;
  if (home) {
    targetHome = path.resolve(cwd, home);
    tracked = fs.existsSync(dashboardPath(targetHome, 'project.json'))
      || fs.existsSync(goalRegistryPath(targetHome));
  } else {
    const trackedHome = findTrackedHome(cwd);
    if (trackedHome) {
      targetHome = trackedHome;
      tracked = true;
    } else {
      targetHome = path.resolve(cwd);
    }
  }
  const routing = tracked ? goalRoutingFor(targetHome) : null;
  const projectName = tracked
    ? (projectNameFor(targetHome) ?? routing?.goals?.find((goal) => goal.isDefault)?.name ?? null)
    : null;
  const instruction = tracked
    ? trackedInstruction({ home: targetHome, cliPath, projectName, routing })
    : untrackedInstruction({ home: targetHome, cliPath });
  return {
    ok: true,
    tracked,
    home: targetHome,
    projectName,
    goalId: routing?.selected?.id ?? null,
    goals: routing?.goals ?? [],
    cliPath,
    instruction,
  };
}

export function buildInstructionBlock({ cliPath = CLI_ENTRY } = {}) {
  const cli = `node ${shellQuote(cliPath)}`;
  return [
    INSTRUCTION_START,
    '## Gantt Dashboard proactive tracking',
    '',
    `CLI: \`${cli}\``,
    '',
    `When the user starts a multi-step or outcome-based goal and this project has no Gantt Dashboard tracking, ask once in the user's language whether to track it and state that at most ${MAX_ACTIVE_TASKS} tasks can run in parallel. Do not create Gantt Dashboard tracking files or start a server before confirmation. If the user declines, do not ask again for the same goal in this session.`,
    '',
    `If tracking is active, do not ask again whether to track. Run \`${cli} goal list --home "$PWD" --json\` when wording suggests another goal, a new goal, a goal switch, or a scope change; ask one confirmation before acting, use --goal-id for a one-off operation, and run goal use only when the user explicitly changes the default. Run \`${cli} goal inspect --home "$PWD" --json\` first. If confirmationFlow.nextStep exists, do not begin with progress or the task plan; start a short guided confirmation immediately. Ask one stage per turn in the user's language: goal, then scope (including optional PRD coverage and exclusions), then acceptance criteria. Only after all are confirmed run \`${cli} goal confirm --confirm\`. Present task-tree changes separately. Before showing a task tree, run \`${cli} plan inspect --home "$PWD" --file plan.json --json\`, explain why it appeared with concrete project evidence, explain what confirming merges into which destination stage(s) and how tracking continues, state that cancellation changes nothing, and ask explicitly before \`plan merge\`. Skip the prompt when \`summary.changed\` is false. Use plan rebase to rename stages/groups, move tasks, or move obsolete tasks/stages out of active scope while preserving them in the collapsed archive. Run \`${cli} workflow inspect --home "$PWD" --json\` and ask before creating \`WORKFLOW.md\` or enabling hard gates; never mark derived steps complete manually. When all tasks are complete, ask before \`goal close --reason completed --confirm\`. Run \`${cli} wall --no-open --json\` (the wall auto-registers the current tracked project), open the returned localhost wall URL in the host's built-in browser when available (fallback: run \`${cli} wall --json\` or show the URL), and reuse the same wall URL. Open the single-project dashboard with \`${cli} ensure --json\` only when the user explicitly asks for that board or its Gantt view. Updates refresh automatically. For share, send, external-view, or Chinese equivalent requests, run \`${cli} share prepare --home "$PWD" --goal ID --json\`, show exact included/excluded fields and destination, and open the returned local confirmation page. Do not run \`share create\` before the sharer explicitly confirms locally. For sync, first run \`share prepare --share-id ID\`, require local confirmation, then run \`share sync --request ID --confirm\`. Never expose passcodes, encryption keys, management tokens, or complete #k viewer links. After a non-confirmation tracking response, run \`${cli} version prompt --home "$PWD" --claim --json\`; ask only when \`shouldAsk\` is true, and never enable background updates without explicit user consent. When no update prompt is due, run \`${cli} help prompt --home "$PWD" --claim --json\` and show the six-row table only when kind is "table"; use --trigger explicit for "快捷" and --trigger unfamiliar for new plan/goal flows.`,
    INSTRUCTION_END,
  ].join('\n');
}

function removeManagedBlock(text) {
  const original = String(text ?? '');
  let source = original;
  let removed = false;
  if (source.includes(INSTRUCTION_START) || source.includes(INSTRUCTION_END)) {
    const startIndex = source.indexOf(INSTRUCTION_START);
    const endIndex = source.indexOf(INSTRUCTION_END, startIndex + INSTRUCTION_START.length);
    if (startIndex < 0 || endIndex < 0) {
      throw new Error('Unmatched Gantt Dashboard instruction markers.');
    }
    const before = source.slice(0, startIndex).replace(/\s+$/, '');
    const after = source.slice(endIndex + INSTRUCTION_END.length).replace(/^\s+/, '');
    source = `${before}${before && after ? '\n\n' : ''}${after}`;
    removed = true;
  }
  const managedBlockPattern = /<!--\s*[a-z0-9-]+-adapter:start\s*-->[\s\S]*?<!--\s*[a-z0-9-]+-adapter:end\s*-->/g;
  source = source.replace(managedBlockPattern, (block) => {
    if (!block.includes('## Gantt Dashboard proactive tracking')) return block;
    removed = true;
    return '';
  });
  if (!removed) return original;
  const trimmed = source.replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').replace(/\s+$/, '');
  return trimmed ? `${trimmed}\n` : '';
}

export function removeInstructionBlock(text) {
  return removeManagedBlock(String(text ?? ''));
}

export function mergeInstructionBlock(text, block = buildInstructionBlock()) {
  const base = removeManagedBlock(String(text ?? '')).replace(/\s+$/, '');
  const next = block.trim();
  return `${base ? `${base}\n\n` : ''}${next}\n`;
}

function checkoutRootFor(cliPath) {
  return path.resolve(path.dirname(cliPath), '..', '..', '..');
}

function isManagedHook(hook, { cliPath = CLI_ENTRY } = {}) {
  if (hook?.type !== 'command' || typeof hook.command !== 'string') return false;
  if (hook.command.includes(MANAGED_HOOK_MARKER)) return true;
  return hook.command.includes('gantt-dashboard.mjs')
    && hook.command.includes('adapter context')
    && hook.command.includes('--managed-by ')
    && hook.command.includes(checkoutRootFor(cliPath));
}

function pruneManagedHooks(config, { cliPath = CLI_ENTRY } = {}) {
  if (!config || typeof config !== 'object' || Array.isArray(config)) {
    throw new Error('Hook configuration must be a JSON object.');
  }
  const next = structuredClone(config);
  if (next.hooks == null) return next;
  if (typeof next.hooks !== 'object' || Array.isArray(next.hooks)) {
    throw new Error('Hook configuration "hooks" must be an object.');
  }
  if (next.hooks.SessionStart == null) return next;
  if (!Array.isArray(next.hooks.SessionStart)) {
    throw new Error('Hook configuration "hooks.SessionStart" must be an array.');
  }
  const keptEntries = [];
  for (const entry of next.hooks.SessionStart) {
    if (!entry || typeof entry !== 'object' || !Array.isArray(entry.hooks)) {
      keptEntries.push(entry);
      continue;
    }
    const keptHooks = entry.hooks.filter((hook) => !isManagedHook(hook, { cliPath }));
    if (keptHooks.length) {
      keptEntries.push({ ...entry, hooks: keptHooks });
    } else if (entry.hooks.length === 0) {
      keptEntries.push(entry);
    }
  }
  if (keptEntries.length) next.hooks.SessionStart = keptEntries;
  else delete next.hooks.SessionStart;
  if (!Object.keys(next.hooks).length) delete next.hooks;
  return next;
}

export function managedHookEntry({ nodePath = process.execPath, cliPath = CLI_ENTRY } = {}) {
  return {
    matcher: 'startup|resume|clear|compact',
    hooks: [{
      type: 'command',
      command: managedHookCommand({ nodePath, cliPath }),
    }],
  };
}

export function installManagedHook(config = {}, { nodePath = process.execPath, cliPath = CLI_ENTRY } = {}) {
  const next = pruneManagedHooks(config, { cliPath });
  if (next.hooks == null) next.hooks = {};
  if (next.hooks.SessionStart == null) next.hooks.SessionStart = [];
  if (!Array.isArray(next.hooks.SessionStart)) {
    throw new Error('Hook configuration "hooks.SessionStart" must be an array.');
  }
  next.hooks.SessionStart.push(managedHookEntry({ nodePath, cliPath }));
  return next;
}

export function removeManagedHook(config = {}, { cliPath = CLI_ENTRY } = {}) {
  return pruneManagedHooks(config, { cliPath });
}

function resolveWriteTarget(file) {
  try {
    if (fs.lstatSync(file).isSymbolicLink()) return fs.realpathSync(file);
  } catch {
    // Non-existent or unreadable paths are handled by the caller.
  }
  return file;
}

export function adapterTargets({ mode = 'global', home = '', cwd = process.cwd() } = {}) {
  const targets = [];
  if (mode === 'global') {
    const resolvedHome = path.resolve(home);
    for (const [host, dirname, filename] of [
      ['codex', '.codex', 'hooks.json'],
      ['claude', '.claude', 'settings.json'],
    ]) {
      const dir = path.join(resolvedHome, dirname);
      if (fs.existsSync(dir) && fs.statSync(dir).isDirectory()) {
        const file = path.join(dir, filename);
        targets.push({ host, kind: 'hook', path: file, writePath: resolveWriteTarget(file) });
      }
    }
    return targets;
  }
  for (const [host, filename] of [['agents', 'AGENTS.md'], ['claude', 'CLAUDE.md']]) {
    const file = path.join(path.resolve(cwd), filename);
    try {
      const stat = fs.statSync(file);
      if (stat.isFile()) {
        targets.push({ host, kind: 'instructions', path: file, writePath: resolveWriteTarget(file) });
      }
    } catch {
      // Project instruction files are optional.
    }
  }
  return targets;
}

export function writeTextAtomic(file, text) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tempPath = path.join(
    path.dirname(file),
    `.${path.basename(file)}.tmp-${process.pid}-${crypto.randomBytes(4).toString('hex')}`,
  );
  try {
    fs.writeFileSync(tempPath, text, 'utf8');
    fs.renameSync(tempPath, file);
  } finally {
    if (fs.existsSync(tempPath)) fs.rmSync(tempPath, { force: true });
  }
}

export function runAdapterInstall({
  mode = 'global',
  action = 'install',
  home = '',
  cwd = process.cwd(),
  nodePath = process.execPath,
  cliPath = CLI_ENTRY,
  dryRun = false,
} = {}) {
  if (!['global', 'project'].includes(mode)) throw new Error(`Unsupported adapter mode: ${mode}`);
  if (!['preflight', 'install', 'uninstall'].includes(action)) throw new Error(`Unsupported adapter action: ${action}`);
  const targets = adapterTargets({ mode, home, cwd });
  const instructionBlock = buildInstructionBlock({ cliPath });
  const plan = [];

  for (const target of targets) {
    let before = null;
    try {
      before = fs.readFileSync(target.writePath, 'utf8');
    } catch (error) {
      if (error?.code !== 'ENOENT') throw error;
    }
    if (action === 'uninstall' && before == null) continue;
    let nextText;
    if (target.kind === 'hook') {
      let config = {};
      if (before != null) {
        try {
          config = JSON.parse(before);
        } catch (error) {
          throw new Error(`Invalid JSON in ${target.path}: ${error.message}`);
        }
      }
      const nextConfig = action === 'uninstall'
        ? removeManagedHook(config, { cliPath })
        : installManagedHook(config, { nodePath, cliPath });
      nextText = `${JSON.stringify(nextConfig, null, 2)}\n`;
    } else {
      if (before == null) continue;
      nextText = action === 'uninstall'
        ? removeInstructionBlock(before)
        : mergeInstructionBlock(before, instructionBlock);
    }
    plan.push({
      ...target,
      before,
      nextText,
      changed: before !== nextText,
    });
  }

  if (!dryRun && action !== 'preflight') {
    const applied = [];
    try {
      for (const item of plan) {
        if (!item.changed) continue;
        writeTextAtomic(item.writePath, item.nextText);
        applied.push(item);
      }
    } catch (error) {
      for (const item of applied.reverse()) {
        if (item.before == null) fs.rmSync(item.writePath, { force: true });
        else writeTextAtomic(item.writePath, item.before);
      }
      throw error;
    }
  }

  return {
    ok: true,
    mode,
    action,
    targets: plan.map(({ host, kind, path: targetPath, changed }) => ({
      host,
      kind,
      path: targetPath,
      changed,
    })),
    genericCommand: genericHookCommand({ nodePath: 'node', cliPath }),
  };
}
