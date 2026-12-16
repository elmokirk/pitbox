// Plan 0.1.1: doctor checks for a machine upgraded from 0.1.0 (the OpenCode plugin wrapper, the operator Skill) and the
// installer probe, which resolves the pinned installer the same way sync does.
import {afterEach,describe,expect,it} from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {commandArgv,copyTree,createSandbox,removeTree,REPO} from './helpers/sandbox.mjs';

const OLD_OPERATOR=path.join(REPO,'tests','fixtures','operator-skill-0.1.0');
const oldWrapper=fs.readFileSync(path.join(REPO,'tests','fixtures','opencode-wrapper-0.1.0.txt'),'utf8')
  .replaceAll('\r\n','\n')
  .replace('<plugin-url>',JSON.stringify(new URL('../plugins/opencode/pitbox.js',import.meta.url).href));
const boxes=[];
afterEach(()=>{for(const sb of boxes.splice(0))sb.cleanup();});
// Windows env names ignore case: drop every spelling of a key before setting it (a parent may carry NPM_CONFIG_CACHE).
const withEnv=(base,extra)=>{
  const env=Object.fromEntries(Object.entries(base).filter(([key])=>!Object.keys(extra).some(k=>k.toLowerCase()===key.toLowerCase())));
  return {...env,...extra};
};
const sandbox=name=>{const sb=createSandbox({name});boxes.push(sb);return sb;};
const wrapperFile=sb=>path.join(sb.env.XDG_CONFIG_HOME,'opencode','plugins','pitbox.js');
const checks=sb=>{
  const out=sb.exec(['doctor','--verbose']);
  expect(out.json?.data?.checks,out.text).toBeTruthy();
  return out.json.data.checks;
};
const check=(sb,id)=>checks(sb).find(item=>item.id===id);

describe('doctor after an upgrade from 0.1.0',()=>{
  it('RISK-F6U-04 names the 0.1.0 OpenCode wrapper with the command that replaces it; other layouts add no row',()=>{
    const sb=sandbox('oc-wrapper');
    const file=wrapperFile(sb);
    fs.mkdirSync(path.dirname(file),{recursive:true});
    fs.writeFileSync(file,oldWrapper);
    const row=check(sb,'opencode-plugin-wrapper');
    expect(row).toMatchObject({status:'warn',message:'OpenCode plugin wrapper from 0.1.0 (does not load on OpenCode 2.x)'});
    expect(row.hint).toContain('pitbox connect opencode --plugin --yes');
    // The printed apply command runs as printed and clears the row; the old wrapper is backed up.
    const applied=sb.exec(commandArgv('pitbox connect opencode --plugin --yes').slice(1),{json:false});
    expect(applied.status,applied.text).toBe(0);
    expect(fs.readFileSync(file,'utf8')).toContain('export {default}');
    expect(fs.readdirSync(path.dirname(file)).some(name=>name.startsWith('pitbox.js.bak-'))).toBe(true);
    expect(check(sb,'opencode-plugin-wrapper')).toBeUndefined();
    // An edited wrapper is the owner's file: no row (connect also refuses it).
    fs.writeFileSync(file,oldWrapper+'// mine\n');
    expect(check(sb,'opencode-plugin-wrapper')).toBeUndefined();
    // A layout connect refuses (a folder where the wrapper file belongs) never turns into a doctor failure.
    removeTree(file);fs.mkdirSync(file);
    const out=sb.exec(['doctor','--verbose']);
    expect(out.json?.ok,out.text).not.toBe(undefined);
    expect(out.json.data.checks.find(item=>item.id==='opencode-plugin-wrapper')).toBeUndefined();
  },240000);

  it('RISK-K4B-DOCTOR the operator Skill and wrapper rows print independent steps that clear both in either order',()=>{
    const sb=sandbox('oc-and-operator');
    const dir=sb.skillDir('pitbox');
    removeTree(dir);copyTree(OLD_OPERATOR,dir);
    expect(sb.git(['add','-A']).status).toBe(0);
    expect(sb.git(['commit','-qm','operator Skill of 0.1.0']).status).toBe(0);
    const file=wrapperFile(sb);
    fs.mkdirSync(path.dirname(file),{recursive:true});
    fs.writeFileSync(file,oldWrapper);
    const rows=checks(sb).filter(item=>['operator-skill','opencode-plugin-wrapper'].includes(item.id));
    expect(rows.map(item=>item.status)).toEqual(['warn','warn']);
    const [operator,wrapper]=rows;
    // Neither step names the other's command, so neither undoes the other.
    expect(operator.hint).not.toContain('connect');
    expect(wrapper.hint).not.toContain('update pitbox');
    // Wrapper first, then the operator Skill.
    expect(sb.exec(['connect','opencode','--plugin','--yes'],{json:false}).status).toBe(0);
    expect(check(sb,'operator-skill').status).toBe('warn');
    const args=commandArgv(/pitbox update pitbox --from .+$/.exec(operator.hint)[0]).slice(1);
    const preview=sb.run(args);
    sb.run([...args,'--yes','--expect',preview.data.plan_ref]);
    const after=checks(sb);
    expect(after.find(item=>item.id==='operator-skill').status).toBe('pass');
    expect(after.find(item=>item.id==='opencode-plugin-wrapper')).toBeUndefined();
  },300000);

  it('RISK-F3U-07 an operator Skill newer than the package is called newer, and the command is named a downgrade',()=>{
    const sb=sandbox('op-newer');
    // Different bytes with a higher version: what an older package sees on a workspace a newer one updated.
    const dir=sb.skillDir('pitbox');
    removeTree(dir);copyTree(OLD_OPERATOR,dir);
    const manifest=path.join(dir,'skill.yaml');
    fs.writeFileSync(manifest,fs.readFileSync(manifest,'utf8').replace(/^version:.*$/m,'version: 9.0.0'));
    const row=check(sb,'operator-skill');
    expect(row.status).toBe('warn');
    expect(row.message).toMatch(/^Operator Skill pitbox 9\.0\.0 is newer than the one this package ships \(\d+\.\d+\.\d+\)$/);
    expect(row.hint).toContain('older shipped one');
  },240000);
});

describe('doctor installer probe',()=>{
  it('RISK-F7U-01 reports the pinned installer available when the npm cache path holds & and ^, as sync resolves it',()=>{
    const sb=sandbox('doctor-installer');
    const warmCache=path.join(sb.base,'warm-cache'),cache=path.join(sb.base,'cache & x ^y');
    const npmEnv=withEnv(sb.env,{npm_config_cache:warmCache,npm_config_offline:'false',npm_config_prefer_offline:'true'});
    for(const key of ['PITBOX_DEBUG','PITBOX_NPM_CLI_DIR','PITBOX68_INSTALLER'])delete npmEnv[key];
    for(const key of Object.keys(sb.env))if(/^npm_config_cache$/i.test(key))delete sb.env[key];
    const npx=path.join(path.dirname(process.execPath),'node_modules','npm','bin','npx-cli.js');
    const args=['--yes','skills@1.11.0','--version'];
    const warm=spawnSync(process.platform==='win32'?process.execPath:'npx',process.platform==='win32'?[npx,...args]:args,
      {cwd:sb.base,env:npmEnv,encoding:'utf8',timeout:60000});
    expect(warm.status,warm.error?.message||warm.stderr).toBe(0);
    // The cache is content-addressed: moved under a name that cmd would split, it still holds the installer.
    fs.renameSync(warmCache,cache);
    const env={PITBOX_DEBUG:'0',PITBOX_NPM_CLI_DIR:'',PITBOX68_INSTALLER:'',npm_config_cache:cache,npm_config_offline:'true'};
    const ok=sb.exec(['doctor'],{env,timeout:120000});
    expect(ok.json?.data?.skills_cli_available,ok.text).toBe(true);
    expect(ok.json.warnings.map(item=>item.type)).not.toContain('skills-cli-unavailable');
    // Control: an empty cache, offline, is reported unavailable and nothing is fetched.
    const empty=path.join(sb.base,'empty & cache');
    fs.mkdirSync(empty);
    const missing=sb.exec(['doctor'],{env:{...env,npm_config_cache:empty},timeout:120000});
    expect(missing.json?.data?.skills_cli_available,missing.text).toBe(false);
    expect(missing.json.warnings.map(item=>item.type)).toContain('skills-cli-unavailable');
    expect(fs.existsSync(path.join(empty,'_npx'))).toBe(false);
  },300000);
});
