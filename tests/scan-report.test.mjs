import {expect,it} from 'vitest';
import os from 'node:os';
import {fileURLToPath} from 'node:url';
import {scanReport,scanDisplay,scanOptions,configureScanDisplay,cliScanDisplay,resetScanDisplay} from '../scripts/lib/scan-report.mjs';
const findings=['low','medium','high'].map((severity,i)=>({type:'scan-finding',skill:'sample',severity,rule:severity,file:'SKILL.md',line:i+1,excerpt:'example'}));
it('filters display only, counts hidden levels and separates sections',()=>{
 const before=structuredClone(findings),r=scanReport(findings,{});
 expect(r.lines.join('\n')).toContain('Medium: 1 hidden');
 expect(r.lines.join('\n')).toContain('\n\nHigh findings\n');
 expect(r.lines.join('\n')).not.toContain('FINDING medium');
 expect(r.suppressed).toEqual({medium:1,low:1});expect(findings).toEqual(before);
 expect(scanReport(findings,{severity:'medium'}).findings).toHaveLength(2);
 expect(scanReport(findings,{severity:'low'}).findings).toHaveLength(3);
});
it('validates options and sorts deterministically',()=>{
 expect(()=>scanOptions({severity:'other'})).toThrow('--severity');
 expect(()=>scanOptions({sort:'other'})).toThrow('--sort');
 expect(scanReport(findings,{severity:'low'}).findings.map(f=>f.severity)).toEqual(['high','medium','low']);
 expect(scanReport(findings,{severity:'low',sort:'path'}).findings.map(f=>f.line)).toEqual([1,2,3]);
});
it('plain output and NO_COLOR contain no escapes; excerpts occupy one line',()=>{
 expect(scanReport(findings,{}, {isTTY:false}).lines.join('\n')).not.toContain('\x1b');
 expect(scanReport(findings,{}, {isTTY:true,env:{NO_COLOR:''}}).lines.join('\n')).not.toContain('\x1b');
 expect(scanReport(findings,{}, {isTTY:true,env:{}}).lines.join('\n')).toContain('\x1b[31m');
});
it('JSON filters duplicate representations without mutating the receipt input',()=>{
 const source={warnings:findings,data:{scan:{findings,summary:{high:1,medium:1,low:1}}},plan:[{scan:{findings}}]};
 const displayed=scanDisplay(source,{});
 expect(displayed.suppressed).toEqual({medium:1,low:1});expect(displayed.severity_filter).toBe('high');
 expect(displayed.data.scan.findings).toHaveLength(1);expect(displayed.plan[0].scan.findings).toHaveLength(1);
 expect(source.data.scan.findings).toHaveLength(3);
 expect(scanDisplay(source,{severity:'low',sort:'path'}).data.scan.findings.map(f=>f.line)).toEqual([1,2,3]);
 expect(scanDisplay(source,{severity:'low',sort:'severity'}).data.scan.findings.map(f=>f.severity)).toEqual(['high','medium','low']);
});

it('resets display state between command invocations',()=>{
 configureScanDisplay({severity:'high'});
 expect(cliScanDisplay({findings}).findings).toHaveLength(1);
 resetScanDisplay();
 expect(cliScanDisplay({findings}).findings).toHaveLength(3);
});

it.each(['harness sync','pack export'])('configures nested scan route %s', async command => {
 const {execFileSync}=await import('node:child_process');
 const cli=fileURLToPath(new URL('../scripts/skillctl.mjs',import.meta.url));
 let output='';
 try{
   output=execFileSync(process.execPath,[cli,...command.split(' '),'--severity','invalid','--json'],
     {cwd:os.tmpdir(),encoding:'utf8',stdio:['ignore','pipe','pipe']});
 }catch(error){output=String(error.stdout)+String(error.stderr);}
 expect(output).toContain('--severity must be high|medium|low');
});
