import {it} from 'vitest';
import {scanJourney} from './fixtures/scan-display.mjs';
it('scan display filters preserve full scan hashes and strict gates across command previews',()=>scanJourney());
