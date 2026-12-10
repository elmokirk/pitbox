// The link guards check every ancestor of a path. macOS serves os.tmpdir() through the /var -> /private/var
// symlink, so every temporary candidate would look linked. Resolve the temp root once, for this process and
// its children, so only links Pitbox did not expect are refused.
import fs from 'node:fs';
import os from 'node:os';

try{
  const real=fs.realpathSync.native(os.tmpdir());
  for(const key of process.platform==='win32'?['TEMP','TMP']:['TMPDIR'])process.env[key]=real;
}catch{/* a missing temp root fails later with its own error */}
