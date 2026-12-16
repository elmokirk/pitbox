// Gives fixture Skills a real reviewed state through the product's own scan path (plan 0.1.1 review gate):
// the same receipt `pitbox scan` records, computed on the bytes on disk now. Call it after the fixture is final.
import path from 'node:path';
import {inspectSkill,recordScans} from '../../scripts/lib/scan-state.mjs';
import {loadWorkspace} from '../../scripts/lib/workspace.mjs';

export function recordReviewed(root,names){
  const records=loadWorkspace(root,
    {withBundleHashes:false}).filter(record=>record.manifest?.name&&(!names||names.includes(record.manifest.name)));
  recordScans(records.map(record=>inspectSkill(path.resolve(record.dir),record.manifest.name)),{workspaceRoot:root});
  return records.map(record=>record.manifest.name);
}
