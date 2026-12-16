import fs from 'node:fs';
import path from 'node:path';
import {expect,it} from 'vitest';
import YAML from 'yaml';
import {stressFixture} from '../stress/fixture.mjs';

it('bulk edit 50 Skills, reuse workspace spelling and expose counts through CLI and MCP',()=>{
  const f=stressFixture({count:50});
  try{
    f.apply(['provenance','set','generated-0000','--labels','Design,cafe\u0301']);
    const labels=Object.fromEntries(Array.from({length:50},(_,i)=>[`generated-${String(i).padStart(4,'0')}`,['design','DESIGN','New tag','new TAG','CAFÉ']]));
    const file=path.join(fs.realpathSync(f.base),'tags with spaces.json');
    fs.writeFileSync(file,JSON.stringify(labels));
    const args=['provenance','set','--labels-map-file',file];
    const preview=f.run(args);
    const changes=preview.plan.filter(item=>item.type==='provenance');
    expect(changes).toHaveLength(50);
    for(const entry of changes)expect(entry.fields.labels).toEqual(['Design','New tag','café']);
    expect(f.run([...args,'--yes','--expect',preview.data.plan_ref]).data.updated).toBe(50);
    for(const name of Object.keys(labels))expect(YAML.parse(fs.readFileSync(path.join(f.root,'skills/active/meta',name,'skill.yaml'),'utf8')).provenance_meta.labels).toEqual(['Design','New tag','café']);
    const report=f.run(['registry','report']);
    const vocabulary=report.data.tag_vocabulary;
    expect(vocabulary).toHaveLength(3);
    for(const tag of vocabulary)expect(tag.count).toBe(50);
    const projection=JSON.parse(fs.readFileSync(path.join(f.root,'registry/install-status.json'),'utf8'));
    expect(projection.tag_vocabulary).toEqual(vocabulary);
    // MCP serves labels of reviewed Skills only (plan 0.1.1 review gate: scan known), and its vocabulary counts the
    // servable rows of the returned page, so the query asks for all 50 Skills.
    f.run(['scan','--all']);
    const [response]=f.mcp([{method:'tools/call',params:{name:'registry_status',arguments:{}}}]);
    const status=JSON.parse(response.result.content[0].text);
    expect(status.skills.filter(row=>row.servable!==false)).toHaveLength(50);
    expect(status.tag_vocabulary).toEqual(vocabulary);
  }finally{f.cleanup();}
});
