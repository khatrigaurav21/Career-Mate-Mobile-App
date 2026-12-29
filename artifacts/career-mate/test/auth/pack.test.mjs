import test from 'node:test';
import assert from 'node:assert/strict';
import { run } from './harness.mjs';

const { canPrepare, canMake, reasons } = run('lib/pack.ts',{});
const job = {status:'evaluated',recommendation:'Stretch',evaluation_id:'1',question:'Supplier contracts'};

test('documents can be made for any open role that is not a skip',()=>{
  for(const recommendation of ['Apply','Stretch','Check first',undefined]) assert.equal(canMake({...job,recommendation}),true);
  assert.equal(canMake({...job,recommendation:'Skip'}),false);
  assert.equal(canMake({...job,status:'applied'}),false);
  assert.equal(canPrepare({...job,recommendation:'Check first'}),false);
  assert.equal(canPrepare({status:'evaluated'}),false);
});
test('older reports show uncertainty and evidence rows show the original text',()=>{
  assert.match(reasons({...job,profile_changed:true})[0],/profile has changed/);
  assert.match(reasons(job)[0],/No verified/);
  assert.match(reasons({...job,checks:{rows:[{kind:'strong',requirement:'Delivery',detail:'Ran the launch'}]}})[0],/Ran the launch/);
});
