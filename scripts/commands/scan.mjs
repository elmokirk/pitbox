// A scan changes only its local hash receipt; it never installs, executes or fetches a Skill.
import {fail,records,report,skill} from '../lib/cli/core.mjs';
import {countOf} from '../lib/skill-name.mjs';
import {inspectSkill,recordScans,scanBlocked,scanFields,scanReview} from '../lib/scan-state.mjs';

export function scanCommand(name,opts){
  if((!name&&!opts.all)||(name&&opts.all)||opts.yes)fail('Usage: pitbox scan <skill|--all> [--strict|--no-strict] [--json]');
  const rs=records(),chosen=opts.all?rs.filter(record=>record.manifest?.name):[skill(name,rs)];
  const units=[],errors=[],limited=new Set();
  for(const record of chosen){
    try{
      if(record.loadError)throw Object.assign(new Error(record.loadError.message),record.loadError);
      units.push(inspectSkill(record.dir,record.manifest.name));
    }
    catch(error){
      if(error.code!=='scan-limit')throw error;
      limited.add(record.manifest.name);
      errors.push({code:'scan-limit',message:`${error.message}; split this Skill, then rerun pitbox scan ${record.manifest.name}`});
    }
  }
  const review=scanReview(units,opts),plan=units.map(unit=>({type:'scan',target:unit.name,...scanFields(unit)}));
  if(review.errors.length&&scanBlocked('scan',opts,{...review,errors:[...errors,...review.errors]},plan))return;
  if(units.length||opts.all)recordScans(units,{pruneTo:opts.all?new Set(chosen.map(record=>record.manifest.name).filter(name=>!limited.has(name))):null});
  // PASS only means clean: with high findings the hashes are still recorded (a non-strict scan clears a stale
  // receipt), but the owner is told the finding count; only --strict fails, recording nothing.
  const high=units.reduce((count,unit)=>count+unit.scan.summary.high,0),needsReview=`${countOf(high,'High finding')} ${high===1?'needs':'need'} review`;
  const summary=errors.length?`RECORDED ${units.length} hash(es); ${errors.length} Skill(s) exceeded scan limits${high?`; ${needsReview}`:''}`:high?`RECORDED ${units.length} hash(es); ${needsReview}`:`PASS recorded ${units.length} scan hash(es).`;
  report(opts,{command:'scan',errors,warnings:[...review.warnings,...(!opts.all?rs.filter(record=>record.loadError).map(record=>({type:'scan-limit',message:record.loadError.message})):[])],data:{skills:units.map(unit=>({name:unit.name,...scanFields(unit)})),recorded:units.length}},[...review.lines,...errors.map(error=>`ERROR ${error.message}`),summary+(name?` Skill: ${name}.`:'')]);
  if(errors.length)process.exitCode=1;
}
