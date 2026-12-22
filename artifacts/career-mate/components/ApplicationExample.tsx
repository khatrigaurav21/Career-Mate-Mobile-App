import React, { useState } from 'react';
import { Text, View } from 'react-native';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { api, currentLoginGeneration } from '@/lib/api';
import type { JobDetail, ApplicationExample as Example } from '@/lib/api';
import { askForExample } from '@/lib/pack';
import { useColors } from '@/hooks/useColors';
import { type } from '@/constants/typography';
import { Button, ErrorNotice, Field } from '@/components/ui';

export function ApplicationExample({ job }: { job: JobDetail }) {
  const colors = useColors();
  const client = useQueryClient();
  const [text, setText] = useState('');
  const [kind, setKind] = useState<'direct' | 'related'>();
  const [generation] = useState(currentLoginGeneration);
  const save = useMutation({
    retry: false,
    mutationFn: (choice: Example['kind']) => {
      if (!job.evaluation_id || generation !== currentLoginGeneration()) throw Error();
      return api.saveExample(job.job_id, job.evaluation_id, choice, choice === 'skip' ? '' : text.trim());
    },
    onSuccess: ({example}) => {
      if (generation !== currentLoginGeneration()) return;
      client.setQueryData<JobDetail>(['job',job.job_id], old => old?.evaluation_id === job.evaluation_id && old ? {...old, example, question: undefined} : old);
    },
  });
  const body = [type.bodyMd,{color:colors.foreground}];
  const example = job.example;
  if (example) return <Text selectable style={body}>{example.kind === 'skip' ? 'Question skipped. No example added.' :
    (example.kind === 'direct' ? 'Your example' : 'Related experience · for your reference') + ' · ' + new Date(example.at).toLocaleDateString() + '\n' + example.prompt + '\n“' + example.text + '”'}</Text>;
  if (!askForExample(job)) return null;
  return (
    <View style={{ padding: 16, borderRadius: 16, backgroundColor: colors.card, gap: 12 }}>
      <Text accessibilityRole="header" style={[type.headlineSm,{color:colors.navy}]}>One question before you start</Text>
      <Text style={body}>{job.question}</Text>
      <Text style={body}>What did you personally do? A specific example can help you explain this requirement.</Text>
      {!kind ? <>
        <Button disabled={save.isPending} onPress={()=>setKind('direct')}>Add an example</Button>
        <Button disabled={save.isPending} variant="secondary" onPress={()=>setKind('related')}>Something similar</Button>
      </> : <>
        <Field accessibilityLabel="Your experience" placeholder="Describe your role in your own words" multiline maxLength={600} value={text} onChangeText={setText} editable={!save.isPending} />
        <Text style={body}>{kind === 'direct' ? 'Helps guide new drafts. Claims still need profile evidence.' : 'Kept for your reference only.'} Saved with this evaluation only. Check before saving. You cannot edit it here afterwards.</Text>
        <Button loading={save.isPending} disabled={!text.trim()} onPress={()=>save.mutate(kind)}>Save for this application</Button>
        <Button variant="secondary" disabled={save.isPending} onPress={()=>setKind(undefined)}>Change answer type</Button>
      </>}
      <Button disabled={save.isPending} variant="secondary" onPress={()=>save.mutate('skip')}>Skip without an example</Button>
      {save.isError ? <ErrorNotice message="Could not confirm your answer. Reopen this job to check before trying again." /> : null}
    </View>
  );
}
