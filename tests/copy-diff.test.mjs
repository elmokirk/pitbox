import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {describe,it,expect} from 'vitest';
import {compareSides,inMemorySide,directorySide,unifiedHunks,DIFF_OUTPUT_LIMIT} from '../scripts/lib/copy-diff.mjs';

const side=files=>inMemorySide(Object.entries(files).map(([name,text])=>[name,Buffer.from(text)]));
describe('bounded copy diff',()=>{
  it('counts added, removed, changed and binary files with unified context and null proposal mtimes',()=>{
    const diff=compareSides(side({'a.txt':'old\n','removed.txt':'gone\n','same.txt':'same\n','image.bin':'\0a'}),side({'a.txt':'new\n','added.txt':'new\n','same.txt':'same\n','image.bin':'\0b'}));
    expect(diff.counts).toEqual({added:1,removed:1,changed:2,same:1});
    expect(diff.total_changed_lines).toBe(4);
    expect(diff.files.find(f=>f.path==='added.txt')).toMatchObject({lines_added:1,lines_removed:0,mtime_compared:null,hunks:['@@ -0,0 +1,1 @@\n+new']});
    expect(diff.files.find(f=>f.path==='removed.txt')).toMatchObject({lines_added:0,lines_removed:1});
    expect(diff.files.find(f=>f.binary).hunks).toBeUndefined();
    expect(unifiedHunks('first\nold\nlast\n','first\nnew\nlast\n').hunks).toEqual(['@@ -1,3 +1,3 @@\n first\n-old\n+new\n last']);
  });
  it('ignores line-ending-only text changes and marks their note',()=>{
    const diff=compareSides(side({'SKILL.md':'first\nlast\n'}),side({'SKILL.md':'first\r\nlast\r\n'}));
    expect(diff.counts).toEqual({added:0,removed:0,changed:0,same:1});
    expect(diff.total_changed_lines).toBe(0);
    expect(diff.files[0]).toMatchObject({status:'same',line_endings_differ:true,lines_added:0,lines_removed:0});
  });
  it('ignores CRLF-only changes above the text preview limit',()=>{
    const root=fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(),'copy-diff-')));
    try{
      for(const dir of ['a','b'])fs.mkdirSync(path.join(root,dir));
      fs.writeFileSync(path.join(root,'a','SKILL.md'),'text\n'.repeat(60000));
      fs.writeFileSync(path.join(root,'b','SKILL.md'),'text\r\n'.repeat(60000));
      const diff=compareSides(directorySide(path.join(root,'a')),directorySide(path.join(root,'b')));
      expect(diff.files[0]).toMatchObject({status:'same',line_endings_differ:true});
      expect(diff.counts.changed).toBe(0);
    }finally{fs.rmSync(root,{recursive:true,force:true});}
  });
  it('bounds the entire serialized comparison in UTF-8 bytes and reports omitted hunks',()=>{
    const old={},next={};
    for(let i=0;i<30;i++){old[`file-${i}`]='x'.repeat(10000)+'\n';next[`file-${i}`]='漢'.repeat(10000)+'\n';}
    const diff=compareSides(side(old),side(next));
    expect(Buffer.byteLength(JSON.stringify(diff))).toBeLessThan(DIFF_OUTPUT_LIMIT-4096);
    expect(diff.hunks_omitted).toBe(true);
    expect(diff.files).toHaveLength(30);
  });
  it('limits each text file to 400 hunk lines while preserving change counts',()=>{
    const diff=compareSides(side({'a':'old\n'.repeat(500)}),side({'a':'new\n'.repeat(500)}));
    expect(diff.files[0].hunks.join('\n').split('\n').length).toBeLessThanOrEqual(400);
    expect(diff.files[0]).toMatchObject({lines_added:500,lines_removed:500,hunks_truncated:true});
  });
});

it('summarizes long replacements linearly without hunks',()=>{
 const a=inMemorySide(new Map([['long.md',Buffer.from('old\n'.repeat(20000))]]));
 const b=inMemorySide(new Map([['long.md',Buffer.from('new\n'.repeat(20000))]]));
 const result=compareSides(a,b,{summaryOnly:true,maxHunkLines:0});
 expect(result.files[0]).toMatchObject({status:'changed',lines_added:20000,lines_removed:20000});
});
