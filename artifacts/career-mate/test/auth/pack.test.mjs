import test from 'node:test';
import assert from 'node:assert/strict';
import { run } from './harness.mjs';

const { canPrepare, askForExample, reasons } = run('lib/pack.ts',{});
const job = {status:'evaluated',recommendation:'Stretch',evaluation_id:'1',question:'Supplier contracts'};

test('one optional question only for open actionable roles',()=>{
  assert.equal(askForExample(job),true);
  for(const patch of [{status:'applied'},{recommendation:'Skip'},{recommendation:'Check first'},{example:{kind:'skip'}},{pdf_url:'saved'},{question:undefined}])
    assert.equal(askForExample({...job,...patch}),false);
  assert.equal(canPrepare({status:'evaluated'}),false);
});
test('older reports show uncertainty and evidence rows show the original text',()=>{
  assert.match(reasons({...job,profile_changed:true})[0],/profile has changed/);
  assert.match(reasons(job)[0],/No verified/);
  assert.match(reasons({...job,checks:{rows:[{kind:'strong',requirement:'Delivery',detail:'Ran the launch'}]}})[0],/Ran the launch/);
});
