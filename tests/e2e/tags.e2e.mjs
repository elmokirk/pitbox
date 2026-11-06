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
    const preview=f.run(['provenance','set','--labels-map',JSON.stringify(labels)]);
    const changes=preview.plan.filter(item=>item.type==='provenance');
    expect(changes).toHaveLength(50);
    for(const entry of changes)expect(entry.fields.labels).toEqual(['Design','New tag','café']);
    f.apply(['provenance','set','--labels-map',JSON.stringify(labels)]);
    for(const name of Object.keys(labels))expect(YAML.parse(fs.readFileSync(path.join(f.root,'skills/active/meta',name,'skill.yaml'),'utf8')).provenance_meta.labels).toEqual(['Design','New tag','café']);
    const report=f.run(['registry','report']);
    const vocabulary=report.data.tag_vocabulary;
    expect(vocabulary).toHaveLength(3);
    for(const tag of vocabulary)expect(tag.count).toBe(50);
    const projection=JSON.parse(fs.readFileSync(path.join(f.root,'registry/install-status.json'),'utf8'));
    expect(projection.tag_vocabulary).toEqual(vocabulary);
    const [response]=f.mcp([{method:'tools/call',params:{name:'registry_status',arguments:{name:'generated-0000'}}}]);
    const status=JSON.parse(response.result.content[0].text);
    expect(status.total).toBe(1);
    expect(status.tag_vocabulary).toEqual(vocabulary);
  }finally{f.cleanup();}
});
