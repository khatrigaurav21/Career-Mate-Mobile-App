import test from 'node:test';
import assert from 'node:assert/strict';
import {run} from './harness.mjs';
const {evidenceFor,additionalFact}=run('lib/evidence.ts',{});
const detail='Scheduled training across shifts.';
const profile={profile_id:'sample',cv_markdown:detail,preferences:{details:{roles:[{label:'Lead',scope:'Support'}],extras:'Kept training records.'}}};
const job={raw_description:'Coordinate training and report on delivery.',checks:{rows:[
  {kind:'strong',signal:'Coordinate training',detail},
  {kind:'strong',signal:'Coordinate training',detail:'Managed budgets.'},
  {kind:'partial',signal:'report on delivery',detail:'Add budgets'},
  {kind:'missing',signal:'Invented requirement',detail:''}
]}};
test('only quotes present in the profile and ad can become wording options',()=>{
  const {facts,questions}=evidenceFor(job,profile);
  assert.equal(facts.length,1);
  assert.equal(facts[0].detail,detail);
  assert.deepEqual([...questions],['report on delivery']);
  assert.equal(evidenceFor({...job,profile_changed:true},{...profile,cv_markdown:"Other role"}).facts.length,0);
  assert.equal(evidenceFor(job,{...profile,cv_markdown:"I never "+detail}).facts.length,0);
  assert.equal(evidenceFor(job,null).questions.length,0);
  assert.equal(evidenceFor({...job,raw_description:''},profile).facts.length,0);
});
test('at most five optional questions, no auto-added duties or lost details',()=>{
  const rows=Array.from({length:9},(_,i)=>({kind:'missing',signal:'Task '+i,detail:''}));
  const result=evidenceFor({raw_description:rows.map(r=>r.signal).join(' '),checks:{rows}},profile);
  assert.equal(result.questions.length,5);
  assert.equal(result.facts.length,0);
  const data=additionalFact(profile,'I reported weekly training attendance.','Team Lead');
  assert.equal(data.extras,'Kept training records. Team Lead — I reported weekly training attendance.');
  assert.equal(data.expected_details,profile.preferences.details);
  assert.equal(data.roles,profile.preferences.details.roles);
  assert.equal(profile.preferences.details.extras,'Kept training records.');
  for(const text of ['  ','yes','no','a'.repeat(1501)]) assert.throws(()=>additionalFact(profile,text,"Team Lead"));
});

test('skipping never saves and yes requires a role, example and explicit save',async()=>{
  let cursor=0;
  const state=[],writes=[];
  const {EvidenceReview}=run('components/EvidenceReview.tsx',{
    react:{createElement:(name,props,...children)=>({name,...props,children}),useState:initial=>{
      const i=cursor++;
      if(!(i in state))state[i]=typeof initial==='function'?initial():initial;
      return [state[i],value=>state[i]=value];
    }},
    'react-native':{View:'View',Text:'Text'},
    '@/lib/api':{currentLoginGeneration:()=>1,isApiError:()=>false,api:{saveProfileDetails:async data=>writes.push(data)}},
    '@/lib/evidence':{additionalFact},
    '@/context/AuthContext':{useAuth:()=>({profile,refreshProfile:async()=>null})},
    '@/components/ui':{Button:'Button',Field:'Field',ErrorNotice:'ErrorNotice'},
    '@/hooks/useColors':{useColors:()=>({})},'@/constants/typography':{type:{}},
  });
  const tree=node=>Array.isArray(node)?node.flatMap(tree):node?.children?[node,...tree(node.children)]:[];
  const screen=()=>{cursor=0;return tree(EvidenceReview({facts:[],questions:['First','Second'],children:'Generate'}))};
  const button=text=>screen().find(x=>x.name==='Button' && x.children[0]===text);
  button('No, skip this').onPress();
  button('Yes, describe my part').onPress();
  assert.equal(button('Save to my profile').disabled,true);
  screen().find(x=>x.accessibilityLabel==='Role or project').onChangeText('Support Lead');
  screen().find(x=>x.accessibilityLabel==='Your own example').onChangeText('Scheduled training.');
  assert.equal(writes.length,0);
  button('Save to my profile').onPress();
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(writes.length,1);
  assert.ok(writes[0].extras.endsWith('Support Lead — Scheduled training.'));
  assert.equal(button('Add another example'),undefined);
  assert.ok(screen().some(x=>x.name==='ErrorNotice'));
});
