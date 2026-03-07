#!/usr/bin/env node
"use strict";

const fs   = require("fs");
const path = require("path");

const postcss        = require("postcss");
const postcssImport  = require("postcss-import");
const autoprefixer   = require("autoprefixer");
const cssnano        = require("cssnano");
const { PurgeCSS }   = require("purgecss");

// ── Config ────────────────────────────────────────────────────────────────────

const INPUT_CSS  = "voltkit/voltkit.css";
const PAGES_DIR  = "app";
const OUTPUT_DIR = "styles";

const RESOLVE_ROOTS = [".", "app", "components", "lib", "hooks", "utils"];
const RESOLVE_EXTS  = [".tsx", ".ts", ".jsx", ".js"];

// ── Page collection ───────────────────────────────────────────────────────────

function collectPages(dir, rootDir = dir) {
  let pages = [];

  for (const entry of fs.readdirSync(dir)) {
    const full = path.join(dir, entry);
    if (fs.statSync(full).isDirectory()) {
      pages = pages.concat(collectPages(full, rootDir));
      continue;
    }
    if (/^page\.(tsx?|jsx?)$/.test(entry)) {
      const parts = path.relative(rootDir, full).split(path.sep);
      pages.push({ file: full, parts });
    }
  }

  return pages;
}

function deriveOutputName(parts) {
  const folders = parts.slice(0, -1);
  if (folders.length === 0) return "home";

  return folders
    .map((seg) => {
      const dyn = seg.match(/^\[(.+)\]$/);
      return dyn ? `${dyn[1]}_dynamic` : seg;
    })
    .join("-");
}

// ── Import tracing ────────────────────────────────────────────────────────────

const IMPORT_RE = /(?:import|from)\s+['"]([^'"]+)['"]/g;

function resolveImport(specifier, fromFile) {
  const fromDir = path.dirname(fromFile);

  if (!specifier.startsWith(".") && !specifier.startsWith("@/") &&
      !RESOLVE_ROOTS.some(r => specifier.startsWith(r + "/"))) {
    return null;
  }

  const bare = specifier.startsWith("@/")
    ? path.join(process.cwd(), specifier.slice(2))
    : specifier.startsWith(".")
      ? path.resolve(fromDir, specifier)
      : path.join(process.cwd(), specifier);

  const candidates = [
    ...RESOLVE_EXTS.map(ext => bare + ext),
    ...RESOLVE_EXTS.map(ext => path.join(bare, "index" + ext)),
  ];

  return candidates.find(fs.existsSync) || null;
}

function traceImports(entryFile, visited = new Set()) {
  if (visited.has(entryFile)) return visited;
  if (!fs.existsSync(entryFile)) return visited;

  visited.add(entryFile);

  const source = fs.readFileSync(entryFile, "utf8");
  let match;

  IMPORT_RE.lastIndex = 0;
  while ((match = IMPORT_RE.exec(source)) !== null) {
    const resolved = resolveImport(match[1], entryFile);
    if (resolved) traceImports(resolved, visited);
  }

  return visited;
}

// ── Build ─────────────────────────────────────────────────────────────────────

async function buildPage(pageFile, outputName) {
  const outputFile = path.join(OUTPUT_DIR, `${outputName}.min.css`);

  // 1. postcss-import — inline all @import rules from voltkit.css first,
  //    producing a single fully-resolved CSS string before purging/minifying.
  const inputFile   = path.resolve(INPUT_CSS);
  const inputSource = fs.readFileSync(inputFile, "utf8");

  const imported = await postcss([
    postcssImport({ root: path.dirname(inputFile) }),
  ]).process(inputSource, { from: inputFile });

  const resolvedCSS = imported.css;

  // 2. Trace imports — only this page and its own component tree
  const contentFiles = [...traceImports(pageFile)];

  // 3. PurgeCSS — keep only selectors referenced by this page's component tree
  const [purged] = await new PurgeCSS().purge({
    content: contentFiles.map(f => ({ raw: fs.readFileSync(f, "utf8"), extension: "tsx" })),
    css:     [{ raw: resolvedCSS }],
    safelist: {
      standard:  [/^:root$/, /^html$/, /^body$/],
      greedy:    [/^--/],
      keyframes: true,
    },
    defaultExtractor: content => content.match(/[\w-/:[\].()#%]+/g) || [],
  });

  // 4. PostCSS — autoprefixer + minify (no postcss-import here; already resolved)
  const result = await postcss([
    autoprefixer,
    cssnano({ preset: "default" }),
  ]).process(purged.css, { from: inputFile, to: outputFile });

  fs.writeFileSync(outputFile, result.css);
  return { outputFile, componentCount: contentFiles.length };
}

async function buildAll() {
  const timestamp = new Date().toLocaleTimeString();
  console.log(`\n🏺  Ancient Realm Travel — CSS build  [${timestamp}]\n`);

  if (!fs.existsSync(OUTPUT_DIR)) fs.mkdirSync(OUTPUT_DIR, { recursive: true });

  const pages = collectPages(PAGES_DIR);

  if (pages.length === 0) {
    console.warn("⚠️  No page.tsx files found in", PAGES_DIR);
    return;
  }

  const seen  = new Map();
  const tasks = [];

  for (const { file, parts } of pages) {
    const outputName = deriveOutputName(parts);
    if (seen.has(outputName)) {
      console.warn(`⚠️  Collision: "${outputName}" already used by ${seen.get(outputName)} — skipping ${file}`);
      continue;
    }
    seen.set(outputName, file);
    tasks.push({ file, outputName });
  }

  const t0 = Date.now();

  await Promise.all(
    tasks.map(async ({ file, outputName }) => {
      try {
        const { outputFile, componentCount } = await buildPage(file, outputName);
        const rel = path.relative(process.cwd(), file).padEnd(45);
        const kb  = (fs.statSync(outputFile).size / 1024).toFixed(1);
        console.log(`  ✅  ${rel} → ${outputFile}  (${kb} kB, ${componentCount} files scanned)`);
      } catch (err) {
        const rel = path.relative(process.cwd(), file);
        console.error(`  ❌  ${rel}\n     ${err.message}`);
      }
    })
  );

  console.log(`\n  ⚡  Built ${tasks.length} page(s) in ${Date.now() - t0}ms\n`);
}

// ── Entry point ───────────────────────────────────────────────────────────────

if (process.argv.includes("--watch")) {
  console.log("👁️  Watch mode — nodemon will restart this script on file changes");
  console.log('    Run: nodemon --watch app --watch voltkit --ext ts,tsx,js,jsx,css --exec "node scripts/build-css.js --watch"\n');
}

buildAll().catch(err => {
  console.error(err);
  process.exit(1);
});