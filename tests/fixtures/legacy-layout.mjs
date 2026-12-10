import { mkdirSync } from 'node:fs';
import path from 'node:path';

export function createLegacyLayout(root) {
  mkdirSync(path.join(root, 'skills/in-progress/inbox'), {recursive: true});
}
