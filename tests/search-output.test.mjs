import {afterEach,expect,it,vi} from 'vitest';
const mocks=vi.hoisted(()=>({records:[],installed:[]}));
vi.mock('../scripts/lib/cli/core.mjs',()=>({
  root:'.',fail:vi.fn(),records:()=>mocks.records,opsAppend:vi.fn(),report:vi.fn(),
  parseSkillLoose:()=>({frontmatter:{description:'Example skill'}}),readPreview:rows=>rows
}));
vi.mock('../scripts/lib/workspace.mjs',()=>({loadWorkspace:()=>mocks.records}));
vi.mock('../scripts/lib/harness-paths.mjs',()=>({scanHarnessSkills:()=>mocks.installed}));
import {searchCommand,triggerAuditCommand} from '../scripts/commands/audits.mjs';
afterEach(()=>vi.restoreAllMocks());
it.each([false,true])('prints unique installed names and a standalone tip with governed matches=%s',matches=>{
  mocks.records=matches?[{manifest:{name:'example-governed',version:'1.0.0',lifecycle:'active'}}]:[];
  mocks.installed=[{name:'example-installed',harnesses:['agents']},{name:'example-installed',harnesses:['claude-code']}];
  const log=vi.spyOn(console,'log').mockImplementation(()=>{});
  searchCommand(['example'],{});
  const output=log.mock.calls.map(([line])=>line).join('\n');
  const tail='Installed but not governed: example-installed.\nTIP: Run pitbox adopt <name> to add to the registry.';
  if(matches)expect(output.slice(output.indexOf('\nInstalled')+1)).toBe(tail);
  else expect(output).toBe(tail);
  expect(output).not.toContain('\u001b');
});
it('separates no-match and trigger suggestions from results',()=>{
  mocks.records=[];mocks.installed=[];
  const log=vi.spyOn(console,'log').mockImplementation(()=>{});
  searchCommand(['unknown'],{});
  expect(log.mock.calls).toEqual([['No matches.'],['TIP: Try --all for staged skills or check pitbox harness audit for installed skills.']]);
  mocks.records=[{manifest:{name:'example-skill',lifecycle:'active'},skillText:'---\nname: example-skill\ndescription: Example skill\n---\n'}];
  log.mockClear();
  triggerAuditCommand('',{});
  expect(log.mock.calls.slice(-2)).toEqual([['\n0 rewrite suggestion(s).'],['TIP: Run with --json for structured suggestions[] / --fail-on-conflicts for CI mode.']]);
});
