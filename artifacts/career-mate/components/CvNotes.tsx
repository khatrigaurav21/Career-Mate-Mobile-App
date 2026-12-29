import React from 'react';
import { Text, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import type { AdTerms as Terms, CvNotes as Notes } from '@/lib/api';
import { useColors } from '@/hooks/useColors';
import { type } from '@/constants/typography';

/**
 * What the CV doesn't print: where it matches the ad, what the ad asks for that
 * the record doesn't support, and any facts still to confirm before sending.
 */
export function CvNotes({ notes }: { notes?: Notes | null }) {
  const colors = useColors();
  if (!notes) return null;
  type Section = { icon: keyof typeof Feather.glyphMap; title: string; items: string[]; tone: string; bg: string };
  const all: Section[] = [
    { icon: 'check-circle', title: 'Strongest matches', items: notes.strongest_matches ?? [], tone: colors.success, bg: colors.successSoft },
    { icon: 'alert-circle', title: 'Not shown in your record', items: notes.unsupported_requirements ?? [], tone: colors.warning, bg: colors.warningSoft },
    { icon: 'help-circle', title: 'Check before you send', items: notes.questions ?? [], tone: colors.warning, bg: colors.warningSoft },
  ];
  const sections = all.map(section => ({
    ...section,
    items: Array.isArray(section.items)
      ? section.items.filter(item => typeof item === 'string').map(item => item.trim()).filter(Boolean)
      : [],
  })).filter(section => section.items.length > 0);
  if (sections.length === 0 && !notes.ad_terms) return null;
  return (
    <View style={{ gap: 10 }}>
      <AdTerms terms={notes.ad_terms} />
      {sections.map((s) => (
        <View key={s.title} style={{ gap: 8, padding: 14, borderRadius: 16, backgroundColor: s.bg }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <Feather name={s.icon} size={16} color={s.tone} />
            <Text style={[type.titleCard, { color: s.tone }]}>{s.title}</Text>
          </View>
          {s.items.map((item, i) => <Text key={i} style={[type.bodyMd, { color: colors.foreground }]}>{item}</Text>)}
        </View>
      ))}
    </View>
  );
}

/** Which of the employer's search words the CV now uses, and which it can't. */
export function AdTerms({ terms }: { terms?: Terms | null }) {
  const colors = useColors();
  const list = (value: unknown) => (Array.isArray(value) ? value.filter((t): t is string => typeof t === 'string') : []);
  const used = list(terms?.used);
  const missing = list(terms?.missing);
  const total = used.length + missing.length + list(terms?.unused).length;
  if (!total) return null;
  return (
    <View style={{ gap: 6, padding: 14, borderRadius: 16, backgroundColor: colors.muted }}>
      <Text style={[type.titleCard, { color: colors.navy }]}>Uses {used.length} of {total} key terms from the ad</Text>
      {used.length ? <Text style={[type.bodyMd, { color: colors.foreground }]}>{used.join(', ')}</Text> : null}
      {missing.length ? <Text style={[type.bodyMd, { color: colors.mutedForeground }]}>Left out, because your profile doesn’t show them: {missing.join(', ')}</Text> : null}
    </View>
  );
}
