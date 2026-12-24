import React, {useState} from 'react';
import {Text,View} from 'react-native';
import {api, currentLoginGeneration, isApiError} from '@/lib/api';
import {additionalFact} from '@/lib/evidence';
import {useAuth} from '@/context/AuthContext';
import {type} from '@/constants/typography';
import {useColors} from '@/hooks/useColors';
import {Button,ErrorNotice,Field} from '@/components/ui';

export function EvidenceReview({facts,questions,children}:{
  facts:{detail:string}[];questions:string[];children:React.ReactNode;
}) {
  const {profile,refreshProfile}=useAuth();
  const colors=useColors();
  const [generation]=useState(currentLoginGeneration);
  const [active,setActive]=useState<string|null>(null);
  const [skip,setSkip]=useState<string[]>([]);
  const [role,setRole]=useState('');
  const [refreshFailed,setRefreshFailed]=useState(false);
  const [text,setText]=useState('');
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const [saved,setSaved]=useState<string[]>([]);
  const body=[type.bodyMd,{color:colors.foreground}];
  const heading=[type.bodySemibold,{color:colors.foreground}];
  const question=questions.find(q=>!skip.includes(q));
  const close=()=>{setRole('');setActive(null);setError('');setText('')};
  const save=async()=>{
    if(!profile || busy || currentLoginGeneration()!==generation) return;
    setBusy(true);
    try {
      await api.saveProfileDetails(additionalFact(profile,text,role));
      if(currentLoginGeneration()!==generation) return;
      setSaved([...saved,role.trim()+' — '+text.trim()]);
      if(active) setSkip([...skip,active]);
      close();
      setRefreshFailed(!await refreshProfile());
    } catch(e) {
      if(isApiError(e) && e.status===409) {
        const latest=await refreshProfile().catch(()=>null);
        setError(latest ? 'Your profile changed. Check the refreshed details and save again.' : 'Could not refresh. Reopen your profile before saving.');
        return;
      }
      setError(
        e instanceof Error ? e.message : 'Could not save your example.');
    } finally {setBusy(false)}
  };
  return <View style={{gap:10}}>
    {facts.length>0 && <Text style={heading}>From your profile</Text>}
    {facts.map(({detail})=><Text key={detail} style={body}>“{detail}”</Text>)}
    {saved.map((fact,i)=><Text key={i} style={body}>Saved to profile · {fact}</Text>)}
    {active!==null ? <>
      <Text style={heading}>{active || 'What else have you done that matters for this role?'}</Text>
      <Field editable={!busy} accessibilityLabel="Role or project" placeholder="Role or project and employer" value={role} onChangeText={setRole} maxLength={120}/>
      <Field multiline editable={!busy} accessibilityLabel="Your own example" value={text} onChangeText={setText}
        placeholder="Which job was it? What did you personally do and what changed?"/>
      <Text style={body}>Save only facts you can stand behind. This adds your words to your profile for future applications too.</Text>
      {!!error && <ErrorNotice message={error}/>}
      <Button loading={busy} disabled={!text.trim() || !role.trim()} onPress={()=>void save()}>Save to my profile</Button>
      <Button variant="ghost" disabled={busy} onPress={close}>Discard and go back</Button>
    </> : <>
      {refreshFailed && <ErrorNotice message="Saved. Refresh your profile before adding more examples."/>}
      {profile && !refreshFailed && question && <>
        <Text style={heading}>Have you done anything related to this part of the ad?</Text>
        <Text style={body}>“{question}”</Text>
        <Button variant="secondary" disabled={busy} onPress={()=>setActive(question)}>Yes, describe my part</Button>
        <Button variant="ghost" disabled={busy} onPress={()=>setSkip([...skip,question])}>No, skip this</Button>
      </>}
      {profile && !refreshFailed && <Button variant="secondary" disabled={busy} onPress={()=>setActive('')}>Add another example</Button>}
      <Text style={body}>Questions are optional. Generating uses AI and may incur usage charges.</Text>
      {!busy && children}
    </>}
  </View>
}
