import React, { useEffect, useRef, useState } from 'react';
import { Text, View } from 'react-native';
import { router } from 'expo-router';
import { useQueryClient } from '@tanstack/react-query';
import { Feather } from '@expo/vector-icons';
import { JobGate } from '@/components/JobGate';
import { StepScreen } from '@/components/StepScreen';
import { CvReview, draftFrom } from '@/components/CvReview';
import { AdTerms } from '@/components/CvNotes';
import { Button, ErrorNotice, SegmentedProgress, WarningList } from '@/components/ui';
import { documentErrorMessage } from '@/components/DocumentAction';
import { isApiError, isStaleLogin } from '@/lib/api';
import type { JobDetail } from '@/lib/api';
import { prepareApplication } from '@/lib/prepare';
import type { Prepared, PrepareStep } from '@/lib/prepare';
import { savePdf } from '@/lib/savePdf';
import { useColors } from '@/hooks/useColors';
import { type } from '@/constants/typography';

// The whole application from one tap: the CV, then the letter, no questions on
// the way. The person reads the result, not the process.
export default function PrepareScreen() {
  return <JobGate>{(job, id) => <Prepare key={id} job={job} id={id} />}</JobGate>;
}

const message = (error: unknown) =>
  isApiError(error) && error.status === 422 ? error.message : documentErrorMessage(error);

export function Prepare({ job, id }: { job: JobDetail; id: string }) {
  const colors = useColors();
  const queryClient = useQueryClient();
  const [step, setStep] = useState<PrepareStep>('cv');
  const [result, setResult] = useState<Prepared | null>(null);
  const [error, setError] = useState<unknown>(null);
  const open = useRef(true);
  // Kept across a retry, so notes about a finished CV aren't lost with it.
  const kept = useRef<Prepared>({ warnings: [] });

  const start = () => {
    setError(null);
    setResult(null);
    prepareApplication(id, (next) => { if (open.current) setStep(next); }).then(
      (made) => {
        void queryClient.invalidateQueries({ queryKey: ['job', id] });
        void queryClient.invalidateQueries({ queryKey: ['pipeline'] });
        void queryClient.invalidateQueries({ queryKey: ['cv', id] });
        void queryClient.invalidateQueries({ queryKey: ['letter', id] });
        if (!open.current) return;
        kept.current = { warnings: [...kept.current.warnings, ...made.warnings], notes: made.notes ?? kept.current.notes, letterError: made.letterError };
        setResult(kept.current);
      },
      (failure) => { if (open.current && !isStaleLogin(failure)) setError(failure); },
    );
  };
  useEffect(() => {
    open.current = true;
    start();
    return () => { open.current = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const eyebrow = [job.title, job.company].filter(Boolean).join(' · ') || 'This job';
  const back = () => router.replace(`/job/${id}` as never);

  const held = draftFrom(error);
  if (held) {
    return (
      <StepScreen eyebrow={eyebrow} title="Check your CV" onBack={back}>
        <CvReview key={held.signature} jobId={id} draft={held} error={error} onSaved={(saved) => {
          kept.current = { warnings: saved.warnings ?? [], notes: saved.content?.notes };
          start();
        }} />
      </StepScreen>
    );
  }

  if (!result) {
    return (
      <StepScreen eyebrow={eyebrow} title={error ? 'That didn’t finish' : 'Preparing your application'} onBack={back}>
        {error ? (
          <>
            <ErrorNotice message={message(error)} />
            <Button icon="refresh-cw" onPress={start}>Try again</Button>
          </>
        ) : (
          <View style={{ gap: 12, padding: 18, borderRadius: 20, backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border }}>
            <Text style={[type.bodyMd, { color: colors.foreground }]}>
              {step === 'cv' ? 'Rewriting your experience for this job.' : 'Your CV is done. Writing the cover letter.'} Two or three minutes in all. You don’t need to do anything.
            </Text>
            <SegmentedProgress key={step} steps={step === 'cv'
              ? [{ label: 'Finding what this employer looks for', estimatedMs: 25000 }, { label: 'Rewriting your experience', estimatedMs: 45000 }, { label: 'Laying out the CV', estimatedMs: 30000 }]
              : [{ label: 'Writing the letter', estimatedMs: 45000 }, { label: 'Laying out the letter', estimatedMs: 30000 }]} />
          </View>
        )}
      </StepScreen>
    );
  }

  return (
    <StepScreen
      eyebrow={eyebrow}
      title={result.letterError ? 'Your CV is ready' : 'Your application is ready'}
      onBack={back}
      primary={{ label: 'Apply now', icon: 'arrow-right', onPress: () => router.push(`/job/${id}/apply` as never) }}
    >
      <Document icon="file-text" name="CV" onRead={() => router.push(`/job/${id}/cv` as never)} onSave={() => void savePdf(id, 'cv')} />
      {result.letterError ? (
        <View style={{ gap: 8 }}>
          <ErrorNotice message={`The cover letter didn’t finish. ${message(result.letterError)}`} />
          <Button variant="secondary" icon="refresh-cw" onPress={start}>Try the letter again</Button>
        </View>
      ) : (
        <Document icon="edit-3" name="Cover letter" onRead={() => router.push(`/job/${id}/letter` as never)} onSave={() => void savePdf(id, 'cover')} />
      )}
      <AdTerms terms={result.notes?.ad_terms} />
      <WarningList warnings={result.warnings} />
    </StepScreen>
  );
}

function Document({ icon, name, onRead, onSave }: { icon: keyof typeof Feather.glyphMap; name: string; onRead: () => void; onSave: () => void }) {
  const colors = useColors();
  return (
    <View style={{ gap: 12, padding: 16, borderRadius: 20, backgroundColor: colors.successSoft, borderWidth: 1, borderColor: colors.success }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
        <Feather name={icon} size={20} color={colors.success} />
        <Text style={[type.titleCard, { color: colors.navy, flex: 1 }]}>{name}</Text>
      </View>
      <View style={{ flexDirection: 'row', gap: 10 }}>
        <Button style={{ flex: 1 }} variant="secondary" accessibilityLabel={`Read the ${name}`} onPress={onRead}>Read</Button>
        <Button style={{ flex: 1 }} variant="secondary" accessibilityLabel={`Save the ${name} as a PDF`} onPress={onSave}>Save PDF</Button>
      </View>
    </View>
  );
}
