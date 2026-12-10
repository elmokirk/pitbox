import {cancelPausedUpdate} from '../fixtures/paused-update.mjs';
import fs from 'node:fs';
import path from 'node:path';
import {expect,it} from 'vitest';
import {createScaleFixture} from '../fixtures/scale.mjs';

it('selects Active and Off upstreams and reviews a clean Inbox lane at scale',()=>{
  const fixture=createScaleFixture();
  try{
    const off=path.join(fixture.updateSkills[1].dir,'skill.yaml');
    fs.appendFileSync(off,'enabled: false\n');
    const scope=fixture.run(['update','--all']);
    expect(scope.plan.map(step=>step.target).sort()).toEqual(fixture.updateSkills.map(item=>item.name).sort());
    expect(scope.data.inbox_excluded).toBe(1);
    expect(scope.plan.map(step=>step.target)).not.toContain(fixture.inboxUpstream.name);
    const preview=fixture.run(['activate','--clean-inbox']);
    expect(preview.data).toMatchObject({eligible:310,blocked:10});
    expect(preview.data.items.every(item=>item.error.code==='scan-high')).toBe(true);
    const result=fixture.run(['activate','--clean-inbox','--yes','--expect',preview.data.plan_ref],{timeout:240000});
    expect(result.data.items.filter(item=>item.status==='succeeded')).toHaveLength(310);
    expect(result.data.items.filter(item=>item.status==='skipped')).toHaveLength(10);
    const last=fixture.run(['status']).data.last_operation;
    expect(last).toMatchObject({kind:'activate',status:'succeeded',done:310,total:310,receipt:result.data.run_id});
    expect(fs.readdirSync(path.join(fixture.root,'skills/inbox/meta'))).toHaveLength(10);
    // Exercise status recovery from the persisted operation, with its receipt still available.
    const file=path.join(fixture.root,'private/local/operations',last.id+'.json');
    fs.writeFileSync(file,JSON.stringify({...JSON.parse(fs.readFileSync(file,'utf8')),status:'partial'}));
    expect(fixture.run(['status']).data.last_operation.recovery_command).toBe('pitbox activate --clean-inbox');
  }finally{fixture.cleanup();}
},300000);

it('cancels the reviewed update before its second item',async()=>{
  const fixture=createScaleFixture();
  try{await cancelPausedUpdate(fixture);}
  finally{fixture.cleanup();}
},180000);
