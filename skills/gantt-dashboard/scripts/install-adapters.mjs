#!/usr/bin/env node
import { runAdapterInstall } from './lib/adapter.mjs';

function parseArgs(argv) {
  const options = { mode: 'global', action: 'install', home: '', cwd: process.cwd() };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === '--help' || arg === '-h') {
      console.log('Usage: node install-adapters.mjs --mode global|project --action preflight|install|uninstall --home DIR --cwd DIR');
      process.exitCode = 0;
      return null;
    }
    if (!arg.startsWith('--')) throw new Error(`Unexpected argument: ${arg}`);
    const name = arg.slice(2);
    if (!['mode', 'action', 'home', 'cwd'].includes(name)) throw new Error(`Unknown option: ${arg}`);
    const value = argv[index + 1];
    if (value == null) throw new Error(`Missing value for ${arg}`);
    options[name] = value;
    index += 1;
  }
  return options;
}

try {
  const options = parseArgs(process.argv.slice(2));
  if (options) {
    const summary = runAdapterInstall({
      ...options,
      dryRun: options.action === 'preflight',
    });
    if (options.action !== 'preflight') {
      if (!summary.targets.length) {
        console.log('No supported host adapter files found.');
      } else {
        for (const target of summary.targets) {
          const verb = options.action === 'uninstall'
            ? (target.changed ? 'Removed managed adapter' : 'No managed adapter found')
            : (target.changed ? 'Installed managed adapter' : 'Adapter already current');
          console.log(`${verb}: ${target.kind} ${target.host} -> ${target.path}`);
        }
      }
      console.log(`Generic hook command: ${summary.genericCommand}`);
    }
  }
} catch (error) {
  process.stderr.write(`Adapter error: ${error.message}\n`);
  process.exitCode = 1;
}
