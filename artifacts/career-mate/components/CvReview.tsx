import React, { useState } from 'react';
import { Alert, Text, View } from 'react-native';
import { useQueryClient } from '@tanstack/react-query';
import { api, currentLoginGeneration, isApiError } from '@/lib/api';
import type { CvDraft } from '@/lib/api';
import { cvEditsFrom } from '@/lib/stagedEdits';
import { useColors } from '@/hooks/useColors';
import { type } from '@/constants/typography';
import { Button, ErrorNotice, Field } from '@/components/ui';

export function draftFrom(error: unknown) {
  if (!isApiError(error) || error.status !== 422 || error.data.code !== 'evidence_required') return;
  const draft = error.data.draft as CvDraft | undefined;
  if (draft?.content && typeof draft.signature === 'string' && Number.isFinite(draft.expires)) return draft;
}

function issuesFor(error: unknown): string[] {
  return isApiError(error) && Array.isArray(error.data.issues)
    ? error.data.issues.filter(x=>typeof x==='string') : [];
}

function reviewMessage(error: unknown) {
  const issues=issuesFor(error);
  if (issues.length) return issues.join('\n\n');
  if (isApiError(error) && [400,409,422,429].includes(error.status) && typeof error.data.error==='string')
    return error.data.error;
  return 'Could not confirm the save. Check your connection and the job before retrying.';
}

type Saved = Awaited<ReturnType<typeof api.reviewCv>>;
export function CvReview({jobId,draft,error,onSaved}:{
  jobId:string;draft:CvDraft;error:unknown;onSaved:(saved:Saved)=>void;
}) {
  const colors=useColors();
  const client=useQueryClient();
  const [generation]=useState(currentLoginGeneration);
  const [edits,setEdits]=useState(()=>cvEditsFrom(draft.content,[]));
  const [removed,setRemoved]=useState<Record<string,string>>({});
  const [problem,setProblem]=useState<unknown>(error);
  const [changed,setChanged]=useState(false);
  const [busy,setBusy]=useState(false);
  const [closed,setClosed]=useState(false);
  const [longer,setLonger]=useState(false);
  const label=[type.bodySemibold,{color:colors.foreground}];
  const issues=issuesFor(problem);
  const flagged=(text:string)=>!!text.trim() && issues.some(issue=>{
    const claim=issue.match(/CV: "(.+)"$/i)?.[1] ?? issue.match(/^Add supporting evidence for (.+) to your profile or remove it\.$/i)?.[1];
    return claim && text.toLowerCase().includes(claim.toLowerCase());
  });
  const change=(next:typeof edits)=>{
    setChanged(true);
    setEdits(next);
    setLonger(false);
  };
  const setBullet=(i:number,j:number,text:string)=>change({...edits,
    experience:edits.experience.map((item,k)=>k===i?{bullets:item.bullets.map((old,n)=>n===j?text:old)}:item)});
  const missing=!edits.summary.trim() ? 'Keep a short summary before saving.' :
    edits.key_projects.some(p=>!p.description.trim()) ? 'Keep a description for each project before saving.' : '';
  const hint=[type.bodyMd,{color:colors.destructive}];
  const save=async(extra=false)=>{
    if (busy || closed || generation!==currentLoginGeneration()) return;
    setBusy(true);
    try {
      const saved=await api.reviewCv(jobId,draft,{
        ...edits,experience:edits.experience.map(job=>({bullets:job.bullets.filter(line=>line.trim())}))
      },extra);
      if (generation!==currentLoginGeneration()) return;
      client.setQueryData(['cv',jobId],saved);
      void client.invalidateQueries({queryKey:['job',jobId]});
      void client.invalidateQueries({queryKey:['pipeline']});
      onSaved(saved);
    } catch (err) {
      if (generation!==currentLoginGeneration()) return;
      setChanged(false);
      setProblem(err);
      Alert.alert('CV save needs attention',reviewMessage(err));
      setClosed(isApiError(err) && err.status===409);
      setLonger(isApiError(err) && err.data.can_allow_extra_page===true);
    } finally { setBusy(false); }
  };
  if (closed) return <ErrorNotice message={reviewMessage(problem)} />;
  return <View style={{gap:12}}>
    <Text style={[type.bodyMd,{color:colors.foreground}]}>This draft is unsaved. Edit the wording below and recheck it without another AI request. Leaving this screen discards your changes. Review expires at {new Date(draft.expires).toLocaleTimeString()}.</Text>
    {changed ? <Text style={label}>Changes are pending. Recheck to see if anything still needs attention.</Text> : <ErrorNotice message={reviewMessage(problem)}/>}
    <Text style={label}>Summary</Text>
    {flagged(edits.summary) && <Text style={hint}>Check this summary against your profile.</Text>}
    <Field accessibilityLabel="Draft summary" multiline editable={!busy} value={edits.summary} onChangeText={summary=>change({...edits,summary})}/>
    {edits.experience.map((job,i)=><View key={i} style={{gap:6}}>
      <Text style={label}>{draft.content.experience?.[i].company || 'Job '+(i+1)}</Text>
      {job.bullets.map((line,j)=>{
        const key=i+'-'+j;
        const restore=removed[key];
        return <View key={key} style={{gap:4}}>
          {restore ? <Button variant="secondary" disabled={busy} onPress={()=>{
            const next={...removed};
            delete next[key];
            setRemoved(next);
            setBullet(i,j,restore);
          }}>Undo removal</Button> : <>
            {flagged(line) && <Text style={hint}>Check this bullet. Reword it using your profile or remove it.</Text>}
            <Field accessibilityLabel={`Job ${i+1} bullet ${j+1}`} multiline editable={!busy} value={line}
              onChangeText={text=>setBullet(i,j,text)}/>
            <Button variant="ghost" icon="trash-2" disabled={busy || !line.trim()} onPress={()=>{
              setRemoved({...removed,[key]:line});
              setBullet(i,j,'');
            }}>Remove bullet</Button>
          </>}
        </View>;
      })}
      {!job.bullets.some(line=>line.trim()) && <Text style={label}>Only the role, employer and dates will appear for this job.</Text>}
    </View>)}
    {edits.key_projects.map((project,i)=><View key={i}>
      <Text style={label}>{draft.content.key_projects?.[i].name || 'Project '+(i+1)}</Text>
      <Field accessibilityLabel={`Project ${i+1} description`} multiline editable={!busy} value={project.description}
        onChangeText={description=>change({...edits,key_projects:edits.key_projects.map((old,k)=>k===i?{description}:old)})}/>
    </View>)}
    <Text style={[type.bodyMd,{color:colors.mutedForeground}]}>For an incorrect employer, date or qualification, check your original profile. These details are locked here.</Text>
    {!!missing && <ErrorNotice message={missing}/>}
    {problem!==error && !changed && !busy && <ErrorNotice message={reviewMessage(problem)}/>}
    <Button loading={busy} disabled={!!missing} onPress={()=>void save()}>Recheck and save CV</Button>
    {longer && <Button disabled={busy} variant="secondary" onPress={()=>void save(true)}>Allow a third page and save</Button>}
  </View>;
}
