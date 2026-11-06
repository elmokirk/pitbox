import {it,expect} from 'vitest';
import {textPlanLines} from '../scripts/lib/cli/core.mjs';

it('caps each sync batch at 20 named Skills and counts the rest',()=>{
  const assessments=Array.from({length:25},(_,i)=>({name:'example-'+i,action:i?'install':'already-installed'}));
  const lines=textPlanLines({plan:[{type:'sync-batch',target:'pi',skills:assessments.map(item=>item.name),assessments}],data:{plan_ref:'a'.repeat(64)}});
  expect(lines.join('\n')).toContain('example-0 (already-installed)');
  expect(lines.join('\n')).toContain('example-19 (install), and 5 more');
  expect(lines.join('\n')).not.toContain('example-20');
});
it('omits apply guidance for nested skip-only batches and after --yes',()=>{
  const preview={plan:[{type:'sync-batch',target:'pi',assessments:[{name:'example',action:'skip',reason:'Review the changed copy.'}]}],data:{plan_ref:'a'.repeat(64)}};
  expect(textPlanLines(preview).join('\n')).toContain('SKIP example -> pi: Review the changed copy.');
  expect(textPlanLines(preview).some(line=>line.startsWith('Next:'))).toBe(false);
  expect(textPlanLines({...preview,plan:[{type:'install',target:'example'}]},[],{applied:true}).some(line=>line.startsWith('Next:'))).toBe(false);
});
