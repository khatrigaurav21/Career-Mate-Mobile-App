import React from 'react';
import { Text, View } from 'react-native';
import { router } from 'expo-router';
import { Feather } from '@expo/vector-icons';
import { JobGate } from '@/components/JobGate';
import { StepScreen } from '@/components/StepScreen';
import { WorkRightsCheck } from '@/components/WorkRightsCheck';
import { getDocumentUrl } from '@/lib/api';
import { canMake } from '@/lib/pack';
import { summariseMatch } from '@/lib/reportSummary';
import type { MatchRow } from '@/lib/reportSummary';
import { useColors } from '@/hooks/useColors';
import { type } from '@/constants/typography';

// "Why this score" on one page: work rights, what matches and what doesn't.
// Something to read if you want to, never a step on the way to the documents.
export default function WhyThisScore() {
  return (
    <JobGate>
      {(job, id) => {
        const { strong, gaps, counts } = summariseMatch(job.report?.B, job.checks?.rows);
        const make = canMake(job) && !(getDocumentUrl(job, 'cv') && getDocumentUrl(job, 'cover'));
        return (
          <StepScreen
            eyebrow={[job.title, job.company].filter(Boolean).join(' · ') || 'This job'}
            title="Why this score"
            primary={make ? { label: 'Prepare my application', icon: 'arrow-right', onPress: () => router.push(`/job/${id}/prepare` as never) } : undefined}
            secondary={{ label: 'Read the full report', onPress: () => router.push(`/job/${id}/details`) }}
          >
            <WorkRightsCheck job={job} />
            <Rows title={`You match ${counts.strong}`} rows={strong} good />
            <Rows title={`Not clear from your CV: ${gaps.length}`} rows={gaps} />
            {!strong.length && !gaps.length ? <Empty /> : null}
          </StepScreen>
        );
      }}
    </JobGate>
  );
}

function Empty() {
  const colors = useColors();
  return <Text style={[type.bodyMd, { color: colors.mutedForeground }]}>The requirements weren’t broken down for this job. The full report has the detail.</Text>;
}

function Rows({ title, rows, good = false }: { title: string; rows: MatchRow[]; good?: boolean }) {
  const colors = useColors();
  if (!rows.length) return null;
  return (
    <View style={{ gap: 10, padding: 18, borderRadius: 22, backgroundColor: good ? colors.successSoft : colors.muted }}>
      <Text accessibilityRole="header" style={[type.titleCard, { color: colors.navy }]}>{title}</Text>
      {rows.map((row, i) => (
        <View key={i} style={{ flexDirection: 'row', gap: 10 }}>
          <Feather name={good ? 'check' : 'minus'} size={18} color={good ? colors.success : colors.mutedForeground} style={{ marginTop: 3 }} />
          <Text style={[type.bodyMd, { flex: 1, color: colors.foreground }]}>{row.requirement}</Text>
        </View>
      ))}
    </View>
  );
}
