/* build.mjs — bundles the site into one self-contained HTML file.
 *
 * The site is authored as plain ES modules with no build step, because that is
 * the version that runs on GitHub Pages and stays readable. This script exists
 * only to produce a single-file copy for sharing, where relative module
 * requests are not available.
 *
 *   node build.mjs            -> dist/index.html
 *
 * Approach: give each module its own function scope and hand it its imports,
 * rather than rewriting identifiers to avoid collisions. Renaming by regex
 * cannot tell code from strings and comments, and will happily corrupt a URL
 * containing the word "all" or a comment containing the word "markets". Scoping
 * sidesteps the whole problem: no identifier is ever touched.
 *
 * Panels that depend on the harvester find no data/ directory and report
 * OFFLINE, which is the same behaviour as a fresh clone.
 */

import { readFile, writeFile, mkdir } from 'node:fs/promises';

/* Dependency order, since each module is evaluated as it is defined. */
/* Dependency order matters: each module is emitted as an IIFE that reads the
   ones before it, so a module must appear after everything it imports. */
const MODULES = ['net', 'state', 'promises', 'ui', 'sources', 'main'];
const VAR = (m) => `__mod_${m}`;

function exportedNames(src) {
  const names = new Set();
  const re = /^export\s+(?:async\s+)?(?:function|const|let|var|class)\s+([A-Za-z_$][\w$]*)/gm;
  let m;
  while ((m = re.exec(src))) names.add(m[1]);
  return [...names];
}

/** Turn each import statement into a destructure from the module's scope object. */
function rewriteImports(src) {
  const out = src.replace(
    /^[ \t]*import\s+([\s\S]*?)\s+from\s*['"]\.\/(\w+)\.js['"];?[ \t]*$/gm,
    (_full, clause, mod) => {
      const c = clause.trim();
      const ns = c.match(/^\*\s+as\s+([A-Za-z_$][\w$]*)$/);
      if (ns) return `const ${ns[1]} = ${VAR(mod)};`;
      if (c.startsWith('{')) return `const ${c} = ${VAR(mod)};`;
      return `const ${c} = ${VAR(mod)}.default;`;
    }
  );
  return out.replace(/^[ \t]*import\s*['"][^'"]+['"];?[ \t]*$/gm, '');
}

const parts = [];
for (const m of MODULES) {
  const raw = await readFile(`assets/js/${m}.js`, 'utf8');
  const names = exportedNames(raw);
  const body = rewriteImports(raw).replace(/^export\s+/gm, '');
  parts.push(
    `/* ---- ${m}.js ---- */\n` +
      `const ${VAR(m)} = (function () {\n${body}\n` +
      `return { ${names.join(', ')} };\n})();`
  );
}

const bundle = parts.join('\n\n');
const css = await readFile('assets/css/yellow-room.css', 'utf8');
let html = await readFile('index.html', 'utf8');

/* Replacement STRINGS interpret `$&` and `$'`. Both the stylesheet and the
   bundle contain a literal '$' (the DOGE price prefix), and `$'` means
   "everything after the match", which silently splices the tail of the document
   into the middle of the code. Function replacers are passed through verbatim. */
html = html
  .replace(/<link rel="stylesheet"[^>]*>/, () => `<style>\n${css}\n</style>`)
  .replace(
    /<script type="module" src="assets\/js\/main\.js"><\/script>/,
    () => `<script type="module">\n${bundle}\n</script>`
  );

await mkdir('dist', { recursive: true });
await writeFile('dist/index.html', html);
console.log(`dist/index.html  ${(html.length / 1024).toFixed(0)} KB`);
