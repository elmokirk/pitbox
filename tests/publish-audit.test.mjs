import {describe,it,expect} from 'vitest';
import {publishAudit} from '../scripts/lib/workspace.mjs';

const manifest={publication:'published',privacy:{personal_context:false,personal_workflow:false,personal_dependencies:false},dependencies:[],provenance_meta:{layer:'internal',author_handle:'example'}};

describe('publication gate',()=>{
  it('blocks every personal privacy flag, including workflows',()=>{
    for(const flag of Object.keys(manifest.privacy)){
      const record={manifest:{...manifest,privacy:{...manifest.privacy,[flag]:true}}};
      expect(publishAudit('',record,{byName:new Map()}).errors).toContain(flag);
    }
  });
  it('rejects a required dependency with a personal workflow',()=>{
    const dependency={manifest:{...manifest,privacy:{...manifest.privacy,personal_workflow:true}}};
    const record={manifest:{...manifest,dependencies:[{skill:'private-helper'}]}};
    expect(publishAudit('',record,{byName:new Map([['private-helper',dependency]])}).errors).toContain('dependency private-helper is not publication-safe');
  });
});
