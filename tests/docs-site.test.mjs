import {describe,it,expect} from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const site=path.join(root,'docs','site');
function pages(dir){return fs.readdirSync(dir,{withFileTypes:true}).flatMap(e=>e.isDirectory()?pages(path.join(dir,e.name)):e.name.endsWith('.md')?[path.join(dir,e.name)]:[]);}

describe('published site navigation',()=>{
  it('documents the MCP status contract and live read behavior',()=>{
    const text=fs.readFileSync(path.join(site,'reference/mcp-tools.md'),'utf8');
    const server=fs.readFileSync(path.join(root,'scripts/mcp-server.mjs'),'utf8');
    const statuses=server.match(/if\(!\[([^\]]+)\]\.includes\(status\)\)/)[1].match(/'([^']+)'/g).map(value=>value.slice(1,-1));
    const documented=text.match(/Status is ([^.]+)\./)[1].match(/`([^`]+)`/g).map(value=>value.slice(1,-1));
    expect(documented).toEqual(statuses);
    expect(text).toContain('`completed`');
    expect(text).toContain('`request_reason`');
    expect(text).toContain('`reason` is the decision reason');
    expect(text).toContain('`source: "live"`, `stale: false`');
    expect(text).not.toContain('source: "cache"');
    expect(text).toContain('Legacy `rejected` records are read as `denied`');
  });
  it('has Nuxt Content frontmatter and resolvable local links',()=>{
    for(const file of [...pages(site),path.join(root,'README.md')]){
      const text=fs.readFileSync(file,'utf8');
      if(file!==path.join(root,'README.md'))expect(text,`${file} frontmatter`).toMatch(/^---\r?\n[\s\S]*?title: .+\r?\n[\s\S]*?description: .+\r?\n[\s\S]*?navigation:\r?\n[\s\S]*?group: .+\r?\n[\s\S]*?order: \d+/);
      for(const [,url] of text.replace(/<!--[\s\S]*?-->/g,'').matchAll(/\]\(([^)]+)\)/g)){
        const local=url.split('#')[0];
        if(!local||/^(https?:|mailto:)/.test(local))continue;
        expect(fs.existsSync(path.resolve(path.dirname(file),decodeURIComponent(local))),`${file}: broken link ${url}`).toBe(true);
      }
    }
  });
  it('links the new sync flow to three related pages',()=>{
    const text=fs.readFileSync(path.join(site,'how-to','sync-skills.md'),'utf8');
    expect([...text.matchAll(/\]\(\.\.\//g)].length).toBeGreaterThanOrEqual(2);
    expect([...text.matchAll(/\]\(\.\//g)].length).toBeGreaterThanOrEqual(1);
  });
});

it('guides a staged Skill through validation, activation, sync and audit',()=>{
  const text=fs.readFileSync(path.join(site,'getting-started/quickstart.md'),'utf8');
  // Plan 0.1.1 AC-H2: placeholders use the <plan_ref> form and every line runs in document order.
  const commands=['pitbox ingest-from','pitbox validate','pitbox activate pbakaus-impeccable\n','pitbox activate pbakaus-impeccable --yes --expect <plan_ref>','pitbox sync pbakaus-impeccable --target claude-code\n','pitbox sync pbakaus-impeccable --target claude-code --yes --expect <plan_ref>','pitbox status'];
  let previous=-1;
  for(const command of commands){const next=text.indexOf(command);expect(next,command).toBeGreaterThan(previous);previous=next;}
  expect(text.indexOf('pitbox harness audit --skill')).toBeGreaterThan(-1);
});
