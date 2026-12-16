import path from 'node:path';

function binding(source, node) {
  for (let scope = source.getScope(node); scope; scope = scope.upper) {
    const variable = scope.set.get(node.name);
    if (variable) return variable;
  }
}

function memberKey(key, computed, source) {
  if (!computed && key.type === 'Identifier') return key.name;
  if (key.type === 'Literal' && typeof key.value === 'string') return key.value;
  if (key.type === 'Identifier' && source) {
    const def = binding(source, key)?.defs.at(0);
    if (def?.parent?.kind === 'const' && def.node.id.type === 'Identifier' && typeof def.node.init?.value === 'string') {
      return def.node.init.value;
    }
  }
}

function moduleName(id, filename) {
  if (typeof id !== 'string') return;
  const builtin = id.replace(/^node:/, '');
  if (['fs', 'module', 'process'].includes(builtin)) return builtin;
  if (builtin === 'fs/promises') return 'fs.promises';
  if (!id.startsWith('.')) return;
  const resolved = path.resolve(path.dirname(filename), id).replaceAll('\\', '/');
  return resolved.match(/\/scripts\/lib\/(fs-safe|safe-delete)\.mjs$/)?.[1];
}

function destructuredKeys(pattern, name) {
  if (pattern.type === 'Identifier' && pattern.name === name) return [];
  if (pattern.type !== 'ObjectPattern') return;
  for (const prop of pattern.properties) {
    if (prop.type !== 'Property') continue;
    const key = memberKey(prop.key, prop.computed);
    const tail = destructuredKeys(prop.value, name);
    if (key && tail) return [key, ...tail];
  }
}

const moduleLoaders = new Set(['require', 'process.getBuiltinModule', 'globalThis.process.getBuiltinModule']);
const globalNames = new Set(['require', 'process', 'globalThis']);

function resolveApi(context, node, seen = new Set()) {
  if (!node || seen.has(node)) return;
  const { sourceCode: source, physicalFilename: filename } = context;
  seen.add(node);
  switch (node.type) {
    case 'ChainExpression': return resolveApi(context, node.expression, seen);
    case 'AwaitExpression': return resolveApi(context, node.argument, seen);
    case 'ImportExpression': return moduleName(node.source.value, filename);
    case 'CallExpression': {
      const loader = resolveApi(context, node.callee, seen);
      if (loader === 'module.createRequire') return 'require';
      if (moduleLoaders.has(loader)) return moduleName(node.arguments[0]?.value, filename);
      return;
    }
    case 'MemberExpression': {
      const base = resolveApi(context, node.object, seen);
      const key = memberKey(node.property, node.computed, source);
      if (base && key) return `${base}.${key}`;
      return;
    }
    case 'Identifier': {
      const variable = binding(source, node);
      const def = variable?.defs.at(0);
      if (!def && globalNames.has(node.name)) return node.name;
      if (def?.type === 'ImportBinding') {
        const base = moduleName(def.parent.source.value, filename);
        if (!base) return;
        const name = def.node.imported && memberKey(def.node.imported, false);
        return name && name !== 'default' ? `${base}.${name}` : base;
      }
      if (def?.type !== 'Variable') return;
      const write = variable.references.findLast(ref => ref.isWrite() && ref.identifier.range[0] <= node.range[0]);
      const keys = write && (write.init ? destructuredKeys(def.node.id, node.name) : []);
      const base = write && resolveApi(context, write.writeExpr, seen);
      if (base && keys) return [base, ...keys].join('.');
    }
  }
}

function hasRecursiveOption(source, node, seen = new Set()) {
  if (!node || node.type === 'Literal' && node.value == null) return false;
  if (node.type === 'FunctionExpression' || node.type === 'ArrowFunctionExpression') return false;
  if (seen.has(node)) return true;
  seen.add(node);
  if (node.type === 'Identifier') {
    const def = binding(source, node)?.defs.at(0);
    if (def?.type === 'FunctionName') return false;
    if (def?.type === 'Variable' && def.parent.kind === 'const' && def.node.id.type === 'Identifier') {
      return hasRecursiveOption(source, def.node.init, seen);
    }
  }
  if (node.type !== 'ObjectExpression') return true;
  return node.properties.some(prop => {
    if (prop.type === 'SpreadElement') return hasRecursiveOption(source, prop.argument, seen);
    const key = memberKey(prop.key, prop.computed, source);
    return key === undefined || key === 'recursive';
  });
}

const filesystemCalls = new Set(['fs.rm', 'fs.rmSync', 'fs.cp', 'fs.cpSync', 'fs.promises.rm', 'fs.promises.cp']);
const rmdirCalls = new Set(['fs.rmdir', 'fs.rmdirSync', 'fs.promises.rmdir']);
const deleteCalls = new Set([
  'fs.rm', 'fs.rmSync', 'fs.rmdir', 'fs.rmdirSync', 'fs.unlink', 'fs.unlinkSync',
  'fs.promises.rm', 'fs.promises.rmdir', 'fs.promises.unlink', 'fs-safe.removePath', 'fs-safe.fsSafeHooks.removePath',
]);

const filesystemModules = new Set(['fs', 'fs.promises', 'fs-safe', 'safe-delete']);
const blockedExports = new Set([
  ...filesystemModules, ...filesystemCalls, ...rmdirCalls, ...deleteCalls,
  'fs.copyFile', 'fs.copyFileSync', 'fs.promises.copyFile',
  'fs-safe.copyPath', 'fs-safe.fsSafeHooks', 'fs-safe.fsSafeHooks.copyPath',
  'safe-delete.saveBackup', 'safe-delete.clearDeleteIntents', 'safe-delete.deleteSaved',
  'safe-delete.discardBackup', 'safe-delete.removeWithBackup',
]);

const noFilesystemReexport = {
  meta: {
    type: 'problem', schema: [],
    messages: { unsafe: 'Import filesystem helpers at the call site. Do not re-export filesystem modules or mutating aliases.' },
  },
  create(context) {
    const report = node => context.report({ node, messageId: 'unsafe' });
    const isFilesystemModule = source => filesystemModules.has(moduleName(source.value, context.physicalFilename));
    const exportsMutation = node => blockedExports.has(resolveApi(context, node));
    // Named exports are live bindings, including writes that appear after the export.
    const exportsLiveMutation = node => exportsMutation(node) || binding(context.sourceCode, node)?.references
      .some(ref => ref.isWrite() && exportsMutation(ref.identifier));
    return {
      ExportAllDeclaration(node) {
        if (isFilesystemModule(node.source)) report(node);
      },
      ExportNamedDeclaration(node) {
        if (node.source) {
          if (isFilesystemModule(node.source)) report(node);
        } else if (node.declaration) {
          for (const variable of context.sourceCode.getDeclaredVariables(node.declaration)) {
            for (const id of variable.identifiers.filter(exportsLiveMutation)) report(id);
          }
        } else {
          for (const specifier of node.specifiers) {
            if (exportsLiveMutation(specifier.local)) report(specifier);
          }
        }
      },
      ExportDefaultDeclaration(node) {
        if (exportsMutation(node.declaration)) report(node);
      },
    };
  },
};

// Approved targets are scoped to a file, function, API and target. New deletes require a backup or review here.
const cleanupTargets = {
  // Dispose of extracted and normalized adoption scratch copies.
  'adopt.mjs': { cleanupAdoption: ['dir'] },
  // Dispose of the edit candidate kept outside the live Skill folder.
  'edit.mjs': { editLocked: ['temp'] },
  // Discard the temporary export and remove only an empty output folder before publishing it.
  'export.mjs': { exportProductCommand: ['temp', 'fs.rmdirSync:target'] },
  // Dispose of temporary intake snapshots and normalized candidates. A failed stage removes only the folders this run
  // created: the callers hold the workspace lock and checked that the Inbox and Active destinations were absent.
  'ingest.mjs': {
    cleanupTempDir: ['dir'], ingestFromCommand: ['workDir'], normalizedCandidate: ['temp'], stageAcceptedUnit: ['temp'],
    stageUnit: ['dest'], stageUnits: ['dir'],
  },
  // Clean the adoption preview and seed preparation copies. A failed init removes only the names it writes, in a
  // folder that was empty when the apply started.
  'init.mjs': {
    previewInitAdoption: ['temp'], writeWorkspace: ['prepared'], discardFailedInit: ['path.join(target,name)', 'fs.rmdirSync:target'],
  },
  // Retire temporary provenance metadata only when rollback no longer needs it.
  'lifecycle.mjs': { provenanceSet: ['backupDirectory'] },
  // Apply the export diff to files in the derived publication cache.
  'pack-publish.mjs': { packPublishCommand: ['path.join(dir,file)'] },
  // Discard fresh staging and swap scratch whose replaced project copy has a verified backup, and staging copies of
  // workspace bytes left by an interrupted run. Interrupted swap folders are named for review, not deleted.
  'project.mjs': { writeCopy: ['staging', 'swaps'], sweepLeftovers: ['dir'] },
  // Dispose of proposal preparation and approval preview copies.
  'requests.mjs': {
    prepareProposal: ['normalized', 'temp'], readApprovalScan: ['prepared.temp'], writeRequestDecision: ['prepared.temp'],
  },
  // Discard the temporary restore copy if it remains after the operation.
  'restore.mjs': { putBack: ['ready'] },
  // Discard incomplete snapshot output and temporary clones, then remove their empty parent.
  'update.mjs': { snapshotUnit: ['dest'], updateAllCommand: ['cloneDirectory', 'fs.rmdirSync:tempRoot'] },
};

const libraryCleanupTargets = {
  // Expire only derived add-plan cache entries and clean up a failed claim's scratch directory.
  'add-cache.mjs': { 'addCache.prune': ['file'], 'addCache.take': ['claimed'] },
  // Remove short-lived confirmation tokens after consumption or expiry.
  'actor.mjs': { 'issueConfirmation.dispose': ['fs.unlinkSync:file'], sweepConfirmations: ['fs.unlinkSync:file'],
    readInherited: ['fs.unlinkSync:tokenFile(root,token)'] },
  // Recover journaled swaps and retire transient write, lock and recovery metadata.
  'concurrency.mjs': {
    recoverSwap: ['workspace', 'workspaceSwapFile(root)'], atomicWriteFile: ['tmp'],
    acquireLock: ['lockFile', 'recovery'], 'createLock.release': ['lockFile'],
  },
  // Remove a staged agent connection config if it could not be published.
  'connect.mjs': { replaceConfig: ['temporary'] },
  // Remove the swap scratch tree after commit or rollback, retaining the aside if restoration failed.
  'directory-swap.mjs': { replaceDirectoryFromCopy: ['workspace'] },
  // Dispose of Git's private index and scratch tree after a history operation or doctor's check of the last commit.
  'history.mjs': { commitWrite: ['scratch'], lastCommitErrors: ['scratch'] },
  'install-source.mjs': {
    recoverSnapshot: ['snapshot', 'transaction'], // Recover or discard unreferenced derived snapshots and their journal.
    withInstallSnapshot: ['backup'], // Drop the former derived snapshot after the installer confirms the new source.
    removeInstallerCopy: ['origin'], // Called after uninstall backup or to roll back a new failed install.
    discardFailedInstall: ['origin', 'snapshot'], // Remove a new failed installation and its unreferenced source.
    uninstallLockedTarget: ['origin', 'snapshot'], // Remove the verified-backed copy and prune its unreferenced source.
  },
  // Remove the npm invocation's temporary working directory on exit.
  'node-cli.mjs': { controlledNpmDirectory: ['npmDirectory'] },
  // Retire operation receipts and cancellation markers.
  'operations.mjs': {
    pruneOperations: ["path.join(dir,entry.id+'.json')", 'cancellationFile(root,entry.id)'],
    requestOperationCancel: ['file'], finishOperation: ['cancellationFile(active.root,record.id)'],
  },
  // Clear a derived managed Pack export or a backed external replacement, and clean its staging directory.
  'pack-export.mjs': { writePackExport: ['target', 'fs.rmdirSync:target', 'temporary'] },
  'target-install.mjs': {
    backupInstall: ['fs.rmdirSync:backup', 'destination', 'backup'], // Verify the copy before cross-device origin removal.
    backupCopy: ['backup'], // Discard incomplete backup output while its source is intact.
    swapInstalledDirectory: ['stagingRoot'], restoreInstall: ['staging'], nativeInstall: ['staging'], // Dispose of scratch.
    pruneInstallBackups: ['entry.dir'], // Apply the retention policy to expired agent backups only.
  },
};

function functionName(node) {
  if (!/Function/.test(node.type)) return;
  return node.id?.name ?? node.parent.id?.name ?? node.parent.key?.name;
}

function isCleanup(context, node, api) {
  if (!node.arguments.length) return false;
  const file = context.physicalFilename.replaceAll('\\', '/');
  const [, area, name] = file.match(/\/scripts\/(commands|lib)\/([^/]+)$/) ?? [];
  const entries = area === 'lib' ? libraryCleanupTargets : cleanupTargets;
  const owner = context.sourceCode.getAncestors(node).map(functionName).filter(Boolean).join('.');
  const target = context.sourceCode.getText(node.arguments[0]);
  const entry = api === 'fs-safe.removePath' ? target : `${api}:${target}`;
  return entries[name]?.[owner]?.includes?.(entry);
}

function rule(message, violates) {
  return {
    meta: { type: 'problem', schema: [], messages: { unsafe: message } },
    create(context) {
      return {
        CallExpression(node) {
          const api = resolveApi(context, node.callee);
          if (api && violates(context, node, api)) context.report({ node, messageId: 'unsafe' });
        },
      };
    },
  };
}

export const rules = {
  'no-fs-reexport': noFilesystemReexport,
  'use-fs-safe': rule('Use scripts/lib/fs-safe.mjs for verified copies and deletes.', ({ sourceCode }, node, api) =>
    filesystemCalls.has(api) || rmdirCalls.has(api) && hasRecursiveOption(sourceCode, node.arguments[1])),
  'use-safe-delete': rule('Delete Skill data through scripts/lib/safe-delete.mjs.', (context, node, api) =>
    deleteCalls.has(api) && !isCleanup(context, node, api)),
};
