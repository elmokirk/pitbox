// E2E and stress runs keep the real HOME but must never write the user's default-workspace pointer.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.PITBOX_CONFIG_DIR=fs.mkdtempSync(path.join(os.tmpdir(),'pitbox-test-config-'));
