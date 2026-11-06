import fs from 'node:fs';
import path from 'node:path';
import {expect,it} from 'vitest';
import {stressFixture} from '../stress/fixture.mjs';

it('linked Pi folder is one copy, refuses writes and explains the doctor fix',()=>{
  const f=stressFixture({count:1});
  try{
    const agents=f.targets.find(t=>t.id==='agents'),pi=f.targets.find(t=>t.id==='pi');
    fs.rmdirSync(pi.destination);
    fs.symlinkSync(agents.destination,pi.destination,'junction');
    const name='generated-0000';
    fs.cpSync(path.join(f.root,'skills/active/meta',name),path.join(agents.destination,name),{recursive:true});
    const audit=f.run(['harness','audit']).data;
    expect(audit.install_targets.find(t=>t.id==='pi').linked_to).toBe('agents');
    const row=audit.skills.find(s=>s.name===name);
    expect(row.targets.pi).toMatchObject({state:'linked',kind:'linked',linked_to:'agents'});
    expect(row.targets.agents.state).toBe('in_sync');
    for(const args of [['deactivate',name,'--harness','pi'],['sync',name,'--target','pi'],['sync',name,'--target','pi','--replace-divergent','--require-plan'],['sync-all','--skills',name,'--target','pi'],['deactivate-selected','--skills',name,'--harness','pi'],['adopt','--path',path.join(pi.destination,name)]]){
      expect(()=>f.run(args),args.join(' ')).toThrow('is the same folder as');
      expect(fs.existsSync(path.join(agents.destination,name,'SKILL.md'))).toBe(true);
    }
    const doctor=f.run(['doctor']).data;
    expect(doctor.checks.find(c=>c.id==='target:pi')).toMatchObject({status:'warn',message:expect.stringContaining('same folder'),hint:expect.stringContaining('rmdir')});
    const replies=f.mcp([{method:'initialize'},{method:'tools/call',params:{name:'drift_report'}}]);
    const snapshot=JSON.parse(replies[1].result.content[0].text);
    expect(snapshot.skills.find(s=>s.name===name).targets.pi.linked_to).toBe('agents');
    f.apply(['deactivate',name,'--harness','agents']);
    expect(fs.existsSync(path.join(agents.destination,name))).toBe(false);
    expect(fs.lstatSync(pi.destination).isSymbolicLink()).toBe(true);
  }finally{f.cleanup();}
});

it.each(['claude-code','cursor'])('links to %s, including a linked parent, are not separate targets',otherId=>{
  const f=stressFixture();
  try{
    const pi=f.targets.find(t=>t.id==='pi'),other=f.targets.find(t=>t.id===otherId);
    fs.rmdirSync(pi.destination);
    fs.symlinkSync(other.destination,pi.destination,'junction');
    const audit=f.run(['harness','audit']).data;
    expect(audit.install_targets.find(t=>t.id==='pi').linked_to).toBe(otherId);
    expect(audit.skills.every(row=>row.targets.pi.kind==='linked')).toBe(true);
  }finally{f.cleanup();}
});

it('detects a linked parent and a junction into a target subfolder',()=>{
  const f=stressFixture();
  try{
    const pi=f.targets.find(t=>t.id==='pi'),agents=f.targets.find(t=>t.id==='agents');
    fs.rmdirSync(pi.destination);
    fs.rmdirSync(path.dirname(pi.destination));
    fs.symlinkSync(path.dirname(agents.destination),path.dirname(pi.destination),'junction');
    expect(f.run(['harness','audit']).data.install_targets.find(t=>t.id==='pi').linked_to).toBe('agents');
    // Unlink only the fixture junction, never its shared destination.
    fs.unlinkSync(path.dirname(pi.destination));
    fs.mkdirSync(path.dirname(pi.destination));
    const nested=path.join(agents.destination,'nested');fs.mkdirSync(nested);
    fs.symlinkSync(nested,pi.destination,'junction');
    expect(f.run(['harness','audit']).data.install_targets.find(t=>t.id==='pi').linked_to).toBe('agents');
  }finally{f.cleanup();}
});
