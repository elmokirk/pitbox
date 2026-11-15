// Internal release-workflow checks. No credentials, network access or build steps.
import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {parsePackManifest} from './pack-ui-checks.mjs';

const hash=(algorithm,bytes,encoding='hex')=>createHash(algorithm).update(bytes).digest(encoding);
const requireMatch=(ok,message)=>{if(!ok)throw new Error(`Release refused: ${message}`);};
const positive=value=>typeof value==='string'&&/^[1-9][0-9]*$/.test(value);

export function releaseContext(env,version){
  requireMatch(typeof version==='string'&&/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(version),'invalid version');
  requireMatch(env.GITHUB_REPOSITORY==='elmokirk/pitbox','public product repository required');
  requireMatch(/^[0-9a-f]{40}$/.test(env.GITHUB_SHA||''),'missing product commit');
  requireMatch(env.GITHUB_REF===`refs/tags/v${version}`,'tag must match package version');
  requireMatch(['push','workflow_dispatch'].includes(env.GITHUB_EVENT_NAME),'unsupported event');
  requireMatch(['','false','true'].includes(env.PITBOX_BOOTSTRAP??''),'invalid bootstrap input');
  requireMatch(positive(env.GITHUB_RUN_ID)&&positive(env.GITHUB_RUN_ATTEMPT),'missing run identity');
  const bootstrap=env.PITBOX_BOOTSTRAP==='true';
  requireMatch(!bootstrap||(env.GITHUB_EVENT_NAME==='workflow_dispatch'&&version==='0.1.0'),'bootstrap requires explicit v0.1.0 dispatch');
  return {
    version,origin_url:'https://github.com/elmokirk/pitbox',origin_ref:env.GITHUB_SHA,
    tag:env.GITHUB_REF,run_id:env.GITHUB_RUN_ID,run_attempt:env.GITHUB_RUN_ATTEMPT,
    artifact_name:`pitbox-${version}-${env.GITHUB_RUN_ID}-${env.GITHUB_RUN_ATTEMPT}`,
    mode:bootstrap?'bootstrap':version==='0.1.0'?'prepare':'oidc'
  };
}

function readFile(dir,name){
  const file=path.join(dir,name);
  requireMatch(fs.lstatSync(file).isFile(),'artifact members must be regular files');
  return fs.readFileSync(file);
}

function metadata(dir,context){
  // Select the path from the verified tag/version, never from downloaded metadata.
  const filename=`pitbox-${context.version}.tgz`;
  const manifest=readFile(dir,'manifest.json'),packed=parsePackManifest(manifest.toString('utf8'));
  requireMatch(packed.filename===filename&&packed.version===context.version&&packed.id===`pitbox@${context.version}`,'wrong package identity');
  const bytes=readFile(dir,filename),integrity=`sha512-${hash('sha512',bytes,'base64')}`;
  requireMatch(bytes.length===packed.size&&integrity===packed.integrity&&hash('sha1',bytes)===packed.shasum,'pack manifest does not match archive bytes');
  return {
    schema_version:1,name:'pitbox',version:context.version,
    origin_url:context.origin_url,origin_ref:context.origin_ref,tag:context.tag,
    run_id:context.run_id,run_attempt:context.run_attempt,artifact_name:context.artifact_name,
    filename,sha256:hash('sha256',bytes),integrity,manifest_sha256:hash('sha256',manifest)
  };
}

const sums=(data,origin)=>`${data.sha256}  ${data.filename}\n${data.manifest_sha256}  manifest.json\n${hash('sha256',origin)}  origin.json\n`;

export function writeReleaseMetadata(dir,context){
  const allowed=['manifest.json','origin.json','SHA256SUMS',`pitbox-${context.version}.tgz`];
  requireMatch(fs.readdirSync(dir).every(name=>allowed.includes(name)),'unexpected preparation files');
  for(const name of fs.readdirSync(dir))readFile(dir,name);
  const data=metadata(dir,context),origin=JSON.stringify(data,null,2)+'\n';
  fs.writeFileSync(path.join(dir,'origin.json'),origin);
  fs.writeFileSync(path.join(dir,'SHA256SUMS'),sums(data,origin));
  return hash('sha256',origin);
}

export function verifyReleaseArtifact(dir,context,expected,artifact){
  requireMatch(positive(expected.id)&&/^[0-9a-f]{64}$/.test(expected.metadataSha256||''),'missing trusted artifact outputs');
  requireMatch(Number.isSafeInteger(artifact?.id)&&String(artifact.id)===expected.id&&artifact.name===context.artifact_name&&artifact.expired===false,'wrong artifact identity');
  requireMatch(Number.isSafeInteger(artifact.workflow_run?.id)&&String(artifact.workflow_run.id)===context.run_id&&artifact.workflow_run.head_sha===context.origin_ref,'artifact belongs to another run or commit');
  requireMatch(fs.lstatSync(dir).isDirectory()&&!fs.lstatSync(dir).isSymbolicLink(),'invalid artifact directory');
  const names=['manifest.json','origin.json','SHA256SUMS',`pitbox-${context.version}.tgz`].sort();
  requireMatch(JSON.stringify(fs.readdirSync(dir).sort())===JSON.stringify(names),'unexpected or missing artifact files');
  const origin=readFile(dir,'origin.json');
  requireMatch(hash('sha256',origin)===expected.metadataSha256,'metadata digest mismatch');
  const data=metadata(dir,context);
  requireMatch(origin.toString('utf8')===JSON.stringify(data,null,2)+'\n','origin, run, version or archive metadata mismatch');
  requireMatch(readFile(dir,'SHA256SUMS').toString('utf8')===sums(data,origin),'SHA256 manifest mismatch');
  return path.join(dir,data.filename);
}
