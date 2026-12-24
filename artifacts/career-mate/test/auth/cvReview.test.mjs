import test from 'node:test';
import assert from 'node:assert/strict';
import { run, loadApi } from './harness.mjs';

test('generation opts into review and corrections use only the edit endpoint', async()=>{
  const calls=[];
  const {api}=loadApi({fetch:async(url,options)=>{
    calls.push([url,options.method,JSON.parse(options.body)]);
    return {ok:true,status:200,text:async()=>'{}'};
  }});
  await api.generateCv('job');
  await api.reviewCv('job',{signature:'signed'},{summary:'Supported'},false);
  assert.deepEqual(calls,[
    ['http://api.test/cv/generate','POST',{job_id:'job',review_draft:true}],
    ['http://api.test/jobs/job/cv/review','PUT',{draft:{signature:'signed'},edits:{summary:'Supported'},allow_extra_page:false}],
  ]);
});

test('a held CV saves edits against the original draft with no generation', async()=>{
  const {cvEditsFrom}=run('lib/stagedEdits.ts',{});
  const draft={content:{summary:'Unsupported',experience:[{company:'Harbour',bullets:['Led a delivery team','Worked in delivery']}],key_projects:[]},signature:'signed',expires:Date.now()+50000};
  const error={status:422,data:{draft,code:'evidence_required',issues:['Add supporting evidence for Led a delivery team to your profile or remove it.']}};
  let generation=1, cursor=0,submitted, saved,alert,failure;
  const state=[];
  const {CvReview,draftFrom}=run('components/CvReview.tsx',{
    react:{createElement:(name,props,...children)=>({name,...props,children}),useState:initial=>{
      const i=cursor++;
      if(!(i in state))state[i]=typeof initial==='function'?initial():initial;
      return [state[i],value=>state[i]=value];
    }},
    'react-native':{View:'View',Text:'Text',Alert:{alert:(title,message)=>{alert=message}}},
    '@tanstack/react-query':{useQueryClient:()=>({setQueryData(){},invalidateQueries(){}})},
    '@/lib/api':{currentLoginGeneration:()=>generation,isApiError:e=>!!e?.status,
      api:{reviewCv:async(...args)=>{submitted=args;if(failure)throw failure;return {pdf_url:'ok'}}}},
    '@/components/ui':{Button:'Button',Field:'Field',ErrorNotice:'ErrorNotice'},
    '@/hooks/useColors':{useColors:()=>({})},'@/constants/typography':{type:{}},'@/lib/stagedEdits':{cvEditsFrom},
  });
  assert.equal(draftFrom(error),draft);
  assert.equal(draftFrom({...error,status:500}),undefined);
  const render=()=>{cursor=0;return CvReview({jobId:'job',draft,error,onSaved:data=>saved=data}).children};
  render().find(x=>x.name==='Field').onChangeText('Supported');
  const tree=node=>Array.isArray(node)?node.flatMap(tree):node?.children?[node,...tree(node.children)]:[];
  const find=label=>tree(render()).find(x=>x.children[0]===label);
  assert.ok(find('Check this bullet. Reword it using your profile or remove it.'));
  find('Remove bullet').onPress();
  assert.ok(!find('Check this bullet. Reword it using your profile or remove it.'));
  find('Undo removal').onPress();
  assert.ok(find('Check this bullet. Reword it using your profile or remove it.'));
  find('Remove bullet').onPress();
  failure={status:422,data:{issues:['Review another claim']}};
  await find('Recheck and save CV').onPress();
  assert.equal(saved,undefined);
  assert.equal(alert,'Review another claim');
  assert.ok(render().some(x=>x.message==='Review another claim'));
  assert.deepEqual([...submitted[2].experience[0].bullets],['Worked in delivery']);
  tree(render()).find(x=>x.value==='Worked in delivery').onChangeText('   ');
  assert.ok(find('Only the role, employer and dates will appear for this job.'));
  failure=null;
  const button=find('Recheck and save CV');
  await button.onPress();
  assert.equal(submitted[1].content.summary,'Unsupported');
  assert.equal(submitted[2].summary,'Supported');
  assert.equal(submitted[2].experience[0].bullets.length,0);
  assert.equal(submitted[1].content.experience[0].bullets.length,2);
  assert.equal(saved.pdf_url,'ok');
  submitted=null;
  generation++;
  await button.onPress();
  assert.equal(submitted,null);
});
