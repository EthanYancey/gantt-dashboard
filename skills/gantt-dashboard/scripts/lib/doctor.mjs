import { ValidationError } from './manifest.mjs';

export const DOCTOR_GROUPS = ['runtime', 'install', 'adapters', 'project', 'server', 'exports'];
export const DOCTOR_STATUSES = ['pass', 'warn', 'fail', 'info'];

export const DOCTOR_STATUS_META = {
  pass: { label: 'pass', labelZh: '通过', display: 'pass (通过)' },
  warn: { label: 'warn', labelZh: '警告', display: 'warn (警告)' },
  fail: { label: 'fail', labelZh: '失败', display: 'fail (失败)' },
  info: { label: 'info', labelZh: '提示', display: 'info (提示)' },
};

export const DOCTOR_EXIT_META = {
  0: {
    code: 0,
    label: 'success',
    labelZh: '成功',
    display: '0 (success / 成功)',
    meaning: 'no fail checks',
    meaningZh: '无失败检查',
  },
  1: {
    code: 1,
    label: 'fail',
    labelZh: '失败',
    display: '1 (fail / 失败)',
    meaning: 'one or more checks failed',
    meaningZh: '至少一项检查失败',
  },
  2: {
    code: 2,
    label: 'invalid usage',
    labelZh: '参数错误',
    display: '2 (invalid usage / 参数错误)',
    meaning: 'invalid CLI arguments',
    meaningZh: 'CLI 参数错误',
  },
};

function statusMeta(status) {
  const normalized = String(status ?? '').toLowerCase();
  if (!DOCTOR_STATUSES.includes(normalized)) {
    throw new ValidationError(
      `Unsupported doctor status: ${status}. Use pass, warn, fail, or info.`,
      'status',
    );
  }
  return { status: normalized, ...DOCTOR_STATUS_META[normalized] };
}

export function doctorExitMeta(code) {
  const meta = DOCTOR_EXIT_META[Number(code)];
  if (!meta) {
    throw new ValidationError(`Unsupported doctor exit code: ${code}`, 'exitCode');
  }
  return {
    exitCode: meta.code,
    exitLabel: meta.label,
    exitLabelZh: meta.labelZh,
    exitDisplay: meta.display,
    exitMeaning: meta.meaning,
    exitMeaningZh: meta.meaningZh,
  };
}

function compactList(items = []) {
  return items.filter(Boolean).join(', ');
}

function doctorCheck(input) {
  const meta = statusMeta(input.status);
  return {
    id: input.id,
    group: input.group,
    status: meta.status,
    label: meta.label,
    labelZh: meta.labelZh,
    statusDisplay: meta.display,
    title: input.title,
    detail: input.detail,
    next: input.next ?? null,
  };
}

function runtimeChecks(facts = {}, version = '') {
  const rawVersion = String(facts.nodeVersion ?? 'v0.0.0');
  const major = Number(rawVersion.match(/^v?(\d+)/)?.[1]);
  const required = facts.requiredFiles ?? [];
  const missing = required.filter((file) => !file.exists).map((file) => file.path);
  const cliVersion = String(version ?? '').trim();
  const validCliVersion = /^\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?$/.test(cliVersion);
  return [
    doctorCheck({
      id: 'runtime.node',
      group: 'runtime',
      status: Number.isFinite(major) && major >= 20 ? 'pass' : 'fail',
      title: 'Node.js 20+',
      detail: `Detected Node ${rawVersion}; minimum supported version is Node 20.`,
      next: Number.isFinite(major) && major >= 20 ? null : 'Install Node.js 20 or newer.',
    }),
    doctorCheck({
      id: 'runtime.version',
      group: 'runtime',
      status: validCliVersion ? 'pass' : 'fail',
      title: 'CLI version',
      detail: validCliVersion
        ? `Gantt Dashboard CLI version ${cliVersion}.`
        : 'The package version is missing or invalid.',
      next: validCliVersion
        ? null
        : 'Reinstall Gantt Dashboard from a complete checkout or npm package.',
    }),
    doctorCheck({
      id: 'runtime.package',
      group: 'runtime',
      status: missing.length ? 'fail' : 'pass',
      title: 'Gantt Dashboard runtime files',
      detail: missing.length
        ? `Missing required files: ${compactList(missing)}.`
        : `${required.length} required Skill, CLI, dashboard, and PPTX files found.`,
      next: missing.length
        ? 'Reinstall Gantt Dashboard from a complete checkout or npm package.'
        : null,
    }),
  ];
}

function installChecks(facts = {}) {
  return (facts.skillLinks ?? []).map((link) => {
    const id = link.id ?? `install.${link.host}`;
    const label = link.scope === 'project'
      ? `project ${link.host} Skill link`
      : `${link.host} Skill link`;
    const modeFlag = link.scope === 'project' ? '--project' : '--global';
    const installCommand = `npx gantt-dashboard@latest install ${modeFlag}`;
    if (!link.exists) {
      return doctorCheck({
        id,
        group: 'install',
        status: 'warn',
        title: label,
        detail: `No Skill link found at ${link.path}.`,
        next: `Run ${installCommand}, or ./install.sh from a Git checkout.`,
      });
    }
    if (link.isSymlink && !link.targetExists) {
      return doctorCheck({
        id,
        group: 'install',
        status: 'fail',
        title: label,
        detail: `Broken symlink at ${link.path}.`,
        next: `Remove the broken link, then run ${installCommand}.`,
      });
    }
    if (!link.targetHasSkill) {
      return doctorCheck({
        id,
        group: 'install',
        status: 'fail',
        title: label,
        detail: `${link.path} does not point to a complete Gantt Dashboard Skill.`,
        next: `Reinstall with ${installCommand}.`,
      });
    }
    if (link.managedInstall?.invalid) {
      return doctorCheck({
        id,
        group: 'install',
        status: 'fail',
        title: label,
        detail: `Managed install manifest is invalid: ${link.managedInstall.error}.`,
        next: `Repair or remove the managed install, then run ${installCommand}.`,
      });
    }
    if (link.managedInstall) {
      return doctorCheck({
        id,
        group: 'install',
        status: 'pass',
        title: label,
        detail: `${link.path} points to managed Gantt Dashboard v${link.managedInstall.version}.`,
      });
    }
    if (!link.sameSkill) {
      return doctorCheck({
        id,
        group: 'install',
        status: 'warn',
        title: label,
        detail: `${link.path} points to a different valid checkout at ${link.target}.`,
        next: `Remove or replace the different checkout link, then run ${installCommand}.`,
      });
    }
    return doctorCheck({
      id,
      group: 'install',
      status: 'pass',
      title: label,
      detail: `${link.path} points to the active Skill checkout.`,
    });
  });
}

function hookCheck(id, title, hook, next) {
  if (!hook?.exists) {
    return doctorCheck({
      id,
      group: 'adapters',
      status: 'info',
      title,
      detail: `${hook?.path ?? 'Host config'} does not exist; the host adapter is optional.`,
      next,
    });
  }
  if (!hook.validJson) {
    return doctorCheck({
      id,
      group: 'adapters',
      status: 'warn',
      title,
      detail: `${hook.path} is not valid JSON; the host may ignore the managed hook.`,
      next: 'Repair the host config manually, then run npx gantt-dashboard@latest install --global --with-adapters.',
    });
  }
  if (!hook.installed) {
    return doctorCheck({
      id,
      group: 'adapters',
      status: 'info',
      title,
      detail: `${hook.path} is valid JSON but has no managed Gantt Dashboard hook.`,
      next,
    });
  }
  return doctorCheck({
    id,
    group: 'adapters',
    status: 'pass',
    title,
    detail: `${hook.path} contains the managed SessionStart hook.`,
  });
}

function adapterChecks(facts = {}) {
  const adapters = facts.adapters ?? {};
  const instructions = adapters.projectInstructions ?? [];
  const withBlock = instructions.filter((item) => item.installed).map((item) => item.file);
  const existing = instructions.filter((item) => item.exists).map((item) => item.file);
  let projectInstructionStatus = 'info';
  let projectInstructionDetail = 'No AGENTS.md or CLAUDE.md exists in this project; project instructions are optional.';
  if (withBlock.length) {
    projectInstructionStatus = 'pass';
    projectInstructionDetail = `Managed tracking reminder found in ${compactList(withBlock)}.`;
  } else if (existing.length) {
    projectInstructionDetail = `${compactList(existing)} exists without the optional managed tracking reminder.`;
  }
  return [
    hookCheck(
      'adapters.codex_hook',
      'Codex SessionStart hook',
      adapters.codexHook,
      'Optional: run npx gantt-dashboard@latest install --global --with-adapters.',
    ),
    hookCheck(
      'adapters.claude_hook',
      'Claude Code SessionStart hook',
      adapters.claudeHook,
      'Optional: run npx gantt-dashboard@latest install --global --with-adapters.',
    ),
    doctorCheck({
      id: 'adapters.project_instructions',
      group: 'adapters',
      status: projectInstructionStatus,
      title: 'Project instruction block',
      detail: projectInstructionDetail,
      next: projectInstructionStatus === 'pass'
        ? null
        : 'Optional: run npx gantt-dashboard@latest install --project --with-adapters.',
    }),
  ];
}

function projectChecks(facts = {}) {
  const project = facts.project ?? {};
  if (!project.tracked) {
    return [doctorCheck({
      id: 'project.tracked',
      group: 'project',
      status: 'info',
      title: 'Project tracking',
      detail: 'No Gantt Dashboard project tracking is initialized in this folder.',
      next: 'Run gantt-dashboard goal inspect --json, confirm the goal, then initialize tracking.',
    })];
  }
  if (project.error) {
    return [doctorCheck({
      id: 'project.read',
      group: 'project',
      status: 'fail',
      title: 'Project state',
      detail: `Project files cannot be read safely: ${project.error}`,
      next: 'Preserve the corrupt file, inspect it manually, then restore or reinitialize the project state.',
    })];
  }
  const checks = [];
  if ((project.goalCount ?? 1) > 1 || project.defaultGoalId && project.defaultGoalId !== 'main') {
    checks.push(doctorCheck({
      id: 'project.goals',
      group: 'project',
      status: project.missingGoalBoards?.length ? 'fail' : 'pass',
      title: 'Tracked goals',
      detail: project.missingGoalBoards?.length
        ? `${project.goalCount} goals registered; missing boards: ${project.missingGoalBoards.join(', ')}.`
        : `${project.goalCount} goals registered; default goal: ${project.defaultGoalId}.`,
      next: project.missingGoalBoards?.length
        ? 'Restore the missing goal board or repair goals.json before selecting that goal.'
        : null,
    }));
  }
  const goalStatus = project.goalStatus ?? 'unconfirmed';
  checks.push(doctorCheck({
    id: 'project.goal',
    group: 'project',
    status: goalStatus === 'confirmed' || goalStatus === 'closed'
      ? 'pass'
      : goalStatus === 'invalid'
        ? 'fail'
        : 'warn',
    title: 'Confirmed goal',
    detail: `GOAL.md status: ${goalStatus}.`,
    next: goalStatus === 'confirmed' || goalStatus === 'closed'
      ? null
      : 'Run gantt-dashboard goal inspect --json and confirm the goal with the user.',
  }));
  checks.push(doctorCheck({
    id: 'project.trajectory',
    group: 'project',
    status: project.goalTrajectoryInvalidLines ? 'warn' : 'pass',
    title: 'Goal trajectory',
    detail: project.goalTrajectoryInvalidLines
      ? `${project.goalTrajectoryEvents ?? 0} valid event(s); ${project.goalTrajectoryInvalidLines} corrupt line(s) ignored.`
      : `${project.goalTrajectoryEvents ?? 0} trajectory event(s) readable.`,
    next: project.goalTrajectoryInvalidLines
      ? 'Review goal-history.jsonl and repair or remove corrupt lines; valid history remains usable.'
      : null,
  }));
  const workflowStatus = project.workflowStatus ?? 'unconfigured';
  checks.push(doctorCheck({
    id: 'project.workflow',
    group: 'project',
    status: workflowStatus === 'confirmed'
      ? 'pass'
      : workflowStatus === 'invalid'
        ? 'fail'
        : workflowStatus === 'pending_confirmation'
          ? 'warn'
          : 'info',
    title: 'Five-step workflow',
    detail: `WORKFLOW.md status: ${workflowStatus}.`,
    next: workflowStatus === 'confirmed'
      ? null
      : workflowStatus === 'pending_confirmation'
        ? 'Review the manual change and confirm it with workflow set.'
        : workflowStatus === 'invalid'
          ? 'Repair WORKFLOW.md or recreate it with workflow set profile --confirm.'
          : 'Optional: run gantt-dashboard workflow inspect --json and confirm a profile.',
  }));
  const taskIssues = [];
  if ((project.totalTasks ?? 0) === 0) taskIssues.push('no tasks are present');
  if ((project.emptyTasks ?? 0) > 0) taskIssues.push(`${project.emptyTasks} empty task(s)`);
  if (project.concurrencyOverLimit) taskIssues.push('in-progress task count exceeds the limit');
  checks.push(doctorCheck({
    id: 'project.tasks',
    group: 'project',
    status: taskIssues.length ? 'warn' : 'pass',
    title: 'Task state',
    detail: taskIssues.length
      ? `${project.completedTasks ?? 0}/${project.totalTasks ?? 0} tasks complete; ${taskIssues.join('; ')}.`
      : `${project.completedTasks ?? 0}/${project.totalTasks ?? 0} tasks complete; no empty or over-limit tasks.`,
    next: taskIssues.length
      ? 'Review empty tasks, task limits, or the confirmed task plan before continuing.'
      : null,
  }));
  checks.push(doctorCheck({
    id: 'project.lifecycle',
    group: 'project',
    status: 'info',
    title: 'Goal lifecycle',
    detail: project.readyToClose
      ? 'All tasks are complete and tracking is ready to close after user confirmation.'
      : 'Tracking remains active with unfinished tasks.',
    next: project.readyToClose
      ? 'Ask the user before running goal close --confirm.'
      : null,
  }));
  return checks;
}

function serverChecks(facts = {}, version = '') {
  const server = facts.server ?? {};
  if (!server.registryExists) {
    return [doctorCheck({
      id: 'server.health',
      group: 'server',
      status: 'info',
      title: 'Local dashboard server',
      detail: 'No managed server registry exists in this project.',
      next: 'Optional: run gantt-dashboard ensure --json to start and open the local dashboard.',
    })];
  }
  if (!server.registryValid) {
    return [doctorCheck({
      id: 'server.health',
      group: 'server',
      status: 'warn',
      title: 'Local dashboard server',
      detail: 'server.json exists but cannot be read as a valid registry.',
      next: 'Run gantt-dashboard stop --json or ensure --json to clean and recreate the registry.',
    })];
  }
  if (!server.healthy) {
    return [doctorCheck({
      id: 'server.health',
      group: 'server',
      status: 'warn',
      title: 'Local dashboard server',
      detail: `Registry points to ${server.url ?? 'an unknown URL'}, but the local health check failed.`,
      next: 'Run gantt-dashboard stop --json, then ensure --json.',
    })];
  }
  if (version && server.version !== version) {
    return [doctorCheck({
      id: 'server.health',
      group: 'server',
      status: 'warn',
      title: 'Local dashboard server',
      detail: `Healthy at ${server.url}${server.pid ? ` (pid ${server.pid})` : ''}, but it is running ${server.version ? `v${server.version}` : 'an older unknown version'} while the installed Skill is v${version}.`,
      next: 'Stop and reopen the dashboard to use the installed Skill version.',
    })];
  }
  return [doctorCheck({
    id: 'server.health',
    group: 'server',
    status: 'pass',
    title: 'Local dashboard server',
    detail: `Healthy at ${server.url}${server.pid ? ` (pid ${server.pid})` : ''}.`,
  })];
}

function exportChecks(facts = {}) {
  const exports = facts.exports ?? {};
  const htmlMissing = (exports.htmlFiles ?? []).filter((file) => !file.exists).map((file) => file.path);
  const pptxMissing = (exports.pptxFiles ?? []).filter((file) => !file.exists).map((file) => file.path);
  const browser = exports.browser ?? {};
  return [
    doctorCheck({
      id: 'exports.html',
      group: 'exports',
      status: htmlMissing.length ? 'fail' : 'pass',
      title: 'Interactive HTML export',
      detail: htmlMissing.length
        ? `Dashboard files missing: ${compactList(htmlMissing)}.`
        : 'Dashboard HTML, JavaScript, and CSS assets are present.',
      next: htmlMissing.length ? 'Reinstall Gantt Dashboard to restore dashboard assets.' : null,
    }),
    doctorCheck({
      id: 'exports.pptx',
      group: 'exports',
      status: pptxMissing.length ? 'fail' : 'pass',
      title: 'Offline PPTX library',
      detail: pptxMissing.length
        ? `PPTX export files missing: ${compactList(pptxMissing)}.`
        : 'Vendored PptxGenJS bundle and license are present.',
      next: pptxMissing.length ? 'Reinstall Gantt Dashboard to restore the vendored PPTX library.' : null,
    }),
    doctorCheck({
      id: 'exports.browser',
      group: 'exports',
      status: browser.available ? 'pass' : 'warn',
      title: 'PNG/PDF browser export',
      detail: browser.available
        ? `Browser renderer available through ${browser.source}.`
        : 'No Chrome/Edge/Chromium renderer was detected for CLI PNG/PDF export.',
      next: browser.available
        ? null
        : 'Install Chrome/Edge/Chromium or Playwright; HTML/PPTX export and browser export buttons still work.',
    }),
  ];
}

export function buildDoctorReport({
  version,
  home,
  generatedAt = new Date().toISOString(),
  facts = {},
} = {}) {
  const checks = [
    ...runtimeChecks(facts, version),
    ...installChecks(facts),
    ...adapterChecks(facts),
    ...projectChecks(facts),
    ...serverChecks(facts, version),
    ...exportChecks(facts),
  ];
  const summary = { pass: 0, warn: 0, fail: 0, info: 0 };
  for (const check of checks) summary[check.status] += 1;
  const exitCode = summary.fail > 0 ? 1 : 0;
  return {
    ok: exitCode === 0,
    version,
    home,
    generatedAt,
    ...doctorExitMeta(exitCode),
    summary,
    groups: DOCTOR_GROUPS,
    checks,
    project: facts.project ?? { tracked: false },
  };
}

export function formatDoctorReport(report) {
  const groupTitles = {
    runtime: 'Runtime',
    install: 'Install',
    adapters: 'Adapters',
    project: 'Project',
    server: 'Server',
    exports: 'Exports',
  };
  const lines = [
    'Gantt Dashboard Doctor',
    `Version: ${report.version}`,
    `Project: ${report.home}`,
    `Summary: ${report.summary.pass} pass (通过) · ${report.summary.warn} warn (警告) · ${report.summary.fail} fail (失败) · ${report.summary.info} info (提示)`,
  ];
  for (const group of report.groups) {
    const checks = report.checks.filter((check) => check.group === group);
    if (!checks.length) continue;
    lines.push('', groupTitles[group] ?? group);
    for (const check of checks) {
      lines.push(`  ${check.statusDisplay} ${check.title}`);
      lines.push(`    ${check.detail}`);
      if (check.next) lines.push(`    Next: ${check.next}`);
    }
  }
  lines.push('', `Exit: ${report.exitDisplay} — ${report.exitMeaning} / ${report.exitMeaningZh}`);
  return `${lines.join('\n')}\n`;
}
