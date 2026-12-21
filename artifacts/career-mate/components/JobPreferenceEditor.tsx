import React, { useState } from 'react';
import { Alert, Pressable, Text, View } from 'react-native';
import { Button, Field } from '@/components/ui';
import { type } from '@/constants/typography';
import { useAuth } from '@/context/AuthContext';
import { useColors } from '@/hooks/useColors';
import { api, type JobPreferences, type JobPreferenceDraft, parseJobPreferenceDraft } from '@/lib/api';

const modes = { remote: 'Remote', hybrid: 'Hybrid', onsite: 'On-site' };
const levels = { entry: 'Entry', mid: 'Mid', senior: 'Senior', lead: 'Lead', executive: 'Executive' };

function Options({ label, choices, value, onChange, disabled }: {
  label: string;
  choices: Record<string, string>;
  value?: string;
  onChange: (value: string) => void;
  disabled: boolean;
}) {
  const colors = useColors();
  return (
    <View style={{ gap: 6 }}>
      <Text style={[type.bodySemibold, { color: colors.navy }]}>{label}</Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }} accessibilityRole="radiogroup" accessibilityLabel={label}>
        {Object.entries({ '': 'Any', ...choices }).map(([key, text]) => {
          const selected = (value ?? '') === key;
          return (
            <Pressable key={key} disabled={disabled} onPress={() => onChange(key)}
              accessibilityRole="radio" accessibilityState={{ checked: selected, disabled }}
              accessibilityLabel={label + ', ' + text}
              style={{ minHeight: 44, paddingHorizontal: 14, justifyContent: 'center', borderRadius: 22,
                backgroundColor: selected ? colors.primary : colors.muted }}>
              <Text style={[type.bodySemibold, { color: selected ? colors.primaryForeground : colors.foreground }]}>{text}</Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

export function JobPreferenceEditor({ saved }: { saved: JobPreferences }) {
  const colors = useColors();
  const { refreshProfile } = useAuth();
  const [draft, setDraft] = useState<JobPreferenceDraft | null>(null);
  const [saving, setSaving] = useState(false);
  const summary = [
    saved.salary_floor && 'Annual base from A$' + saved.salary_floor.toLocaleString('en-AU'),
    saved.locations?.join(' or '),
    saved.work_mode && modes[saved.work_mode],
    saved.seniority && levels[saved.seniority],
    saved.excluded_roles?.length && 'Exclude titles containing “' + saved.excluded_roles.join('”, “') + '”',
  ].filter(Boolean).join(' · ');

  async function save(next: JobPreferenceDraft) {
    if (saving) return;
    try {
      const prefs = parseJobPreferenceDraft(next);
      setSaving(true);
      await api.setJobPreferences(prefs);
      await refreshProfile();
      setDraft(null);
    } catch (error) {
      Alert.alert('Check your preferences', error instanceof Error ? error.message : 'Please try again.');
    } finally {
      setSaving(false);
    }
  }

  if (!draft) return (
    <View style={{ gap: 10 }}>
      <Text style={[type.bodyMd, { color: colors.foreground }]}>{summary || 'Choose what a job needs to offer you.'}</Text>
      <Text style={[type.labelCaption, { color: colors.mutedForeground }]}>
        Saved preferences affect future evaluations only. Previous scores stay the same. A conflict caps the score at 2/5. Unclear details cap it at 3.4/5. You can still apply.
      </Text>
      <Button variant="secondary" onPress={() => setDraft({
        salary: saved.salary_floor?.toString(), locations: saved.locations?.join('\n'),
        excluded: saved.excluded_roles?.join('\n'), mode: saved.work_mode, level: saved.seniority,
      })}>{summary ? 'Edit job preferences' : 'Set job preferences'}</Button>
    </View>
  );
  return (
    <View style={{ gap: 14 }}>
      <Field label="Minimum annual base salary (AUD)" accessibilityLabel="Minimum annual base salary in Australian dollars"
        keyboardType="number-pad" value={draft.salary ?? ''} editable={!saving} placeholder="120000"
        helper="Only clearly stated AUD base pay counts. Leave blank to skip this check."
        onChangeText={salary => setDraft({ ...draft, salary })} />
      <Field label="Preferred locations" accessibilityLabel="Preferred locations" multiline
        value={draft.locations ?? ''} editable={!saving} placeholder="Darwin"
        helper="Up to five places, one per line. Leave blank to skip the location check."
        onChangeText={locations => setDraft({ ...draft, locations })} />
      <Options label="Work arrangement" choices={modes} value={draft.mode} disabled={saving}
        onChange={mode => setDraft({ ...draft, mode })} />
      <Options label="Seniority" choices={levels} value={draft.level} disabled={saving}
        onChange={level => setDraft({ ...draft, level })} />
      <Field label="Excluded job titles" accessibilityLabel="Excluded job titles" multiline
        value={draft.excluded ?? ''} editable={!saving} placeholder="Customer Service Agent"
        helper="Up to five phrases, one per line. Only whole words in the job title count."
        onChangeText={excluded => setDraft({ ...draft, excluded })} />
      <Button loading={saving} onPress={() => void save(draft)}>Save preferences</Button>
      <Button disabled={saving} variant="secondary" onPress={() => setDraft(null)}>Cancel</Button>
      {summary ? <Button disabled={saving} variant="ghost" onPress={() => Alert.alert('Clear job preferences?',
        'Your target roles and previous evaluations will stay as they are.', [
          { text: 'Cancel', style: 'cancel' },
          { text: 'Clear', style: 'destructive', onPress: () => void save({}) },
        ])}>Clear job preferences</Button> : null}
    </View>
  );
}
