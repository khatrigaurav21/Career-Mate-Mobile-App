import React from 'react';
import { Text, View } from 'react-native';
import type { JobDetail } from '@/lib/api';
import { useColors } from '@/hooks/useColors';
import { type } from '@/constants/typography';

export function RoleChecks({job}: {job: JobDetail}) {
  const colors = useColors();
  const checks = job.checks;
  if (!checks) return null;
  const lines = [
    checks.expired ? 'Deadline passed' : checks.soon ? 'Closes within 48 hours' : '',
    checks.deadlines.length ? 'Closing · ' + checks.deadlines.map(d=>[d.source, d.text].filter(Boolean).join(' · ')).join(' / ') : 'Closing date not found. Check the original ad.',
    checks.listing.length ? 'Listing · ' + checks.listing.join(', ') : '',
    checks.company.length ? 'Employer page · ' + checks.company.join(', ') : '',
    ...checks.risks,
    checks.previous != null && checks.previous !== job.score ? `Score changed from ${checks.previous} to ${job.score}. ${checks.change ?? ''}` : '',
    checks.possibleDuplicate ? 'Similar saved role found. Compare requisitions before applying.' : '',
  ].filter(Boolean);
  return (
    <View style={{padding: 14, gap: 6, borderRadius: 14, backgroundColor: checks.risks.length || checks.expired ? colors.warningSoft : colors.muted}}>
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
    </View>
  );
}
