import {spawnSync} from 'node:child_process';
import {GIT_BIN,NO_WORKSPACE_MESSAGE,PACKAGE_DIR,installerOverrideActive,installerOverrideIgnored,installerOverrideWarning,printV,readPreview,records,root,skillsCliSpec} from '../lib/cli/core.mjs';
import {validateWorkspace} from '../lib/workspace.mjs';
import {emit,envelope} from '../lib/json-envelope.mjs';
import {comparePins,latestFromNpm} from '../lib/deps.mjs';
import {healthChecks} from '../lib/doctor-health.mjs';
import {resolveSkillsInstaller} from '../lib/install-source.mjs';
import {retiredTargetNotice,withoutRetiredWarning} from '../lib/harness-paths.mjs';
import {effectiveSettings,loadSettings} from './settings.mjs';
import {historyState} from '../lib/history.mjs';
import {leftoverWarnings} from '../lib/safe-delete.mjs';
import {projectRoot} from './project.mjs';
// The project of the current folder, if any: its Skill folders are checked for leftovers too.
function currentProject(){try{return projectRoot();}catch{return undefined;}}
export function doctorCommand(opts){
    let integration,integrationError;
    try{integration=effectiveSettings({},true);}
    catch(error){integrationError={code:error.code,message:error.message,hint:error.hint,source:error.source};}
    const validation=root?validateWorkspace(root,records()):{errors:[],warnings:[],records:[]};
    const retirement=retiredTargetNotice(validation);
    const validationWarnings=withoutRetiredWarning(validation.warnings);
    const nodeOk=comparePins('22.20.0',process.versions.node).status!=='ahead';
    let linkSettingIgnored=false;
    try{
      const preferences=(integration?.global??loadSettings()).preferences;
      linkSettingIgnored=Object.hasOwn(preferences.sync||{},'link_kind');
    }catch{/* no legacy setting */}
    let installer;
    // The same resolution as sync (no cmd text carries a path), from the npm cache only, then --help through the entry.
    try{installer=resolveSkillsInstaller({offline:true,cache:false})(['--help']);}
    catch(error){installer={status:1,...(/npm CLI not found/.test(error.cause?.message||'')?{error:error.cause}:{})};}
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
    const history=root?historyState(root):null;
    const historyWarning=!history?null:history.reason?{type:'history',message:history.reason,
      hint:history.inside_larger?'Move the workspace out of the other repository to keep its own history.'
        :'Install Git and run git init in the workspace to keep history.'}
      :!history.auto_commit?{type:'history-auto-commit-off',
        message:'preferences.history.auto_commit is off: Pitbox does not commit its changes in this workspace.',
        hint:'Preview with pitbox settings set preferences.history.auto_commit true --check. '+
          'Run the printed Next line to turn it on.'}:null;
    const validationErrors=readPreview(validation.errors,opts.verbose);
    const omittedErrors=validation.errors.length-validationErrors.length;
    const errors=[...(integrationError?[integrationError]:[]),...(!root?[{code:'no-workspace',message:NO_WORKSPACE_MESSAGE}]:[]),...validationErrors.map(message=>({code:'validation-failed',message})),...(!nodeOk?[{code:'node-version',message:'Node 22.20+ required'}]:[])];
    const warnings=[
      ...(integration?.warnings??[]),
      ...(npmOverrideWarning?[npmOverrideWarning]:[]),
      ...(installer.error?[{type:'npm-cli-unavailable',message:installer.error.message}]:[]),
      ...(linkSettingIgnored?[{type:'link-setting-ignored',message:'preferences.sync.link_kind is ignored; v0.1 always uses --copy. Remove the obsolete setting.'}]:[]),
      ...(installerOverrideActive?[{type:'installer-override-active',message:installerOverrideWarning}]:[]),
      ...(installerOverrideIgnored?[{type:'installer-override-ignored',message:'SKILLS_CLI_SPEC ignored; set PITBOX_DEBUG=1 only for a trusted debug installer.'}]:[]),
      ...(opts.verbose?validationWarnings.map(message=>({type:'validation-warning',message})):
        validationWarnings.length?[{type:'validation-warning',message:`${validationWarnings.length} validation warning(s). Run pitbox doctor --verbose for details.`}]:[]),
      ...(retirement?[retirement]:[]),
      ...(historyWarning?[historyWarning]:[]),
      ...(root?leftoverWarnings(root,undefined,{project:currentProject()}):[]),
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
    if(opts.json&&retirement)checks.push({id:retirement.type,status:'warn',message:retirement.message,hint:retirement.hint});
    const findings=checks.filter(check=>['fail','warn'].includes(check.status));
    if(opts.json){
      const historyData=history?{history}:{};
      emit(envelope({command:'doctor',errors,warnings,data:{...historyData,node:process.versions.node,skills_cli:skillsCliSpec,skills_cli_available:installer.status===0,installer_pin:pin,tools,checks:opts.verbose?checks:findings,integration:integration?{binding:integration.binding,effective:integration.effective}:null,...(omittedErrors?{omitted:{validation_errors:omittedErrors}}:{})}}));
    }
    else if(!opts.verbose){
      for(const check of findings)console.log(`${check.status.toUpperCase()} ${check.id}: ${check.message}. ${check.hint}`);
      for(const error of errors){
        if(error.code?.startsWith('doctor-')||['node-version','validation-failed'].includes(error.code))continue;
        if(error.code==='no-workspace')console.log(`INFO ${error.message}`);
        else console.log(`FAIL ${error.code}: ${error.message}${error.hint?' '+error.hint:''}`);
      }
      for(const warning of warnings){
        if(warning.type?.startsWith('doctor-')||['skills-cli-unavailable','optional-tool-missing'].includes(warning.type))continue;
        if(retirement&&warning.type===retirement.type){
          console.log(`WARN ${retirement.message}\nTIP: ${retirement.hint}`);
        }else console.log(`WARN ${warning.type}: ${warning.message}${warning.hint?' '+warning.hint:''}`);
      }
      console.log(`${errors.length?'FAIL':'PASS'} Doctor completed with ${warnings.length} warning(s). Run pitbox doctor --verbose for details.`);
    }
    else{
      if(integrationError){
        console.log(integrationError.code+' '+integrationError.message);
        console.log('TIP: '+integrationError.hint);
      }else for(const line of integration.lines)console.log(line);
      if(root)printV({...validation,warnings:validationWarnings});
      if(retirement)console.log(`WARN ${retirement.message}
TIP: ${retirement.hint}`);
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
      if(historyWarning)console.log(`WARN ${historyWarning.message} ${historyWarning.hint}`);
      for(const leftover of warnings.filter(w=>/^(unfinished|unreported)-/.test(w.type)))console.log(`WARN ${leftover.message} ${leftover.hint}`);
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
