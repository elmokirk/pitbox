import {afterAll, expect, it} from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';

const root=fileURLToPath(new URL('..',import.meta.url));
// Node resolves the entry module's URL through aliases such as macOS /var.
// Give the copied CLI the same native identity so its build actually executes.
const temp=fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(),'pitbox-notices-io-')));
afterAll(()=>fs.rmSync(temp,{recursive:true,force:true}));

function fixture(name){
  const dir=path.join(temp,name),ui=path.join(dir,'ui');
  const write=(relative,text)=>{
    const target=path.join(dir,relative);
    fs.mkdirSync(path.dirname(target),{recursive:true});
    fs.writeFileSync(target,text);
  };
  const literals={vue:'vue runtime distinctive literal evidence', 'vue-router':'router runtime distinctive literal evidence', 'markdown-it':'markdown runtime distinctive literal evidence', ambiguous:'ambiguous ownership shared with build tool', distinct:'distinct runtime package literal evidence', child:'shared dependency runtime literal evidence', eslint:'build tool distinctive literal evidence'};
  const names=['eslint','ambiguous','distinct','child','vue-router','markdown-it','vue','rollup','vite','esbuild','lightningcss','node-forge','jiti','@nuxt/kit'];
  const packages={'':{}};
  for(const name of names){
    const pkg={name,version:'1.0.0',license:'MIT',...(name==='vue'?{dependencies:{child:'1.0.0'}}:{})};
    const values=[literals[name]??literals.ambiguous,...(name==='eslint'?[literals.ambiguous,literals.child]:[])];
    write(`ui/node_modules/${name}/package.json`,JSON.stringify(pkg));
    write(`ui/node_modules/${name}/source.mjs`,values.map((value,index)=>`export const value${index}=${JSON.stringify(value)};`).join('\n'));
    write(`ui/node_modules/${name}/LICENSE`,'Fixture licence text.\n');
    packages[`node_modules/${name}`]={version:pkg.version};
  }
  for(const ignored of ['tests/ignored.mjs','docs/ignored.mjs','.git/ignored.mjs','node_modules/ignored/source.mjs','ignored.d.ts']){
    write(`ui/node_modules/eslint/${ignored}`,`export const ignored=${JSON.stringify(literals.distinct)};`);
  }
  write('ui/package.json',JSON.stringify({dependencies:{vue:'1.0.0','vue-router':'1.0.0','markdown-it':'1.0.0'}}));
  write('ui/package-lock.json',JSON.stringify({packages}));
  write('ui/.output/server/index.mjs',Object.values(literals).map((value,index)=>`export const value${index}=${JSON.stringify(value)};`).join('\n'));
  let source=fs.readFileSync(path.join(root,'scripts/build-third-party-notices.mjs'),'utf8');
  source=source.replace("const root=fileURLToPath(new URL('..',import.meta.url));",`const root=${JSON.stringify(dir)};`);
  // Use the installed tokenizer without copying or installing UI dependencies.
  source=source.replace("createRequire(path.join(ui,'package.json'))",`createRequire(${JSON.stringify(path.join(root,'ui/package.json'))})`);
  write('generator.mjs',source);
  return {dir,ui,write};
}

it('overlaps bounded source reads while preserving build-tool ownership, traversal exclusions and exact notices',()=>{
  const {dir,write}=fixture('parallel');
  write('run.mjs',`
    import fs from 'node:fs';
    import {setTimeout} from 'node:timers';
    const read=fs.readFile;
    let active=0,peak=0,reads=0;
    fs.readFile=function(file,...args){
      const callback=args.pop();
      if(!String(file).endsWith('source.mjs'))return read.call(this,file,...args,callback);
      reads++;peak=Math.max(peak,++active);
      setTimeout(()=>read.call(this,file,...args,(error,source)=>{active--;callback(error,source);}),5);
    };
    const {buildNotices}=await import('./generator.mjs');
    fs.writeFileSync(new URL('./notices.md',import.meta.url),await buildNotices());
    console.log(JSON.stringify({reads,peak,active}));
  `);
  const result=spawnSync(process.execPath,[path.join(dir,'run.mjs')],{encoding:'utf8',timeout:10000});
  expect(result.status,result.stderr).toBe(0);
  const notices=fs.readFileSync(path.join(dir,'notices.md'),'utf8');
  expect(notices).toContain('These notices cover 5 bundled packages');
  for(const name of ['child','distinct','vue','vue-router','markdown-it'])expect(notices).toContain(`### ${name} @ 1.0.0`);
  for(const name of ['eslint','ambiguous'])expect(notices).not.toContain(`### ${name} @`);
  // Baseline bytes captured from the unchanged generator, including licence deduplication/order.
  expect(createHash('sha256').update(notices).digest('hex')).toBe('6df2e142e150d0af7a6dc832b1f96890eccfd4944c201463bb7998b999518748');
  const metrics=JSON.parse(result.stdout);
  expect(metrics.reads).toBe(14);
  expect(metrics.peak).toBeGreaterThan(1);
  expect(metrics.peak).toBeLessThanOrEqual(8);
  expect(metrics.active).toBe(0);
});

it('refuses installed version drift without writing notices',()=>{
  const {dir,write}=fixture('drift');
  write('ui/node_modules/vue/package.json',JSON.stringify({name:'vue',version:'2.0.0'}));
  const target=path.join(dir,'notices.md');
  const result=spawnSync(process.execPath,[path.join(dir,'generator.mjs'),target],{encoding:'utf8',timeout:10000});
  expect(result.status).not.toBe(0);
  expect(result.stderr).toContain('Installed version differs from UI lock: vue');
  expect(fs.existsSync(target)).toBe(false);
});

it('keeps free read slots working past a blocked package without skipping or retokenizing sources',()=>{
  const {dir,write}=fixture('read-slots');
  write('run.mjs',`
    import fs from 'node:fs';
    import {createRequire} from 'node:module';
    import {setImmediate} from 'node:timers';
    const acorn=createRequire(${JSON.stringify(path.join(root,'ui/package.json'))})('acorn');
    const tokenize=acorn.tokenizer,read=fs.readFile;
    const sources=[],analyses=[];
    let blocked=false,laterBeforeRelease=false;
    acorn.tokenizer=function(text,...args){analyses.push(text);return tokenize(text,...args);};
    fs.readFile=function(file,...args){
      const callback=args.pop();
      const name=String(file).replaceAll('\\\\','/');
      if(!name.includes('/ui/node_modules/'))return read.call(this,file,...args,callback);
      const source=fs.readFileSync(file,...args);
      if(name.endsWith('/source.mjs'))sources.push(name.split('/node_modules/')[1]);
      if(name.endsWith('/eslint/source.mjs')){
        blocked=true;
        // Real I/O is replaced by completed reads. All runnable promise work
        // can drain before this explicit barrier releases the slow package.
        return setImmediate(()=>{blocked=false;callback(null,source);});
      }
      if(name.endsWith('/vite/source.mjs'))laterBeforeRelease=blocked;
      callback(null,source);
    };
    const {buildNotices}=await import('./generator.mjs');
    const notices=await buildNotices();
    console.log(JSON.stringify({laterBeforeRelease,sources,analyses:analyses.length,notices}));
  `);
  const result=spawnSync(process.execPath,[path.join(dir,'run.mjs')],{encoding:'utf8',timeout:10000});
  expect(result.status,result.stderr).toBe(0);
  const metrics=JSON.parse(result.stdout);
  expect(metrics.sources.sort()).toEqual(['eslint','ambiguous','distinct','child','vue-router','markdown-it','vue','rollup','vite','esbuild','lightningcss','node-forge','jiti','@nuxt/kit'].map(name=>`${name}/source.mjs`).sort());
  expect(metrics.analyses).toBe(15); // One bundle and every eligible source exactly once.
  expect(createHash('sha256').update(metrics.notices).digest('hex')).toBe('6df2e142e150d0af7a6dc832b1f96890eccfd4944c201463bb7998b999518748');
  expect(metrics.laterBeforeRelease).toBe(true);
});

it('propagates a source read failure without writing incomplete notices',()=>{
  const {dir,write}=fixture('read-error');
  write('reject-read.mjs',`
    import fs from 'node:fs';
    import {setImmediate} from 'node:timers';
    const read=fs.readFile;
    fs.readFile=function(file,...args){
      const callback=args.pop();
      if(String(file).endsWith('source.mjs'))return setImmediate(()=>callback(new Error('Fixture source read failed')));
      return read.call(this,file,...args,callback);
    };
  `);
  const target=path.join(dir,'notices.md');
  const result=spawnSync(process.execPath,['--import',pathToFileURL(path.join(dir,'reject-read.mjs')).href,path.join(dir,'generator.mjs'),target],{encoding:'utf8',timeout:10000});
  expect(result.status).not.toBe(0);
  expect(result.stderr).toContain('Fixture source read failed');
  expect(fs.existsSync(target)).toBe(false);
});

it('uses free read slots within a large package, including its final ownership evidence',()=>{
  const {dir,write}=fixture('large-package');
  // A late, large build-tool package must still contribute every shared owner.
  // Its final source makes "distinct" ambiguous, so dropping it changes notices.
  for(let i=0;i<16;i++)write(`ui/node_modules/@nuxt/kit/part-${String(i).padStart(2,'0')}.mjs`,
    `export const value=${JSON.stringify(i===15?'distinct runtime package literal evidence':'ambiguous ownership shared with build tool')};`);
  write('run.mjs',`
    import fs from 'node:fs';
    import {setImmediate} from 'node:timers';
    const sources=[];
    let active=0,peak=0,blocked=false,siblingBeforeRelease=false;
    fs.readFile=function(file,...args){
      const callback=args.pop();
      const name=String(file).replaceAll('\\\\','/');
      peak=Math.max(peak,++active);
      const done=(error,source)=>{active--;callback(error,source);};
      const source=fs.readFileSync(file,...args);
      // Complete all other fixture reads synchronously, so runnable workers
      // drain their promise work before the held source's immediate fires.
      // Native async reads could otherwise keep every other slot occupied.
      if(!name.includes('/@nuxt/kit/'))return done(null,source);
      if(name.endsWith('.mjs'))sources.push(name.split('/@nuxt/kit/')[1]);
      if(name.endsWith('/part-00.mjs')){
        blocked=true;
        return setImmediate(()=>{blocked=false;done(null,source);});
      }
      if(name.endsWith('/part-01.mjs'))siblingBeforeRelease=blocked;
      done(null,source);
    };
    const {buildNotices}=await import('./generator.mjs');
    const notices=await buildNotices();
    console.log(JSON.stringify({siblingBeforeRelease,sources,peak,active,notices}));
  `);
  const result=spawnSync(process.execPath,[path.join(dir,'run.mjs')],{encoding:'utf8',timeout:10000});
  expect(result.status,result.stderr).toBe(0);
  const metrics=JSON.parse(result.stdout);
  expect(metrics.sources.sort()).toEqual([...Array.from({length:16},(_,i)=>`part-${String(i).padStart(2,'0')}.mjs`),'source.mjs'].sort());
  expect(metrics.notices).toContain('These notices cover 4 bundled packages');
  for(const name of ['child','vue','vue-router','markdown-it'])expect(metrics.notices).toContain(`### ${name} @ 1.0.0`);
  for(const name of ['distinct','ambiguous','@nuxt/kit'])expect(metrics.notices).not.toContain(`### ${name} @`);
  expect(metrics.peak).toBeLessThanOrEqual(8);
  expect(metrics.active).toBe(0);
  expect(metrics.siblingBeforeRelease).toBe(true);
});
