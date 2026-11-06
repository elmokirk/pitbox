import {expect,it} from 'vitest';
import {proposalPaths,validateProposal} from '../scripts/lib/proposal-paths.mjs';

it.each([
  ...'<>:"|?*'.split('').map(char=>`docs/a${char}.md`),
  ...[0,1,9,31,127].map(code=>`docs/a${String.fromCharCode(code)}.md`),
  ...['CON','PRN','AUX','NUL',...Array.from({length:9},(_,i)=>`COM${i+1}`),...Array.from({length:9},(_,i)=>`LPT${i+1}`)].flatMap(name=>[name,`docs/${name.toLowerCase()}.md`]),
  'docs./readme.md','docs /readme.md','docs/readme.','docs/readme '
])('rejects unwritable proposal path %j and names it',bad=>{
  expect(()=>proposalPaths([{path:bad}])).toThrow(bad);
});

it.each([['docs','DOCS/readme.md'],['docs/readme.md','DOCS']])('rejects file/ancestor conflicts in either order: %j',(...paths)=>{
  expect(()=>proposalPaths(paths.map(path=>({path})))).toThrow(/docs/i);
});

it('accepts valid nested files and sibling prefixes',()=>{
  const paths=['SKILL.md','docs/readme.md','docs/nested/guide.md','docs-more'];
  expect(proposalPaths(paths.map(path=>({path})))).toEqual(paths);
});

it.each(['a:b.md','refs/aux.md','docs/CON.md'])('explains the Windows restriction for %s',bad=>{
  expect(()=>proposalPaths([{path:bad}])).toThrow('not writable on Windows (reserved name or invalid character)');
});

it('keeps traversal errors distinct from Windows filename errors',()=>{
  expect(()=>proposalPaths([{path:'../x.md'}])).toThrow('no traversal/absolute paths');
});

it.each(['','description: ""','description: "   "','description: 123','description: [notes]','description: {trigger: notes}','description: null'])('requires a non-empty string description: %s',field=>{
  expect(()=>validateProposal('sample',[{path:'SKILL.md',content:`---\nname: sample\n${field}\n---\n# Notes\n`}])).toThrow('description must be a non-empty string');
});

it('distinguishes bounded YAML syntax diagnostics from a name mismatch',()=>{
  expect(()=>validateProposal('sample',[{path:'SKILL.md',content:'---\nname: sample\ndescription: [broken\n---\n# Notes\n'}])).toThrow(/frontmatter.*description/s);
  expect(()=>validateProposal('sample',[{path:'SKILL.md',content:'---\nname: other\ndescription: Notes.\n---\n# Notes\n'}])).toThrow('name must match');
  let message='';
  try{validateProposal('sample',[{path:'SKILL.md',content:'---\nname: sample\ndescription: ['+'x'.repeat(2000)+'\n---\n'}]);}catch(error){message=error.message;}
  expect(message).toMatch(/frontmatter/);expect(message.length).toBeLessThanOrEqual(400);
});
