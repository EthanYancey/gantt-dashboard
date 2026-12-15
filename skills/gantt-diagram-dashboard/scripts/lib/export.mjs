import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { execFileSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
  buildPptxPresentation,
} from '../../assets/dashboard/export-shared.js';
import { readSnapshot } from './workspace.mjs';
import { startServer } from './server.mjs';

const LIB_DIR = path.dirname(fileURLToPath(import.meta.url));
const DASHBOARD_ASSETS = path.resolve(LIB_DIR, '..', '..', 'assets', 'dashboard');
const PPTX_BUNDLE = path.join(DASHBOARD_ASSETS, 'vendor', 'pptxgenjs', 'pptxgen.bundle.js');

export class UnsupportedEnvironmentError extends Error {
  constructor(message) {
    super(message);
    this.name = 'UnsupportedEnvironmentError';
    this.code = 'UNSUPPORTED_ENVIRONMENT';
  }
}

let pptxConstructorCache = null;

export function loadPptxConstructor() {
  if (pptxConstructorCache) return pptxConstructorCache;
  const code = fs.readFileSync(PPTX_BUNDLE, 'utf8');
  const context = {
    console,
    setTimeout,
    clearTimeout,
    setInterval,
    clearInterval,
    TextEncoder,
    TextDecoder,
    Uint8Array,
    ArrayBuffer,
    Blob,
    URL,
  };
  context.window = context;
  context.self = context;
  context.globalThis = context;
  vm.createContext(context);
  vm.runInContext(
    `${code}\n;globalThis.__PptxGenJS__ = PptxGenJS;`,
    context,
    { filename: PPTX_BUNDLE },
  );
  if (typeof context.__PptxGenJS__ !== 'function') {
    throw new Error('Vendored PPTX library did not expose PptxGenJS');
  }
  pptxConstructorCache = context.__PptxGenJS__;
  return pptxConstructorCache;
}

function ensureParent(outPath) {
  fs.mkdirSync(path.dirname(path.resolve(outPath)), { recursive: true });
}

export async function exportPptxFile(snapshot, outPath, { lang = 'en' } = {}) {
  const resolved = path.resolve(outPath);
  const PptxGenJS = loadPptxConstructor();
  const pptx = new PptxGenJS();
  buildPptxPresentation(pptx, snapshot, lang);
  const arrayBuffer = await pptx.write({ outputType: 'arraybuffer' });
  const buffer = Buffer.from(arrayBuffer);
  ensureParent(resolved);
  fs.writeFileSync(resolved, buffer);
  return { path: resolved, bytes: buffer.length };
}

function stripModuleSyntax(source) {
  return source
    .replace(/^import\s+[\s\S]*?from\s+['"][^'"]+['"];\s*/gm, '')
    .replace(/^import\s+['"][^'"]+['"];\s*/gm, '')
    .replace(/^export\s*\{[^}]*\};?\s*$/gm, '')
    .replace(/^export\s+/gm, '');
}

function inlineScriptSafe(source) {
  return source.replace(/<\/script/gi, '<\\/script');
}

function buildInteractiveSnapshotHtml(snapshot, lang = 'en') {
  const read = (file) => fs.readFileSync(path.join(DASHBOARD_ASSETS, file), 'utf8');
  const template = read('index.html');
  const css = read('styles.css');
  const favicon = read('favicon.svg');
  const vendor = read('vendor/pptxgenjs/pptxgen.bundle.js');
  const vendorJson = JSON.stringify(vendor).replace(/</g, '\\u003c');
  const moduleSource = [
    read('i18n.js'),
    read('export-shared.js'),
    read('app.js'),
  ].map(stripModuleSyntax).join('\n');
  const safeJson = JSON.stringify(snapshot)
    .replace(/</g, '\\u003c')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
  const faviconUri = `data:image/svg+xml,${encodeURIComponent(favicon)}`;
  const scripts = `  <script>
    window.__GANTT_STATIC__ = true;
    window.__GANTT_LANG__ = ${JSON.stringify(lang)};
    window.GANTT_SNAPSHOT = ${safeJson};
  </script>
  <script type="application/json" id="pptxgenjs-source">${vendorJson}</script>
  <script type="module">${inlineScriptSafe(moduleSource)}</script>`;

  return template
    .replace(/<link rel="icon"[^>]*>/, () => `<link rel="icon" type="image/svg+xml" href="${faviconUri}">`)
    .replace(/<link rel="stylesheet"[^>]*>/, () => `<style>\n${css}\n</style>`)
    .replace(/<script type="module" src="\/app\.js"><\/script>/, () => scripts);
}

export function exportHtmlFile(snapshot, outPath, { lang = 'en' } = {}) {
  const resolved = path.resolve(outPath);
  ensureParent(resolved);
  const html = buildInteractiveSnapshotHtml(snapshot, lang);
  fs.writeFileSync(resolved, html, 'utf8');
  return { path: resolved, bytes: Buffer.byteLength(html) };
}

async function loadPlaywright() {
  const candidates = [];
  if (process.env.PLAYWRIGHT_MODULE_PATH) candidates.push(process.env.PLAYWRIGHT_MODULE_PATH);
  candidates.push('playwright', 'playwright-core');
  for (const candidate of candidates) {
    try {
      const imported = await import(candidate);
      if (imported.chromium) return imported;
    } catch {
      // Try the next candidate.
    }
  }
  try {
    const globalRoot = execFileSync('npm', ['root', '-g'], {
      encoding: 'utf8',
      timeout: 5000,
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
    for (const relative of ['playwright', 'playwright-core', '@playwright/cli/node_modules/playwright', '@playwright/cli/node_modules/playwright-core']) {
      const dir = path.join(globalRoot, relative);
      for (const entry of ['index.mjs', 'index.js']) {
        const file = path.join(dir, entry);
        if (!fs.existsSync(file)) continue;
        try {
          const imported = await import(pathToFileURL(file).href);
          if (imported.chromium) return imported;
        } catch {
          // Try the next entry.
        }
      }
    }
  } catch {
    // Fall through to the unsupported error.
  }
  throw new UnsupportedEnvironmentError(
    'Playwright is not available. Use the browser export buttons or install Playwright for CLI PNG/PDF export.',
  );
}

export function browserExportPlan(type) {
  if (type === 'png') {
    return {
      method: 'screenshot',
      options: { fullPage: true },
    };
  }
  if (type === 'pdf') {
    return {
      method: 'pdf',
      options: {
        format: 'A4',
        landscape: true,
        printBackground: true,
        margin: { top: '10mm', right: '10mm', bottom: '10mm', left: '10mm' },
      },
    };
  }
  throw new UnsupportedEnvironmentError(`Unsupported browser export format: ${type}`);
}

async function renderWithPlaywright(home, outPath, {
  lang = 'en',
  type = 'png',
  now = new Date(),
  playwright = null,
} = {}) {
  const browserApi = playwright ?? await loadPlaywright();
  const resolved = path.resolve(outPath);
  ensureParent(resolved);
  const handle = await startServer({
    home,
    port: 0,
    idleMs: 0,
    syncIntervalMs: 0,
    open: false,
    now: () => now,
  });
  let browser;
  try {
    let launchError = null;
    for (const launchOptions of [
      { headless: true },
      { headless: true, channel: 'chrome' },
      { headless: true, channel: 'msedge' },
    ]) {
      try {
        browser = await browserApi.chromium.launch(launchOptions);
        break;
      } catch (error) {
        launchError = error;
      }
    }
    if (!browser) {
      throw new UnsupportedEnvironmentError(
        `Unable to launch Chromium for CLI export. Install a Playwright browser or Chrome/Edge. ${launchError?.message ?? ''}`.trim(),
      );
    }
    const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
    await page.goto(`${handle.url}?lang=${encodeURIComponent(lang)}`, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('#project-name');
    await page.waitForTimeout(300);
    const plan = browserExportPlan(type);
    if (plan.method === 'screenshot') {
      await page.screenshot({ path: resolved, ...plan.options });
    } else {
      await page.pdf({ path: resolved, ...plan.options });
    }
    return { path: resolved, bytes: fs.statSync(resolved).size };
  } finally {
    await browser?.close().catch(() => {});
    await handle.close();
  }
}

export async function exportPngFile(home, outPath, options = {}) {
  return renderWithPlaywright(home, outPath, { ...options, type: 'png' });
}

export async function exportPdfFile(home, outPath, options = {}) {
  return renderWithPlaywright(home, outPath, { ...options, type: 'pdf' });
}

export async function exportCurrentSnapshot(home, format, outPath, {
  lang = 'en',
  now = new Date(),
  playwright = null,
} = {}) {
  if (format === 'png') return exportPngFile(home, outPath, { lang, now, playwright });
  if (format === 'pdf') return exportPdfFile(home, outPath, { lang, now, playwright });
  const snapshot = readSnapshot(home, { now });
  if (format === 'pptx') return exportPptxFile(snapshot, outPath, { lang });
  if (format === 'html') return exportHtmlFile(snapshot, outPath, { lang });
  throw new UnsupportedEnvironmentError(`Unsupported export format: ${format}`);
}
