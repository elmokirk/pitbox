import {it} from 'vitest';
import {isolatedCli} from '../fixtures/isolated-cli.mjs';
import {addInstallRecovery} from '../fixtures/add-install-recovery.mjs';

it('early and partial add installation failures retain bundles and neighbors; fresh sync plans recover safely',()=>{
  const f=isolatedCli();
  try{
    f.apply(['init',f.root,'--adopt','none']);
    addInstallRecovery(f);
  }finally{f.cleanup();}
});
