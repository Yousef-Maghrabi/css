#!/usr/bin/env node
"use strict";

const fs   = require("fs");
const path = require("path");

const postcss      = require("postcss");
const autoprefixer = require("autoprefixer");
const cssnano      = require("cssnano");
const { PurgeCSS } = require("purgecss");

// ── Config ────────────────────────────────────────────────────────────────────

const INPUT_CSS  = "voltkit/voltkit.css";
const PAGES_DIR  = "app";
const OUTPUT_DIR = "styles";

// Folders to resolve local imports from (in order)
const RESOLVE_ROOTS = [".", "app", "components", "lib", "hooks", "utils"];

// File extensions to try when resolving bare imports (e.g. import './Button')
const RESOLVE_EXTS  = [".tsx", ".ts", ".jsx", ".js"];

// ── Page collection ───────────────────────────────────────────────────────────

/**
 * Recursively find every file literally named page.tsx/ts/jsx/js inside app/.
 * Returns [{ file: absolutePath, parts: relativeParts[] }]
 */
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
  // Drop the trailing "page.tsx" — all meaning is in the folder segments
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

/**
 * Attempt to resolve a bare import specifier to an absolute file path.
 * Handles:
 *   - Relative imports: ./Button, ../components/Card
 *   - Absolute-style imports: @/components/Button, components/Button
 * Returns null if the file cannot be found (e.g. node_modules).
 */
function resolveImport(specifier, fromFile) {
  const fromDir = path.dirname(fromFile);

  // Skip node_modules and Next.js internals
  if (!specifier.startsWith(".") && !specifier.startsWith("@/") &&
      !RESOLVE_ROOTS.some(r => specifier.startsWith(r + "/"))) {
    return null;
  }

  // Normalise @/ alias → project root
  const bare = specifier.startsWith("@/")
    ? path.join(process.cwd(), specifier.slice(2))
    : specifier.startsWith(".")
      ? path.resolve(fromDir, specifier)
      : path.join(process.cwd(), specifier);

  // Try the path as-is with each extension, then as an index file
  const candidates = [
    ...RESOLVE_EXTS.map(ext => bare + ext),
    ...RESOLVE_EXTS.map(ext => path.join(bare, "index" + ext)),
  ];

  return candidates.find(fs.existsSync) || null;
}

/**
 * Walk the import tree starting from `entryFile`.
 * Returns a Set of absolute file paths (the page + every local component it imports).
 */
function traceImports(entryFile, visited = new Set()) {
  if (visited.has(entryFile)) return visited;
  if (!fs.existsSync(entryFile))  return visited;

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

async function buildPage(pageFile, outputName, rawCSS) {
  const outputFile = path.join(OUTPUT_DIR, `${outputName}.min.css`);

  // 1. Trace imports — only this page and its own component tree
  const contentFiles = [...traceImports(pageFile)];

  // 2. PurgeCSS — keep only selectors used in this page's component tree
  const [purged] = await new PurgeCSS().purge({
    content: contentFiles.map(f => ({ raw: fs.readFileSync(f, "utf8"), extension: "tsx" })),
    css:     [{ raw: rawCSS }],
    safelist: {
      standard:  [/^:root$/, /^html$/, /^body$/],
      greedy:    [/^--/],      // preserve all CSS custom properties
      keyframes: true,         // preserve all @keyframes
    },
    // Support class names like: btn-primary, text-[14px], hover:bg-red-500
    defaultExtractor: content => content.match(/[\w-/:[\].()#%]+/g) || [],
  });

  // 3. PostCSS — autoprefixer + minify
  const result = await postcss([
    autoprefixer,
    cssnano({ preset: "default" }),
  ]).process(purged.css, { from: INPUT_CSS, to: outputFile });

  fs.writeFileSync(outputFile, result.css);
  return { outputFile, componentCount: contentFiles.length };
}

async function buildAll() {
  const timestamp = new Date().toLocaleTimeString();
  console.log(`\n🏺  Ancient Realm Travel — CSS build  [${timestamp}]\n`);

  if (!fs.existsSync(OUTPUT_DIR)) fs.mkdirSync(OUTPUT_DIR, { recursive: true });

  const rawCSS = fs.readFileSync(INPUT_CSS, "utf8");
  const pages  = collectPages(PAGES_DIR);

  if (pages.length === 0) {
    console.warn("⚠️  No page.tsx files found in", PAGES_DIR);
    return;
  }

  // Collision guard: two pages must never produce the same output name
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
        const { outputFile, componentCount } = await buildPage(file, outputName, rawCSS);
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