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
  const draft={content:{summary:'Unsupported',experience:[],key_projects:[]},signature:'signed',expires:Date.now()+50000};
  const error={status:422,data:{draft,code:'evidence_required',issues:['Check this claim']}};
  let generation=1, cursor=0,submitted, saved;
  const state=[];
  const {CvReview,draftFrom}=run('components/CvReview.tsx',{
    react:{createElement:(name,props,...children)=>({name,...props,children}),useState:initial=>{
      const i=cursor++;
      if(!(i in state))state[i]=typeof initial==='function'?initial():initial;
      return [state[i],value=>state[i]=value];
    }},
    'react-native':{View:'View',Text:'Text'},
    '@tanstack/react-query':{useQueryClient:()=>({setQueryData(){},invalidateQueries(){}})},
    '@/lib/api':{currentLoginGeneration:()=>generation,isApiError:e=>!!e?.status,
      api:{reviewCv:async(...args)=>{submitted=args;return {pdf_url:'ok'}}}},
    '@/components/ui':{Button:'Button',Field:'Field',ErrorNotice:'ErrorNotice'},
    '@/hooks/useColors':{useColors:()=>({})},'@/constants/typography':{type:{}},'@/lib/stagedEdits':{cvEditsFrom},
  });
  assert.equal(draftFrom(error),draft);
  assert.equal(draftFrom({...error,status:500}),undefined);
  const render=()=>{cursor=0;return CvReview({jobId:'job',draft,error,onSaved:data=>saved=data}).children};
  render().find(x=>x.name==='Field').onChangeText('Supported');
  const button=render().find(x=>x.name==='Button');
  await button.onPress();
  assert.equal(submitted[1].content.summary,'Unsupported');
  assert.equal(submitted[2].summary,'Supported');
  assert.equal(saved.pdf_url,'ok');
  submitted=null;
  generation++;
  await button.onPress();
  assert.equal(submitted,null);
});
