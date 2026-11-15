import {it} from 'vitest';
import {adoptionSelectionFixture,selectedAdoptionJourney} from '../fixtures/adoption-selection.mjs';

it('catalog -> explicit divergent source plus a second unit -> reviewed batch -> receipt and fresh registry',()=>{
  const f=adoptionSelectionFixture();
  try{selectedAdoptionJourney(f);}
  finally{f.cleanup();}
});
