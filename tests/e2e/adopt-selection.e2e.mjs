import {it} from 'vitest';
import {adoptionSelectionFixture,selectedAdoptionJourney,catalogContentJourney} from '../fixtures/adoption-selection.mjs';

it('catalog -> explicit divergent source plus a second unit -> reviewed batch -> receipt and fresh registry',()=>{
  const f=adoptionSelectionFixture();
  try{selectedAdoptionJourney(f);}
  finally{f.cleanup();}
});

it('catalog silently groups line endings and ignores timestamp differences',()=>{
  const f=adoptionSelectionFixture();
  try{catalogContentJourney(f);}finally{f.cleanup();}
});
