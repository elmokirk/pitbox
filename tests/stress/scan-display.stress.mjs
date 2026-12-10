import {it,expect} from 'vitest';
import {performance} from 'node:perf_hooks';
import {scanJourney} from '../fixtures/scan-display.mjs';
it('scan-display-400: mixed findings stay grouped with explicit suppression',()=>{
 const start=performance.now();const output=scanJourney(400),elapsed=performance.now()-start;
 expect(output.match(/^FINDING high /gm)).toHaveLength(2);
 expect(output).toContain('397 more High findings.');
 if(elapsed>60000){if(process.env.PITBOX_STRESS_ENFORCE==='1')throw new Error('scan-display-400 exceeds 60000ms');console.warn(`scan-display-400 budget warning: ${Math.round(elapsed)}ms > 60000ms`);}
},180000);
