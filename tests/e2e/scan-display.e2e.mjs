import {it} from 'vitest';
import {scanJourney} from '../fixtures/scan-display.mjs';
it('read high findings, expand details, preserve receipts and block strict scans',()=>scanJourney());
