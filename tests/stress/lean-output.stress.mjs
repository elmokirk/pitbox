import {expect,it} from 'vitest';
import {createScaleFixture} from '../fixtures/scale.mjs';
import {invoke,remoteSkill} from '../fixtures/lean-output.mjs';

it('keeps the CLI and MCP response within budget at 600 Skills',()=>{
  const f=createScaleFixture({blockedInbox:false});
  try{
    const brief=(args,budget)=>{
      const {status,stdout,stderr}=invoke(f,[...args,'--brief']);
      expect(status,stdout+stderr).toBe(0);
      expect(Buffer.byteLength(stdout),args.join(' ')).toBeLessThanOrEqual(budget);
      const body=JSON.parse(stdout);
      expect(body.ok).toBe(true);
      return body;
    };
    expect(brief(['status'],600).did).toContain('600');
    expect(brief(['search','scale','--k','600'],1500).did).toContain('scale-skill-');
    expect(brief(['doctor'],200).did).toBe('Health checks passed');
    const {args}=remoteSkill(f);
    const preview=brief(args,600);
    expect(brief([...args,'--yes','--expect',preview.plan_ref],400).did).toContain('claude-code');
    const [reply]=f.mcp([{method:'tools/call',params:{name:'registry_search',arguments:{query:'scale',k:50}}}]);
    expect(Buffer.byteLength(JSON.stringify(reply))).toBeLessThanOrEqual(2048);
    const search=JSON.parse(reply.result.content[0].text);
    expect(search.data.truncated).toBe(true);
    expect(search.data.results[0].name).toMatch(/^scale-skill-/);
  }finally{f.cleanup();}
},120000);
