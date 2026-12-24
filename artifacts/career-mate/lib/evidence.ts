import type { JobDetail, Profile, ProfileDetails } from './api';

export function evidenceFor(job:JobDetail, profile:Profile|null) {
  const facts: {key:string;text:string;heading:string;detail:string;request:string}[]=[];
  const questions:string[]=[];
  if (!profile) return {facts,questions};
  const details=profile.preferences?.details as ProfileDetails|undefined;
  const sources=[profile.cv_markdown,details?.extras,...(details?.roles??[]).flatMap(r=>[r.scope,r.result,r.tools])];
  const seen=new Set<string>();
  for(const row of job.checks?.rows??[]) {
    const signal=row.signal?.trim();
    if(!signal || signal.length<5 || signal.length>220 || !job.raw_description?.includes(signal)) continue;
    const quote=row.detail.trim();
    if(row.kind==='strong'){
      if(facts.length>=5 || quote.length<5 || quote.length>400 || !sources.some(s=>s?.split(/\r?\n|(?<=[.!?])\s+/).some(sentence=>
        sentence.trim().replace(/^(?:[-*•]|\d+[.)])\s+/,'')===quote && !/\b(?:not|never|cannot|without|no|didn['’]t)\b/i.test(sentence))) || seen.has(quote)) continue;
      seen.add(quote);
      facts.push({key:'source'+facts.length,text:quote,heading:signal,detail:quote,
        request:'Rephrase only this profile excerpt for the requirement. Preserve the role and result. Profile excerpt: '+quote+' Requirement: '+signal});
    } else if(['partial','missing'].includes(row.kind) && questions.length<5 && !questions.includes(signal)
      && !/\b(visa|citizen(ship)?|work rights|sponsorship|salary|relocat\w*|years?|clearance|certification|degree|licence)\b/i.test(signal)){
      questions.push(signal);
    }
  }
  return {facts,questions};
}

export function additionalFact(profile:Profile,text:string,role:string){
  const previous=(profile.preferences?.details??null) as ProfileDetails|null;
  const fact=text.replace(/\s+/g,' ').trim();
  if(!fact || /^(?:yes|no|skip|n\/a|true|false)[.!]?$/i.test(fact)) throw Error('Describe what you did, or skip this step.');
  const where=role.replace(/\s+/g,' ').trim();
  if(where.length<2) throw Error('Name the role or project this example belongs to.');
  const prior=previous?.extras?.trim()??'';
  const labelled=fact.split(/(?<=[.!?])\s+/).map(sentence=>where+' — '+sentence).join(' ');
  const extras=prior ? prior+(/[.!?]$/.test(prior)?' ':'. ')+labelled : labelled;
  if(extras.length>1500) throw Error('Your additional details are full. Shorten the example or edit your profile.');
  return {roles:previous?.roles??[],extras,expected_details:previous,profile_id:profile.profile_id};
}
