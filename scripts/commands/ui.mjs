/* global AbortController */
import {root,PACKAGE_DIR,fail,NO_WORKSPACE_MESSAGE} from '../lib/cli/core.mjs';
import {startUi} from '../lib/ui-launcher.mjs';

export async function uiCommand(sub,args,opts){
  if(sub||args.length||opts.json||opts.yes)fail('Usage: pitbox ui [--port <1-65535>] [--no-open]');
  if(!root)fail(NO_WORKSPACE_MESSAGE);
  let running;
  const controller=new AbortController();
  const stop=()=>controller.abort();
  process.once('SIGINT',stop);process.once('SIGTERM',stop);
  try{
    running=await startUi({workspace:root,packageDir:PACKAGE_DIR,port:opts.port,host:opts.host,noOpen:opts.noOpen,signal:controller.signal});
    await running.closed;
    if(!controller.signal.aborted&&running.child.exitCode)process.exitCode=running.child.exitCode;
  }catch(error){if(!controller.signal.aborted)throw error;}
  finally{process.off('SIGINT',stop);process.off('SIGTERM',stop);}
}
