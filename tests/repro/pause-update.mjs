import fs from 'node:fs';
import path from 'node:path';

// Pause at the first saved checkpoint, or after the second item has been announced.
if (process.argv[2] === (process.env.PITBOX_REPRO_PAUSE_COMMAND || 'update') && process.argv.includes('--yes')) {
  const {PITBOX_ROOT: root, PITBOX_REPRO_PAUSE: pause} = process.env;
  const dir = path.join(root, 'private/local/operations');
  const rename = fs.renameSync;
  let completed;
  fs.renameSync = function (from, to) {
    rename.call(this, from, to);
    if (path.dirname(to) !== dir || !to.endsWith('.json') || path.basename(to) === 'index.json' || fs.existsSync(pause)) return;
    const record = JSON.parse(fs.readFileSync(to, 'utf8'));
    if (record.done !== 1 || record.status !== 'running') return;
    if (process.env.PITBOX_REPRO_PAUSE_AT_CHECKPOINT !== '1') {
      if (completed === undefined) { completed = record.current_item; return; }
      if (completed === record.current_item) return;
    }
    fs.writeFileSync(pause, String(process.pid));
    const deadline = Date.now() + 90000;
    const wait = new Int32Array(new SharedArrayBuffer(4));
    while (!fs.existsSync(pause + '.resume') && Date.now() < deadline) Atomics.wait(wait, 0, 0, 25);
  };
}
