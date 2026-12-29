import React, { useRef, useState } from 'react';
import { Linking, Pressable, Text, View } from 'react-native';
import { router } from 'expo-router';
import { useQueryClient } from '@tanstack/react-query';
import { api, currentLoginGeneration, isApiError, isStaleLogin } from '@/lib/api';
import type { DuplicateAnswer, DuplicateJob, JobDetail } from '@/lib/api';
import { Button } from '@/components/ui';
import { useColors } from '@/hooks/useColors';
import { type } from '@/constants/typography';

/** `onMoved` is told when this entry was folded into another one. */
export function RoleChecks({job, onMoved}: {job: JobDetail; onMoved?: (jobId: string) => void}) {
  const colors = useColors();
  const queryClient = useQueryClient();
  // Answers given here. The chat holds a snapshot of the job, so hide what was answered.
  const [answered, setAnswered] = useState<Record<string, DuplicateAnswer>>({});
  const [sending, setSending] = useState<string | null>(null);
  const [error, setError] = useState('');
  const locked = useRef(false);
  const checks = job.checks;
  if (!checks) return null;
  const duplicates = (checks.duplicates ?? []).filter(other => !answered[other.job_id]);
  const merged = (checks.merged_jobs ?? []).filter(other => !answered[other.job_id]);
  const lines = [
    checks.expired ? 'Deadline passed' : checks.soon ? 'Closes within 48 hours' : '',
    checks.deadlines.length ? 'Closing · ' + checks.deadlines.map(d=>[d.source, d.text].filter(Boolean).join(' · ')).join(' / ') : 'Closing date not found. Check the original ad.',
    checks.listing.length ? 'Listing · ' + checks.listing.join(', ') : '',
    checks.company.length ? 'Employer page · ' + checks.company.join(', ') : '',
    ...checks.risks,
    checks.previous != null && checks.previous !== job.score ? `Score changed from ${checks.previous} to ${job.score}. ${checks.change ?? ''}` : '',
    // An older server only says that something similar exists.
    checks.possibleDuplicate && !checks.duplicates?.length ? 'Similar saved role found. Compare requisitions before applying.' : '',
  ].filter(Boolean);

  const answer = async (otherId: string, choice: DuplicateAnswer) => {
    if (locked.current) return;
    locked.current = true;
    const login = currentLoginGeneration();
    setSending(`${otherId}:${choice}`);
    setError('');
    try {
      const result = await api.resolveDuplicate(job.job_id, otherId, choice);
      if (login !== currentLoginGeneration()) return;
      setAnswered(current => ({ ...current, [otherId]: choice }));
      void queryClient.invalidateQueries({ queryKey: ['pipeline'] });
      for (const id of new Set([job.job_id, otherId, result.job_id])) void queryClient.invalidateQueries({ queryKey: ['job', id] });
      // When this is the kept entry there is nothing new to open.
      if (choice === 'same' && result.job_id !== job.job_id) {
        onMoved?.(result.job_id);
        router.push(`/job/${result.job_id}` as never);
      }
    } catch (failure) {
      // Someone else is signed in now: their screen gets nothing from this.
      if (isStaleLogin(failure) || login !== currentLoginGeneration()) return;
      setError(answerError(failure));
    } finally {
      locked.current = false;
      setSending(null);
    }
  };

  const warn = checks.risks.length || checks.expired || duplicates.length;
  return (
    <View style={{alignSelf: 'stretch', padding: 14, gap: 6, borderRadius: 14, backgroundColor: warn ? colors.warningSoft : colors.muted}}>
      {checks.fit && <>
        <Text accessibilityRole="header" style={[type.headlineSm,{color:colors.navy}]}>How the score was calculated</Text>
        {checks.fit.parts.map(part=><View key={part.key} style={{gap:2}}>
          <Text style={[type.bodySemibold,{color:colors.foreground}]}>{({skills:'Skills',experience:'Experience',behaviour:'Work habits',career:'Career direction'} as Record<string,string>)[part.key]} · {part.weight}% · {part.rating}/5</Text>
          <Text style={[type.bodyMd,{color:colors.foreground}]}>{part.reason}</Text>
        </View>)}
        <Text style={[type.bodySemibold,{color:colors.foreground}]}>Weighted fit {checks.fit.score}/5{job.score !== checks.fit.score ? ' · After checks '+job.score+'/5' : ''}</Text>
        {job.score !== checks.fit.score && <Text style={[type.bodyMd,{color:colors.foreground}]}>{[job.report?.T,job.report?.P,job.work_rights?.summary].filter(Boolean).join('\n') || 'Review the job requirements before applying.'}</Text>}
      </>}
      {lines.map((line,i)=><Text key={i} style={[type.bodyMd,{color:colors.foreground}]}>{line}</Text>)}

      {duplicates.map(other => <Duplicate key={other.job_id} other={other} sending={sending} onAnswer={choice => void answer(other.job_id, choice)} />)}

      {merged.map(other => {
        const site = siteOf(other.source_url);
        const from = site ? `from ${site}` : 'as another copy';
        return (
          <View key={other.job_id} style={{gap: 4}}>
            <Text style={[type.bodySemibold,{color:colors.foreground}]}>Also saved {from}</Text>
            {site ? <SourceLink url={other.source_url!} label={`View the ad on ${site}`} /> : null}
            <Button variant="ghost" style={{minHeight: 44}} accessibilityLabel={`Open the other saved entry ${from}`} onPress={() => router.push(`/job/${other.job_id}` as never)}>Open that entry</Button>
            <Button variant="ghost" style={{minHeight: 44}} accessibilityLabel={`These are different jobs: separate the entry ${from}`} disabled={!!sending} loading={sending === `${other.job_id}:different`} onPress={() => void answer(other.job_id, 'different')}>These are different jobs</Button>
          </View>
        );
      })}

      {checks.merged_into ? <View style={{gap: 4}}>
        <Text style={[type.bodySemibold,{color:colors.foreground}]}>This entry was combined with another saved job.</Text>
        <Button variant="secondary" style={{minHeight: 44}} accessibilityLabel="Open the kept entry" onPress={() => router.push(`/job/${checks.merged_into}` as never)}>Open the kept entry</Button>
      </View> : null}

      {Object.values(answered).includes('different') ? <Text accessibilityLiveRegion="polite" style={[type.bodyMd,{color:colors.foreground}]}>Saved as a different job.</Text> : null}
      {Object.values(answered).includes('same') ? <Text accessibilityLiveRegion="polite" style={[type.bodyMd,{color:colors.foreground}]}>Saved as the same job.</Text> : null}
      {error ? <Text accessibilityRole="alert" accessibilityLiveRegion="polite" style={[type.bodySemibold,{color:colors.destructive}]}>{error}</Text> : null}
    </View>
  );
}

function Duplicate({ other, sending, onAnswer }: { other: DuplicateJob; sending: string | null; onAnswer: (choice: DuplicateAnswer) => void }) {
  const colors = useColors();
  const title = other.title || 'Untitled role';
  const company = other.company || 'an unnamed employer';
  const link = other.source_url || other.content_url;
  const site = siteOf(link);
  return (
    <View style={{gap: 6, padding: 12, borderRadius: 12, backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border}}>
      <Text accessibilityRole="header" style={[type.titleCard,{color:colors.navy}]}>Is this the same job?</Text>
      <Text style={[type.bodySemibold,{color:colors.foreground}]}>{title} · {company}{other.score == null ? '' : ` · ${other.score.toFixed(1)}/5`}</Text>
      <Text style={[type.bodyMd,{color:colors.foreground}]}>{other.reason}</Text>
      {site ? <SourceLink url={link!} label={`View the saved ad on ${site}`} /> : null}
      <Button variant="secondary" style={{minHeight: 44}} accessibilityLabel={`Same job as ${title} at ${company}`} disabled={!!sending} loading={sending === `${other.job_id}:same`} onPress={() => onAnswer('same')}>Same job</Button>
      <Button variant="ghost" style={{minHeight: 44}} accessibilityLabel={`Different job from ${title} at ${company}`} disabled={!!sending} loading={sending === `${other.job_id}:different`} onPress={() => onAnswer('different')}>Different job</Button>
    </View>
  );
}

function SourceLink({ url, label }: { url: string; label: string }) {
  const colors = useColors();
  return (
    <Pressable onPress={() => void Linking.openURL(url).catch(() => {})} accessibilityRole="link" accessibilityLabel={label} style={{minHeight: 44, justifyContent: 'center'}}>
      <Text style={[type.bodySemibold,{color:colors.primary, textDecorationLine: 'underline'}]}>{label}</Text>
    </Pressable>
  );
}

// Only web links are offered; anything else is left as plain text.
function siteOf(url: string | null | undefined) {
  if (!url || !/^https?:\/\//i.test(url)) return null;
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return null;
  }
}

function answerError(failure: unknown) {
  if (isApiError(failure)) {
    if (failure.status === 409 && typeof failure.data.error === 'string') return failure.data.error;
    if (failure.status === 404) return 'That saved job is no longer there. Refresh your saved jobs.';
    return failure.message;
  }
  return 'We couldn’t save your answer. Check your connection and try again.';
}
