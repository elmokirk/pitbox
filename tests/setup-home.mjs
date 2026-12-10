// Every root test runs with a throwaway HOME so no test reads or writes the real one.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const home=fs.mkdtempSync(path.join(os.tmpdir(),'pitbox-test-home-'));
process.env.HOME=process.env.USERPROFILE=home;
// Hosted Linux runners set XDG_CONFIG_HOME; a shared config dir leaks a default-workspace pointer between workers.
process.env.XDG_CONFIG_HOME=path.join(home,'.config');
delete process.env.PITBOX_CONFIG_DIR;
