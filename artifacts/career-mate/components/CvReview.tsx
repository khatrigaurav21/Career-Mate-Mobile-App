import React, { useState } from 'react';
import { Text, View } from 'react-native';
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

type Saved = Awaited<ReturnType<typeof api.reviewCv>>;
export function CvReview({jobId,draft,error,onSaved}:{
  jobId:string;draft:CvDraft;error:unknown;onSaved:(saved:Saved)=>void;
}) {
  const colors=useColors();
  const client=useQueryClient();
  const [generation]=useState(currentLoginGeneration);
  const [edits,setEdits]=useState(()=>cvEditsFrom(draft.content,[]));
  const [problem,setProblem]=useState<unknown>(error);
  const [busy,setBusy]=useState(false);
  const [closed,setClosed]=useState(false);
  const [longer,setLonger]=useState(false);
  const label=[type.bodySemibold,{color:colors.foreground}];
  const issues=isApiError(problem) && Array.isArray(problem.data.issues) ? problem.data.issues.filter(x=>typeof x==='string') : [];
  const save=async(extra=false)=>{
    if (busy || closed || generation!==currentLoginGeneration()) return;
    setBusy(true);
    try {
      const saved=await api.reviewCv(jobId,draft,edits,extra);
      if (generation!==currentLoginGeneration()) return;
      client.setQueryData(['cv',jobId],saved);
      void client.invalidateQueries({queryKey:['job',jobId]});
      void client.invalidateQueries({queryKey:['pipeline']});
      onSaved(saved);
    } catch (err) {
      if (generation!==currentLoginGeneration()) return;
      setProblem(err);
      setClosed(isApiError(err) && err.status===409);
      setLonger(isApiError(err) && err.data.can_allow_extra_page===true);
    } finally { setBusy(false); }
  };
  if (closed) return <ErrorNotice message="This review expired or the application changed. Reopen the job to check your saved CV." />;
  return <View style={{gap:12}}>
    <Text style={[type.bodyMd,{color:colors.foreground}]}>This draft is unsaved. Edit the wording below and recheck it without another AI request. Leaving this screen discards your changes. Review expires at {new Date(draft.expires).toLocaleTimeString()}.</Text>
    <ErrorNotice message={issues.length ? issues.join('\n\n') : isApiError(problem) && [400,422,429].includes(problem.status) && typeof problem.data.error==='string' ? problem.data.error : 'Could not confirm the save. Check your connection and the job before retrying.'}/>
    <Text style={label}>Summary</Text>
    <Field accessibilityLabel="Draft summary" multiline editable={!busy} value={edits.summary} onChangeText={summary=>setEdits({...edits,summary})}/>
    {edits.experience.map((job,i)=><View key={i} style={{gap:6}}>
      <Text style={label}>{draft.content.experience?.[i].company || 'Job '+(i+1)}</Text>
      {job.bullets.map((line,j)=><Field key={j} accessibilityLabel={`Job ${i+1} bullet ${j+1}`} multiline editable={!busy} value={line}
        onChangeText={text=>setEdits({...edits,experience:edits.experience.map((item,k)=>k===i?{bullets:item.bullets.map((old,n)=>n===j?text:old)}:item)})}/>)}
    </View>)}
    {edits.key_projects.map((project,i)=><View key={i}>
      <Text style={label}>{draft.content.key_projects?.[i].name || 'Project '+(i+1)}</Text>
      <Field accessibilityLabel={`Project ${i+1} description`} multiline editable={!busy} value={project.description}
        onChangeText={description=>setEdits({...edits,key_projects:edits.key_projects.map((old,k)=>k===i?{description}:old)})}/>
    </View>)}
    <Text style={[type.bodyMd,{color:colors.mutedForeground}]}>For an incorrect employer, date or qualification, check your original profile. These details are locked here.</Text>
    <Button loading={busy} disabled={!edits.summary.trim()} onPress={()=>void save()}>Recheck and save CV</Button>
    {longer && <Button disabled={busy} variant="secondary" onPress={()=>void save(true)}>Allow a third page and save</Button>}
  </View>;
}
