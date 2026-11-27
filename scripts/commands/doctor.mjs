import {spawnSync} from 'node:child_process';
import {GIT_BIN,NO_WORKSPACE_MESSAGE,PACKAGE_DIR,installerOverrideActive,installerOverrideIgnored,installerOverrideWarning,printV,records,root,skillsCliSpec} from '../lib/cli/core.mjs';
import {validateWorkspace} from '../lib/workspace.mjs';
import {emit,envelope} from '../lib/json-envelope.mjs';
import {installerEnv,runNodeCli} from '../lib/node-cli.mjs';
import {comparePins,latestFromNpm} from '../lib/deps.mjs';
import {healthChecks} from '../lib/doctor-health.mjs';
import {effectiveSettings,loadSettings} from './settings.mjs';
export function doctorCommand(opts){
    let integration,integrationError;
    try{integration=effectiveSettings({},true);}
    catch(error){integrationError={code:error.code,message:error.message,hint:error.hint,source:error.source};}
    const validation=root?validateWorkspace(root,records()):{errors:[],warnings:[],records:[]};
    const nodeOk=comparePins('22.20.0',process.versions.node).status!=='ahead';
    let linkSettingIgnored=false;
    try{linkSettingIgnored=Object.hasOwn((integration?.global??loadSettings()).preferences.sync||{},'link_kind');}catch{/* no legacy setting */}
    let installer;
    try{installer=runNodeCli('npx',['--offline','--no-install',skillsCliSpec,'--help'],{encoding:'utf8',timeout:15000,env:installerEnv()});}
    catch(error){installer={status:1,error};}
    // npm latest is an explicit opt-in; even the local availability probe is offline.
    const pinned=skillsCliSpec.replace(/^[^@]+@/,'');
    let latest=null;
    if(opts.checkUpdates){
      try{latest=latestFromNpm(skillsCliSpec.replace(/@[^@]*$/,'')||'skills',{timeoutMs:10000});}
      catch(error){latest={ok:false,error:error.message};}
    }
    const npmOverride=process.env.PITBOX_NPM_CLI_DIR;
    const npmOverrideWarning=npmOverride?{type:process.env.PITBOX_DEBUG==='1'?'npm-cli-override-active':'npm-cli-override-ignored',message:process.env.PITBOX_DEBUG==='1'?'PITBOX_NPM_CLI_DIR is active; executing npm/npx from the trusted debug directory.':'PITBOX_NPM_CLI_DIR ignored; only honoured with PITBOX_DEBUG=1.'}:null;
    const pin={pinned,latest:latest?.ok?latest.version:null,...(latest?.ok?comparePins(pinned,latest.version):{status:latest?'unknown':'not-checked',breaking:false}),hint:(opts.checkUpdates?'':'Run pitbox doctor --check-updates to query npm latest; ')+'the pin moves with Pitbox releases; update Pitbox when behind.'};
    const tools={git:spawnSync(GIT_BIN,['--version'],{encoding:'utf8',shell:false,timeout:5000}).status===0};
    const errors=[...(integrationError?[integrationError]:[]),...(!root?[{code:'no-workspace',message:NO_WORKSPACE_MESSAGE}]:[]),...validation.errors.map(message=>({code:'validation-failed',message})),...(!nodeOk?[{code:'node-version',message:'Node 22.20+ required'}]:[])];
    const warnings=[
      ...(integration?.warnings??[]),
      ...(npmOverrideWarning?[npmOverrideWarning]:[]),
      ...(installer.error?[{type:'npm-cli-unavailable',message:installer.error.message}]:[]),
      ...(linkSettingIgnored?[{type:'link-setting-ignored',message:'preferences.sync.link_kind is ignored; v0.1 always uses --copy. Remove the obsolete setting.'}]:[]),
      ...(installerOverrideActive?[{type:'installer-override-active',message:installerOverrideWarning}]:[]),
      ...(installerOverrideIgnored?[{type:'installer-override-ignored',message:'SKILLS_CLI_SPEC ignored; set PITBOX_DEBUG=1 only for a trusted debug installer.'}]:[]),
      ...validation.warnings.map(message=>({type:'validation-warning',message})),
      ...(installer.status!==0?[{type:'skills-cli-unavailable',message:`npx ${skillsCliSpec} is not locally available`}]:[]),
      ...(pin.status==='behind'?[{type:'installer-pin-behind',message:`${skillsCliSpec} is behind npm latest ${pin.latest}${pin.breaking?' (major jump)':''}; the pin moves with Pitbox releases; update Pitbox`}]:[]),
      ...(latest&&!latest.ok?[{type:'registry-unreachable',message:`npm latest for the installer pin unknown: ${latest.error}`}]:[]),
      ...(!tools.git?[{type:'optional-tool-missing',message:'git not found: init cannot version the workspace and GitHub sources cannot be ingested'}]:[])
    ];
    const checks=healthChecks({root,packageDir:PACKAGE_DIR,validation,installerAvailable:installer.status===0,nodeOk,gitAvailable:tools.git});
    for(const check of checks){
      if(check.status==='fail')errors.push({code:'doctor-'+check.id,message:check.message+'; '+check.hint});
      if(check.status==='warn')warnings.push({type:'doctor-'+check.id,message:check.message+'; '+check.hint});
    }
    if(opts.json)emit(envelope({command:'doctor',errors,warnings,data:{node:process.versions.node,skills_cli:skillsCliSpec,skills_cli_available:installer.status===0,installer_pin:pin,tools,checks,integration:integration?{binding:integration.binding,effective:integration.effective}:null}}));
    else{
      if(integrationError){
        console.log(integrationError.code+' '+integrationError.message);
        console.log('TIP: '+integrationError.hint);
      }else for(const line of integration.lines)console.log(line);
      if(root)printV(validation);
      const absent=checks.filter(c=>c.id.startsWith('target:')&&c.status==='info'&&c.message.endsWith('not installed; skipped'));
      for(const check of checks){
        if(['node','git','installer'].includes(check.id))continue;
        if(absent.includes(check)){
          if(check!==absent[0])continue;
          console.log(`INFO not installed, skipped: ${absent.map(c=>c.message.replace(' not installed; skipped','')).join(', ')}.`);
          console.log(`TIP: ${check.hint}`);
          continue;
        }
        console.log(`${check.status.toUpperCase()} ${check.id}: ${check.message}.`);
        if(check.status!=='pass')console.log(`TIP: ${check.hint}`);
      }
      if(npmOverrideWarning)console.log(`WARN ${npmOverrideWarning.type}: ${npmOverrideWarning.message}`);
      if(installer.error)console.log(`WARN npm-cli-unavailable: ${installer.error.message}`);
      console.log(`${nodeOk?'PASS':'FAIL'} node ${process.versions.node}`);
      if(!nodeOk)console.log('FAIL Node 22.20+ required.');
      if(linkSettingIgnored)console.log('WARN preferences.sync.link_kind ignored; v0.1 always uses --copy.');
      if(installerOverrideActive)console.log(`WARN ${installerOverrideWarning}`);
      if(installerOverrideIgnored)console.log('WARN SKILLS_CLI_SPEC ignored; only honoured with PITBOX_DEBUG=1.');
      console.log(`${installer.status===0?'PASS':'WARN'} npx ${skillsCliSpec}${installer.status===0?'':' (not locally available; sync may fetch after explicit approval)'}`);
      console.log(`${pin.status==='behind'?'WARN':['unknown','not-checked'].includes(pin.status)?'INFO':'PASS'} installer pin ${pinned}${latest?`, npm latest ${pin.latest||'unknown'}`:''}.`);
      console.log(`TIP: ${pin.hint}`);
      console.log(`${tools.git?'PASS':'WARN'} git${tools.git?'':' not found (optional: workspace history, GitHub ingest)'}`);
      if(!root)console.log(`INFO ${NO_WORKSPACE_MESSAGE}`);
    }
    if(errors.length)process.exitCode=1;
}
