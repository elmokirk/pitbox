import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {afterEach,beforeEach,expect,it} from 'vitest';
import {cli,isolatedCli} from './fixtures/isolated-cli.mjs';

let fixture,locations;

beforeEach(()=>{
  fixture=isolatedCli();
  delete fixture.env.PITBOX_PROJECT;
  fixture.run(['init',fixture.root,'--adopt','none','--yes']);
  const project=path.join(fixture.home,'project');
  fs.mkdirSync(path.join(project,'.pitbox'),{recursive:true});
  fixture.env.PITBOX_PROJECT=project;
  locations={
    global:[fixture.root,'registry/pitbox.settings.json'],
    project:[project,'.pitbox/settings.json'],
    local:[project,'.pitbox/settings.local.json']
  };
});

afterEach(()=>fixture?.cleanup());

function write(scope,contents){
  fs.writeFileSync(path.join(...locations[scope]),contents);
}

function configure(scope,integration){
  write(scope,JSON.stringify({schema_version:1,preferences:{integration}}));
}

function doctor(...args){
  return spawnSync(process.execPath,[cli,'doctor',...args],{
    cwd:fixture.base,env:fixture.env,encoding:'utf8',timeout:20000
  });
}

it.each(['global','project','local'])('reports a bound project and the %s layer that disabled integration',scope=>{
  for(const layer of Object.keys(locations))configure(layer,{enabled:layer!==scope,session_reminder:layer!=='project'});
  const result=doctor('--json');
  expect(result.status,result.stdout+result.stderr).toBe(0);
  const body=JSON.parse(result.stdout);
  expect(body.errors).toEqual([]);
  expect(body.data.integration).toMatchObject({
    binding:{source:'environment'},
    effective:{
      'preferences.integration.enabled':{value:false,source:scope,file:locations[scope][1]},
      'preferences.integration.session_reminder':{value:false,source:'project',file:locations.project[1]}
    }
  });
  expect(body.warnings.map(warning=>warning.type)).not.toContain('project-not-detected');

  const text=doctor('--verbose');
  expect(text.status,text.stdout+text.stderr).toBe(0);
  expect(text.stdout).toContain('Project binding environment');
  expect(text.stdout).toContain('preferences.integration.enabled = false ('+scope+', '+locations[scope][1]+')');
});

it.each(['global','project','local'])('reports malformed %s settings with structured recovery in JSON and text',scope=>{
  const file=locations[scope][1];
  const canary='file%3A%2F%2F%2FQ%3A%2Fdoctor-parser-excerpt';
  write(scope,'{"schema_version":1,"preferences":{"'+canary+'": invalid}}');
  const error={
    code:'invalid-manifest',
    message:'Invalid JSON settings in '+file+'.',
    hint:'Restore '+file+' as a regular v1 settings file with boolean integration values.',
    source:scope
  };
  const result=doctor('--json');
  expect(result.status).toBe(1);
  const body=JSON.parse(result.stdout);
  expect(body).toMatchObject({ok:false,data:{integration:null}});
  expect(body.errors).toContainEqual(error);
  expect(result.stdout+result.stderr).not.toContain(canary);

  const text=doctor('--verbose');
  expect(text.status).toBe(1);
  expect(text.stdout).toContain(error.code+' '+error.message);
  expect(text.stdout).toContain('TIP: '+error.hint);
  expect(text.stdout+text.stderr).not.toContain(canary);
});

it('reports invalid project binding and suggests correcting the registration',()=>{
  fixture.env.PITBOX_PROJECT='relative-project';
  const result=doctor('--json');
  expect(result.status).toBe(1);
  const body=JSON.parse(result.stdout);
  expect(body).toMatchObject({ok:false,data:{integration:null}});
  expect(body.errors).toContainEqual({
    code:'invalid-project-binding',message:'Pitbox could not verify the project binding.',
    hint:'Set PITBOX_PROJECT to one existing, real project directory in the trusted agent registration.',
    source:'environment'
  });
  expect(result.stdout+result.stderr).not.toContain('relative-project');
});
