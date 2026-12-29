import React from 'react';
import { Pressable, Text, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { Field } from '@/components/ui';
import { useColors } from '@/hooks/useColors';
import { type } from '@/constants/typography';

/**
 * The optional second link: the employer's own page for the same role. Closed
 * until tapped, so checking a job takes no extra step. null means closed.
 */
export function EmployerLink({ value, onChange }: { value: string | null; onChange: (value: string | null) => void }) {
  const colors = useColors();
  if (value === null) {
    return (
      <Pressable
        onPress={() => onChange('')}
        accessibilityRole="button"
        accessibilityHint="Optional. Compares the location and closing date with this ad."
        style={{ minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 6 }}
      >
        <Feather name="plus" size={15} color={colors.primary} />
        <Text style={[type.bodySemibold, { color: colors.primary }]}>Add the employer’s page</Text>
      </Pressable>
    );
  }
  return (
    <View style={{ gap: 4 }}>
      <Field
        placeholder="https://… the employer’s own job page"
        helper="Optional. We compare its location and closing date with this ad."
        value={value}
        onChangeText={onChange}
        keyboardType="url"
        autoCapitalize="none"
        autoCorrect={false}
        accessibilityLabel="Link to the employer’s own page for this job, optional"
      />
      <Pressable onPress={() => onChange(null)} accessibilityRole="button" style={{ minHeight: 44, alignSelf: 'flex-start', justifyContent: 'center' }}>
        <Text style={[type.bodySemibold, { color: colors.primary }]}>Remove the employer’s page</Text>
      </Pressable>
    </View>
  );
}
