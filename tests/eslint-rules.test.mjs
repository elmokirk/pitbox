import { ESLint } from 'eslint';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const lint = new ESLint({ overrideConfigFile: fileURLToPath(new URL('../eslint.config.mjs', import.meta.url)) });
const fsSafeRule = 'pitbox/use-fs-safe';
const skillDeleteRule = 'pitbox/use-safe-delete';

async function diagnostics(code, filePath) {
  const [result] = await lint.lintText(code, { filePath });
  return result.messages.map(({ ruleId, message }) => ({ ruleId, message }));
}

describe('RISK-FS-SAFE runtime filesystem calls can silently corrupt or skip an operation', () => {
  it.each([
    `import fs from 'node:fs'; fs.rmSync(folder);`,
    `import * as disk from 'fs'; disk['cpSync'](source, target);`,
    `import { rmSync as remove } from 'fs'; const drop = remove; drop(folder);`,
    `import fs from 'node:fs'; const { promises: { rm: drop } } = fs; drop(folder);`,
    `import { promises as io } from 'fs'; const copy = io.cp; copy(source, target);`,
    `import { cp as copy } from 'node:fs/promises'; copy(source, target);`,
    `import * as io from 'node:fs/promises'; io.rm(folder);`,
    `const { rmSync: remove } = require('node:fs'); remove(folder);`,
    `const fs = await import('node:fs'); fs.rmSync(folder);`,
    `import { rmdirSync as drop } from 'fs'; const opts = { recursive: true }; drop(folder, opts);`,
    `import fs from 'node:fs'; fs.rmdirSync(folder, { ...options });`,
    `import fs from 'node:fs'; fs.rm(folder, options, () => {});`,
    `import fs from 'node:fs'; fs.cp(source, target, options, () => {});`,
    `import fs from 'node:fs'; fs.rmdir(folder, options, () => {});`,
    `import fsp from 'node:fs/promises'; await fsp.rmdir(folder, options);`,
    `import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);
      require('fs').rmSync(folder);`,
    `import { createRequire as create } from 'module'; const req = create(import.meta.url);
      const fs = req('node:fs'); fs.rmSync(folder);`,
    `import * as mod from 'node:module'; const req = mod.createRequire(import.meta.url);
      await req('fs').promises.rm(folder);`,
    `const fs = process.getBuiltinModule('node:fs'); fs.rmSync(folder);`,
    `globalThis.process.getBuiltinModule('fs').rmSync(folder);`,
    `import fs from 'node:fs'; const name = 'rmSync'; fs[name](folder);`,
    `import fs from 'node:fs'; fs.promises.rm(folder);`,
    `import fs from 'node:fs/promises'; await fs.rm(folder);`,
    `const { rmSync } = await import('node:fs'); rmSync(folder);`,
    `(await import('node:fs')).rmSync(folder);`,
  ])('reports %s', async expression => {
    const code = `const folder = 'folder', source = folder, target = folder, options = { recursive: true };\n${expression}\n`;
    const messages = await diagnostics(code, 'scripts/lib/lint-probe.mjs');
    expect(messages.filter(({ ruleId }) => ruleId === fsSafeRule)).toHaveLength(1);
  });

  it('covers typed UI server code with the same rule', async () => {
    const code = `import { cp as copy } from 'node:fs/promises';\nconst input: string = 'folder';\nawait copy(input, input);`;
    expect(await diagnostics(code, 'ui/server/utils/lint-probe.ts')).toEqual([
      expect.objectContaining({ ruleId: fsSafeRule }),
    ]);
  });

  it('covers shipped plugins', async () => {
    const code = `import fs from 'node:fs'; fs.cp('source', 'target', () => {});`;
    expect(await diagnostics(code, 'plugins/pi/probe.js')).toEqual([expect.objectContaining({ ruleId: fsSafeRule })]);
  });

  it('allows the helper boundary, empty-directory removal and unrelated methods', async () => {
    expect(await diagnostics(`import fs from 'node:fs'; fs.rmSync('folder');`, 'scripts/lib/fs-safe.mjs')).toEqual([]);
    const code = `import fs from 'node:fs'; fs.rmdirSync('folder'); { const fs = { rmSync() {} }; fs.rmSync(); }`;
    expect(await diagnostics(code, 'scripts/lint-probe.mjs')).toEqual([]);
  });

  it('allows nonrecursive callback and promise rmdir and does not resolve a shadowed module loader', async () => {
    const code = `import fs from 'node:fs'; fs.rmdir('empty', () => {}); await fs.promises.rmdir('empty');
      const require = () => ({ rmSync() {} }); require('fs').rmSync();`;
    expect(await diagnostics(code, 'scripts/lint-probe.mjs')).toEqual([]);
  });
});

describe('RISK-SKILL-DELETE a command deletes Skill bytes without the backup helper', () => {
  it.each([
    `import { removePath } from '../../lib/fs-safe.mjs'; removePath(folder, { recursive: true });`,
    `import { removePath as drop } from '../../lib/fs-safe.mjs'; drop(folder);`,
    `import * as safe from '../../lib/fs-safe.mjs'; const drop = safe.removePath; drop(folder);`,
    `import { unlinkSync as drop } from 'node:fs'; drop(folder);`,
    `import { rm as drop } from 'node:fs/promises'; drop(folder);`,
    `import fs from 'node:fs'; fs.rmdirSync(folder);`,
  ])('reports %s', async expression => {
    const messages = await diagnostics(`const folder = 'skills/active/sample';\n${expression}`, 'scripts/commands/probe/probe.mjs');
    expect(messages.filter(({ ruleId }) => ruleId === skillDeleteRule)).toHaveLength(1);
  });

  it('reports the delete in a new shared wrapper at its definition', async () => {
    const code = `import { removePath } from './fs-safe.mjs'; export function removeTree(folder) { removePath(folder); }`;
    expect(await diagnostics(code, 'scripts/lib/probe-helper.mjs')).toEqual([
      expect.objectContaining({ ruleId: skillDeleteRule }),
    ]);
  });

  it('allows only the audited backup cleanup call in the named shared module', async () => {
    const code = `import { removePath } from './fs-safe.mjs';
      export function pruneInstallBackups(entry) { removePath(entry.dir, { recursive: true }); }`;
    expect(await diagnostics(code, 'scripts/lib/target-install.mjs')).toEqual([]);
    for (const [file, body] of [
      ['scripts/lib/unreviewed.mjs', code],
      ['scripts/lib/target-install.mjs', code.replace('entry.dir', 'entry.origin')],
    ]) {
      expect(await diagnostics(body, file)).toContainEqual(expect.objectContaining({ ruleId: skillDeleteRule }));
    }
  });

  it('allows backed deletion and distinguishes each audited cleanup from a new target', async () => {
    const file = 'scripts/commands/edit.mjs';
    const backed = `import { removeWithBackup } from '../lib/safe-delete.mjs'; removeWithBackup('root', 'folder');`;
    expect(await diagnostics(backed, file)).toEqual([]);
    const cleanup = `import { removePath } from '../lib/fs-safe.mjs';
      export function editLocked() { const temp = 'scratch'; removePath(temp, { recursive: true, force: true }); }`;
    expect(await diagnostics(cleanup, file)).toEqual([]);
    expect(await diagnostics(cleanup.replace('removePath(temp', 'removePath("skills/active/sample"'), file))
      .toContainEqual(expect.objectContaining({ ruleId: skillDeleteRule }));
  });
});

describe('RISK-FS-SAFE boundaries of the local call-site check', () => {
  it.each([
    `import('node:fs').then(m => m.rmSync(folder));`,
    `import fs from 'node:fs'; fs.rmSync.call(fs, folder);`,
    `import fs from 'node:fs'; Reflect.apply(fs.rmSync, fs, [folder]);`,
    `import fs from 'node:fs'; function go(io) { io.rmSync(folder); } go(fs);`,
    `import fs from 'node:fs'; const io = { fs }; io.fs.rmSync(folder);`,
  ])('leaves indirect %s to the unchanged token scan', async expression => {
    const messages = await diagnostics(`const folder = 'folder';\n${expression}`, 'scripts/lib/lint-probe.mjs');
    expect(messages).toEqual([]);
  });

  it('does not interpret shell command strings or follow calls across modules', async () => {
    const shell = `import { execSync } from 'node:child_process'; execSync('rm -rf folder');`;
    const wrapper = `import { removeTree } from '../lib/probe-helper.mjs'; removeTree('skills/active/sample');`;
    expect(await diagnostics(shell, 'scripts/lib/lint-probe.mjs')).toEqual([]);
    expect(await diagnostics(wrapper, 'scripts/commands/probe.mjs')).toEqual([]);
  });
});

describe('RISK-FS-REEXPORT exporting an alias hides a filesystem call from its consumer', () => {
  const ruleId = 'pitbox/no-fs-reexport';

  it.each([
    ["export { removePath as wipe } from '../fs-safe.mjs';", 'scripts/lib/cli/probe-core.mjs'],
    ["export * from 'node:fs';", 'scripts/lib/cli/probe-core.mjs'],
    ["export { rmSync as zap, rm as cbrm } from 'node:fs';", 'scripts/commands/probe.mjs'],
    ["export { rm as drop } from 'node:fs/promises';", 'ui/server/utils/probe.mjs'],
    ["import { rm as remove } from 'fs/promises'; const drop = remove; export { drop };", 'plugins/pi/probe.js'],
    ["import { copyPath } from './fs-safe.mjs'; export const copy = copyPath;", 'scripts/lib/probe.mjs'],
    ["import { removeWithBackup } from './safe-delete.mjs'; export default removeWithBackup;", 'scripts/lib/probe.mjs'],
    ["export * as backups from './safe-delete.mjs';", 'scripts/lib/probe.mjs'],
    ["import fs from 'fs'; export const { copyFileSync: copy } = fs;", 'scripts/lib/probe.mjs'],
    ["import fs from 'fs'; export { drop }; const drop = fs.rmSync;", 'scripts/lib/probe.mjs'],
    ["import fs from 'fs'; export let drop; drop = fs.rmSync;", 'scripts/lib/probe.mjs'],
  ])('reports %s in %s', async (code, file) => {
    expect(await diagnostics(code, file)).toEqual([expect.objectContaining({ ruleId })]);
  });

  it('leaves unrelated modules and local non-mutating aliases alone', async () => {
    const code = `export { helper } from './other.mjs';
      import { readFileSync } from 'node:fs'; export const read = readFileSync;`;
    expect(await diagnostics(code, 'scripts/lib/probe.mjs')).toEqual([]);
  });
});
