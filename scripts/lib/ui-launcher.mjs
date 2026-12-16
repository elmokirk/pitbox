import {recoverOperationLock} from './operations.mjs';
import fs from 'node:fs';
import {assertExternalWorkspace} from './workspace-boundary.mjs';
import path from 'node:path';
import net from 'node:net';
import {spawn} from 'node:child_process';
import {setTimeout as delay} from 'node:timers/promises';

export function browserCommand(platform,url){
  if(platform==='win32')return [path.join(process.env.SystemRoot||'C:\\Windows','System32','rundll32.exe'),['url.dll,FileProtocolHandler',url]];
  return [platform==='darwin'?'open':'xdg-open',[url]];
}

async function availablePort(port){
  const server=net.createServer();
  return new Promise((resolve,reject)=>{
    server.once('error',()=>reject(new Error('UI port unavailable; choose another --port.')));
    server.listen(port,'127.0.0.1',()=>{const selected=server.address().port;server.close(()=>resolve(selected));});
  });
}

// opener(url): how the browser is opened (a test seam); default: the system's URL handler.
function openBrowser(url,print){
  const [executable,args]=browserCommand(process.platform,url);
  const opener=spawn(executable,args,{shell:false,windowsHide:true,stdio:'ignore'});
  opener.once('error',()=>print('Browser could not open. Open the printed URL manually.'));
  opener.unref();
}
const SESSION=/^[0-9a-f]{64}$/;

export async function startUi({workspace,packageDir,port,host='127.0.0.1',noOpen=false,print=console.log,signal,
  opener=url=>openBrowser(url,print)}){
  signal?.throwIfAborted();
  if(host!=='127.0.0.1')throw new Error('The UI host must be 127.0.0.1.');
  if(port!==undefined&&(!/^[1-9]\d{0,4}$/.test(String(port))||Number(port)>65535))throw new Error('--port must be an integer from 1 to 65535.');
  assertExternalWorkspace(workspace,packageDir);
  const entry=path.join(packageDir,'ui','.output','server','index.mjs');
  if(!fs.existsSync(entry))throw new Error('Built UI missing. In a source checkout run npm ci --prefix ui, then npm run build --prefix ui.');
  recoverOperationLock(workspace);
  const selected=await availablePort(port===undefined?0:Number(port));
  const url=`http://127.0.0.1:${selected}/`;
  const env={...process.env,PITBOX_ROOT:workspace,NITRO_HOST:host,NITRO_PORT:String(selected)};
  // Ambient Nitro options must not change the local HTTP listener or mount point.
  for(const key of ['NITRO_UNIX_SOCKET','NITRO_SSL_CERT','NITRO_SSL_KEY','NITRO_APP_BASE_URL','NUXT_APP_BASE_URL'])delete env[key];
  // The IPC channel carries one message: the server's per-launch session secret, which only the opened window gets
  // (in the URL fragment, never sent over HTTP). It is never printed, logged or written.
  const child=spawn(process.execPath,[entry],{cwd:workspace,env,shell:false,windowsHide:true,
    detached:process.platform!=='win32',stdio:['ignore','pipe','pipe','ipc']});
  let secret=null,announced;
  const session=new Promise(resolve=>{announced=resolve;});
  child.on('message',message=>{
    if(!secret&&message?.type==='pitbox-ui-session'&&SESSION.test(String(message.secret))){secret=message.secret;announced();}
  });
  let exited=false,startError;
  const closed=new Promise(resolve=>{
    child.once('error',error=>{startError=error;exited=true;resolve();});
    // 'exit' too: with an IPC channel, 'close' may not follow a forced stop on every platform.
    for(const event of ['close','exit'])child.once(event,()=>{exited=true;resolve();});
  });
  // Drain output without retaining potentially unbounded diagnostics or workspace paths.
  child.stdout.resume();child.stderr.resume();
  let stopping;
  const stop=()=>stopping||= (async()=>{
    if(exited)return;
    if(process.platform==='win32'){
      const killer=spawn(path.join(process.env.SystemRoot||'C:\\Windows','System32','taskkill.exe'),['/PID',String(child.pid),'/T','/F'],{shell:false,windowsHide:true,stdio:'ignore'});
      await Promise.race([new Promise(resolve=>{killer.once('close',resolve);killer.once('error',resolve);}),delay(5000,undefined,{ref:false})]);
      if(killer.exitCode===null)killer.kill();
    }else{
      try{process.kill(-child.pid,'SIGTERM');}catch{child.kill('SIGTERM');}
      await Promise.race([closed,delay(2000,undefined,{ref:false})]);
    }
    if(!exited){try{process.kill(-child.pid,'SIGKILL');}catch{child.kill('SIGKILL');}}
    await closed;
  })();
  const abort=()=>{void stop();};
  signal?.addEventListener('abort',abort,{once:true});
  void closed.then(()=>signal?.removeEventListener('abort',abort));
  try{
    let ready=false;
    const deadline=Date.now()+15000;
    while(!exited&&Date.now()<deadline){
      ready=await new Promise(resolve=>{
        const socket=net.connect({host,port:selected});
        socket.setTimeout(200);
        socket.once('connect',()=>{socket.destroy();resolve(true);});
        socket.once('error',()=>resolve(false));
        socket.once('timeout',()=>{socket.destroy();resolve(false);});
      });
      if(ready)break;
      await delay(50);
    }
    // Give an early child exit a chance to arrive after the TCP probe.
    await delay(50);
    let alive=!exited&&child.exitCode===null&&child.signalCode===null;
    if(alive)try{process.kill(child.pid,0);}catch{alive=false;}
    if(!ready||!alive)throw new Error(startError?'UI server could not start.':'UI server could not listen; choose another --port and retry.');
    await Promise.race([session,delay(2000,undefined,{ref:false}),closed]);
    // The channel keeps neither process alive once the secret is known (or did not come).
    if(child.connected)child.disconnect();
    print(`Pitbox UI: ${url} (Ctrl+C to stop)`);
    if(!noOpen)opener(secret?`${url}#pitbox-session=${secret}`:url);
    return {child,url,stop,closed};
  }catch(error){await stop();throw error;}
}
