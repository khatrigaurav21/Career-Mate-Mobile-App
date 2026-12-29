import React from 'react';
import {
  ActivityIndicator,
  AccessibilityInfo,
  NativeSyntheticEvent,
  Pressable,
  ScrollView,
  StyleProp,
  StyleSheet,
  Text,
  TextInput,
  TextInputKeyPressEventData,
  TextInputProps,
  TextStyle,
  View,
  ViewStyle,
} from 'react-native';
import { Feather } from '@expo/vector-icons';
import { MotiView } from 'moti';
import { TroziMark } from '@/components/TroziMark';
import { splitWarnings } from '@/lib/warningText';
import Animated, {
  cancelAnimation,
  Easing,
  runOnJS,
  useAnimatedReaction,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withSequence,
  withTiming,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useColors } from '@/hooks/useColors';

export function useReducedMotion() {
  const [reducedMotion, setReducedMotion] = React.useState(false);

  React.useEffect(() => {
    let mounted = true;
    void AccessibilityInfo.isReduceMotionEnabled().then((enabled) => {
      if (mounted) setReducedMotion(enabled);
    });
    const subscription = AccessibilityInfo.addEventListener('reduceMotionChanged', setReducedMotion);
    return () => {
      mounted = false;
      subscription.remove();
    };
  }, []);

  return reducedMotion;
}

export function MotionIndicator({ color, size = 'small' }: { color: string; size?: 'small' | 'large' }) {
  const reducedMotion = useReducedMotion();
  const pulse = useSharedValue(1);

  React.useEffect(() => {
    if (reducedMotion) {
      cancelAnimation(pulse);
      pulse.value = 1;
      return;
    }
    pulse.value = withRepeat(
      withSequence(
        withTiming(1.08, { duration: 900, easing: Easing.inOut(Easing.quad) }),
        withTiming(1, { duration: 900, easing: Easing.inOut(Easing.quad) }),
      ),
      -1,
      false,
    );
    return () => cancelAnimation(pulse);
  }, [pulse, reducedMotion]);

  const style = useAnimatedStyle(() => ({ transform: [{ scale: pulse.value }] }));
  if (reducedMotion) {
    return <Feather name="loader" size={size === 'large' ? 28 : 17} color={color} />;
  }
  return (
    <Animated.View style={style}>
      <ActivityIndicator color={color} size={size} />
    </Animated.View>
  );
}

export function OtpInput({
  value,
  onChange,
  onComplete,
  status = 'idle',
  length = 8,
}: {
  value: string;
  onChange: (value: string) => void;
  onComplete: (value: string) => void;
  status?: 'idle' | 'error';
  length?: number;
}) {
  const colors = useColors();
  const reducedMotion = useReducedMotion();
  const inputRefs = React.useRef<Array<TextInput | null>>([]);
  const shake = useSharedValue(0);
  const digits = Array.from({ length }, (_, index) => value[index] ?? '');

  React.useEffect(() => {
    if (status !== 'error' || reducedMotion) return;
    shake.value = withSequence(
      withTiming(-6, { duration: 55 }),
      withTiming(6, { duration: 55 }),
      withTiming(-4, { duration: 45 }),
      withTiming(4, { duration: 45 }),
      withTiming(0, { duration: 55 }),
    );
  }, [reducedMotion, shake, status]);

  const rowStyle = useAnimatedStyle(() => ({ transform: [{ translateX: shake.value }] }));

  const focusIndex = (index: number) => {
    inputRefs.current[index]?.focus();
  };

  const updateFrom = (index: number, raw: string) => {
    const incoming = raw.replace(/\D/g, '');
    if (!incoming) {
      onChange(value.slice(0, index) + value.slice(index + 1));
      return;
    }

    const nextDigits = value.split('');
    incoming.slice(0, length - index).split('').forEach((digit, offset) => {
      nextDigits[index + offset] = digit;
    });
    const nextValue = nextDigits.join('').slice(0, length);
    onChange(nextValue);

    const nextIndex = Math.min(index + incoming.length, length - 1);
    if (nextValue.length === length) {
      onComplete(nextValue);
    } else {
      focusIndex(nextIndex);
    }
  };

  const handleKeyPress = (index: number, event: NativeSyntheticEvent<TextInputKeyPressEventData>) => {
    if (event.nativeEvent.key !== 'Backspace' || digits[index]) return;
    const previousIndex = Math.max(0, index - 1);
    const nextValue = value.slice(0, previousIndex) + value.slice(previousIndex + 1);
    onChange(nextValue);
    focusIndex(previousIndex);
  };

  return (
    <Animated.View style={[styles.otpRow, rowStyle]}>
      {digits.map((digit, index) => (
        <MotiView
          key={`${index}-${digit || 'empty'}`}
          from={reducedMotion ? { opacity: 1, translateY: 0 } : { opacity: 0, translateY: -8 }}
          animate={{ opacity: 1, translateY: 0 }}
          transition={{ type: 'spring', damping: 16, stiffness: 220 }}
          style={[
            styles.otpCell,
            {
              backgroundColor: colors.card,
              borderColor: status === 'error' ? colors.destructive : digit ? colors.primary : colors.input,
            },
          ]}
        >
          <TextInput
            ref={(ref) => { inputRefs.current[index] = ref; }}
            value={digit}
            onChangeText={(text) => updateFrom(index, text)}
            onKeyPress={(event) => handleKeyPress(index, event)}
            onFocus={() => undefined}
            keyboardType="number-pad"
            textContentType={index === 0 ? 'oneTimeCode' : 'none'}
            autoComplete={index === 0 ? 'one-time-code' : 'off'}
            maxLength={length}
            selectTextOnFocus
            style={[styles.otpInput, { color: colors.navy }]}
            accessibilityLabel={`Code digit ${index + 1} of ${length}`}
          />
        </MotiView>
      ))}
    </Animated.View>
  );
}

export function Screen({
  children,
  scroll = true,
  contentStyle,
  topInset = true,
}: {
  children: React.ReactNode;
  scroll?: boolean;
  contentStyle?: StyleProp<ViewStyle>;
  /** False when an AppHeader above already clears the status bar. */
  topInset?: boolean;
}) {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const content = (
    <View
      style={[
        styles.screenContent,
        {
          paddingTop: (topInset ? insets.top : 0) + 20,
          paddingBottom: insets.bottom + 28,
          backgroundColor: colors.background,
        },
        contentStyle,
      ]}
    >
      {children}
    </View>
  );
  return scroll ? (
    <ScrollView
      style={{ flex: 1, backgroundColor: colors.background }}
      contentContainerStyle={{ flexGrow: 1 }}
      keyboardShouldPersistTaps="handled"
      // iOS doesn't move the page out of the keyboard's way by itself.
      automaticallyAdjustKeyboardInsets
      showsVerticalScrollIndicator={false}
    >
      {content}
    </ScrollView>
  ) : (
    <View style={{ flex: 1, backgroundColor: colors.background }}>{content}</View>
  );
}

export function BrandMark({ compact = false }: { compact?: boolean }) {
  const colors = useColors();
  return (
    <View style={styles.brandRow}>
      <TroziMark size={42} />
      {!compact && (
        <Text style={[styles.brandName, { color: colors.navy }]}>
          trozi
        </Text>
      )}
    </View>
  );
}

export function Button({
  children,
  onPress,
  variant = 'primary',
  loading = false,
  disabled = false,
  icon,
  style,
  testID,
  accessibilityLabel,
}: {
  children: React.ReactNode;
  onPress: () => void;
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger';
  loading?: boolean;
  disabled?: boolean;
  icon?: keyof typeof Feather.glyphMap;
  style?: StyleProp<ViewStyle>;
  testID?: string;
  /** For screen readers, when the visible words alone aren't enough. */
  accessibilityLabel?: string;
}) {
  const colors = useColors();
  const background =
    variant === 'primary'
      ? colors.primary
      : variant === 'secondary'
        ? colors.secondary
        : 'transparent';
  const foreground =
    variant === 'primary'
      ? colors.primaryForeground
      : variant === 'secondary'
        ? colors.secondaryForeground
        : variant === 'danger'
          ? colors.destructive
          : colors.primary;
  const actionIcon = icon ?? (variant === 'danger' ? 'trash-2' : undefined);
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ disabled: disabled || loading, busy: loading }}
      disabled={disabled || loading}
      onPress={onPress}
      style={({ pressed }) => [
        styles.button,
        {
          backgroundColor: background,
          borderWidth: variant === 'danger' ? 1 : 0,
          borderColor: variant === 'danger' ? colors.destructive : 'transparent',
          opacity: pressed || disabled ? 0.72 : 1,
          shadowColor: colors.navy,
          shadowOpacity: variant === 'primary' && !disabled ? 0.12 : 0,
          shadowRadius: 10,
          shadowOffset: { width: 0, height: 5 },
          elevation: variant === 'primary' && !disabled ? 2 : 0,
        },
        variant === 'ghost' && styles.ghostButton,
        style,
      ]}
    >
      {loading ? (
        <MotionIndicator color={foreground} />
      ) : (
        <>
          {actionIcon && <Feather name={actionIcon} size={17} color={foreground} />}
          <Text style={[styles.buttonText, { color: foreground }]}>{children}</Text>
        </>
      )}
    </Pressable>
  );
}

export function IconButton({
  icon,
  onPress,
  label,
}: {
  icon: keyof typeof Feather.glyphMap;
  onPress: () => void;
  label: string;
}) {
  const colors = useColors();
  return (
    <Pressable
      accessibilityLabel={label}
      onPress={onPress}
      hitSlop={10}
      style={({ pressed }) => [
        styles.iconButton,
        { backgroundColor: colors.card, borderColor: colors.border, opacity: pressed ? 0.6 : 1 },
      ]}
    >
      <Feather name={icon} size={21} color={colors.navy} />
    </Pressable>
  );
}

export function Field({
  label,
  helper,
  multiline = false,
  ...props
}: TextInputProps & { label?: string; helper?: string }) {
  const colors = useColors();
  return (
    <View style={styles.fieldGroup}>
      {label && <Text style={[styles.fieldLabel, { color: colors.navy }]}>{label}</Text>}
      <TextInput
        {...props}
        multiline={multiline}
        placeholderTextColor={colors.mutedForeground}
        style={[
          styles.input,
          { backgroundColor: colors.card, borderColor: colors.input, color: colors.foreground },
          multiline && styles.multilineInput,
          props.style,
        ]}
      />
      {helper && <Text style={[styles.helper, { color: colors.mutedForeground }]}>{helper}</Text>}
    </View>
  );
}

export function SectionEyebrow({ children }: { children: React.ReactNode }) {
  const colors = useColors();
  return <Text style={[styles.eyebrow, { color: colors.primary }]}>{children}</Text>;
}

export function PageHeader({
  eyebrow,
  title,
  subtitle,
  onBack,
}: {
  eyebrow: string;
  title: string;
  subtitle?: string;
  onBack?: () => void;
}) {
  const colors = useColors();
  return (
    <View style={styles.pageHeader}>
      {onBack && <IconButton icon="arrow-left" onPress={onBack} label="Go back" />}
      <View style={styles.pageHeaderCopy}>
        <SectionEyebrow>{eyebrow}</SectionEyebrow>
        <Text style={[styles.pageTitle, { color: colors.navy }]}>{title}</Text>
        {subtitle && <Text style={[styles.pageSubtitle, { color: colors.mutedForeground }]}>{subtitle}</Text>}
      </View>
    </View>
  );
}

export function ChoiceTile({
  icon,
  label,
  caption,
  selected,
  onPress,
}: {
  icon: keyof typeof Feather.glyphMap;
  label: string;
  caption: string;
  selected: boolean;
  onPress: () => void;
}) {
  const colors = useColors();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected }}
      onPress={onPress}
      style={({ pressed }) => [
        styles.choiceTile,
        {
          borderColor: selected ? colors.primary : colors.border,
          backgroundColor: selected ? colors.card : colors.background,
          opacity: pressed ? 0.76 : 1,
        },
      ]}
    >
      <View style={[styles.choiceIcon, { backgroundColor: selected ? colors.primary : colors.muted }]}>
        <Feather name={icon} size={18} color={selected ? colors.primaryForeground : colors.mutedForeground} />
      </View>
      <Text style={[styles.choiceLabel, { color: selected ? colors.navy : colors.mutedForeground }]}>{label}</Text>
      <Text style={[styles.choiceCaption, { color: colors.mutedForeground }]}>{caption}</Text>
    </Pressable>
  );
}

export function StatusChip({ children, tone = 'neutral' }: { children: React.ReactNode; tone?: 'success' | 'warning' | 'neutral' }) {
  const colors = useColors();
  const background = tone === 'success' ? colors.successSoft : tone === 'warning' ? colors.warningSoft : colors.muted;
  const foreground = tone === 'success' ? colors.success : tone === 'warning' ? colors.warning : colors.mutedForeground;
  return (
    <View style={[styles.statusChip, { backgroundColor: background }]}>
      <Text style={[styles.statusChipText, { color: foreground }]}>{children}</Text>
    </View>
  );
}

export function LoadingState({ title, detail }: { title: string; detail: string }) {
  const colors = useColors();
  const reducedMotion = useReducedMotion();
  const pulse = useSharedValue(1);

  React.useEffect(() => {
    if (reducedMotion) {
      cancelAnimation(pulse);
      pulse.value = 1;
      return;
    }
    pulse.value = withRepeat(
      withSequence(
        withTiming(1.04, { duration: 1200, easing: Easing.inOut(Easing.quad) }),
        withTiming(1, { duration: 1200, easing: Easing.inOut(Easing.quad) }),
      ),
      -1,
      false,
    );
    return () => cancelAnimation(pulse);
  }, [pulse, reducedMotion]);

  const orbStyle = useAnimatedStyle(() => ({ transform: [{ scale: pulse.value }] }));

  return (
    <View style={styles.loadingState}>
      <Animated.View style={[styles.loadingOrb, { backgroundColor: colors.accent }, orbStyle]}>
        <MotionIndicator color={colors.teal} size="large" />
      </Animated.View>
      <Text style={[styles.loadingTitle, { color: colors.navy }]}>{title}</Text>
      <Text style={[styles.loadingDetail, { color: colors.mutedForeground }]}>{detail}</Text>
    </View>
  );
}

export type ProgressStep = { label: string; estimatedMs: number };

export function SegmentedProgress({
  steps,
  complete = false,
}: {
  steps: ProgressStep[];
  complete?: boolean;
}) {
  const colors = useColors();
  const reducedMotion = useReducedMotion();
  const [elapsed, setElapsed] = React.useState(0);
  const startedAt = React.useRef(Date.now());
  const total = steps.reduce((sum, step) => sum + Math.max(step.estimatedMs, 1), 0);

  React.useEffect(() => {
    startedAt.current = Date.now();
    setElapsed(0);
    if (complete) return;
    const interval = setInterval(() => {
      setElapsed(Date.now() - startedAt.current);
    }, reducedMotion ? 350 : 120);
    return () => clearInterval(interval);
  }, [complete, reducedMotion, steps]);

  const effectiveElapsed = complete ? total : Math.min(elapsed, total * 0.98);
  let remaining = effectiveElapsed;
  const fills = steps.map((step) => {
    const duration = Math.max(step.estimatedMs, 1);
    const fill = Math.min(1, Math.max(0, remaining / duration));
    remaining -= duration;
    return fill;
  });
  const activeIndex = complete ? -1 : Math.max(0, fills.findIndex((fill) => fill < 1));
  const activeLabel = steps[activeIndex === -1 ? steps.length - 1 : activeIndex]?.label;

  return (
    <View style={styles.progressGroup}>
      <View style={styles.progressTrackRow}>
        {steps.map((step, index) => {
          const fill = fills[index] ?? 0;
          const finished = complete || fill >= 1;
          const active = !finished && index === activeIndex;
          return (
            <View key={step.label} style={[styles.progressSegment, { backgroundColor: colors.muted }]}>
              <MotiView
                animate={{ width: `${Math.max(finished ? 100 : active ? fill * 100 : 0, active && fill > 0 ? 4 : 0)}%` }}
                transition={{ type: 'timing', duration: reducedMotion ? 0 : 180 }}
                style={[styles.progressFill, { backgroundColor: finished ? colors.teal : colors.primary }]}
              />
            </View>
          );
        })}
      </View>
      <View style={styles.progressLabelRow}>
        <Text style={[styles.progressLabel, { color: colors.accentForeground }]}>
          {complete ? 'Ready' : activeLabel}
        </Text>
        <Text style={[styles.progressMeta, { color: colors.mutedForeground }]}>
          {complete ? 'Complete' : `${Math.min(100, Math.round((effectiveElapsed / total) * 100))}%`}
        </Text>
      </View>
    </View>
  );
}

export function LoadingNotice({
  title,
  detail,
  steps,
}: {
  title: string;
  detail: string;
  steps: ProgressStep[];
}) {
  const colors = useColors();
  return (
    <View style={[styles.loadingNotice, { backgroundColor: colors.accent }]}>
      <View style={styles.loadingNoticeCopy}>
        <Text style={[styles.loadingNoticeTitle, { color: colors.accentForeground }]}>{title}</Text>
        <Text style={[styles.loadingNoticeDetail, { color: colors.mutedForeground }]}>{detail}</Text>
        <SegmentedProgress steps={steps} />
      </View>
    </View>
  );
}

export function AnimatedSection({
  open,
  children,
}: {
  open: boolean;
  children: React.ReactNode;
}) {
  const reducedMotion = useReducedMotion();

  // mount-on-open instead of measuring and animating height: the measured
  // version rendered at zero height in the Android release build, so every
  // section opened empty.
  if (!open) return null;

  return (
    <MotiView
      from={reducedMotion ? { opacity: 1, translateY: 0 } : { opacity: 0, translateY: -6 }}
      animate={{ opacity: 1, translateY: 0 }}
      transition={{ type: 'timing', duration: reducedMotion ? 0 : 220 }}
      style={styles.animatedSection}
    >
      {children}
    </MotiView>
  );
}

export function ErrorNotice({
  message,
  onRetry,
}: {
  message: string;
  onRetry?: () => void;
}) {
  const colors = useColors();
  return (
    <View style={[styles.errorBox, { backgroundColor: colors.card, borderColor: colors.destructive }]}>
      <Feather name="alert-circle" size={18} color={colors.destructive} />
      <View style={{ flex: 1, gap: 6 }}>
        <Text style={[styles.errorText, { color: colors.foreground }]}>{message}</Text>
        {onRetry && (
          <Pressable onPress={onRetry}>
            <Text style={[styles.retryText, { color: colors.primary }]}>Try again</Text>
          </Pressable>
        )}
      </View>
    </View>
  );
}

export function ScoreRing({
  score,
  size = 74,
  mutedColor,
}: {
  score: number | null;
  size?: number;
  mutedColor?: string;
}) {
  const colors = useColors();
  const reducedMotion = useReducedMotion();
  const animatedScore = useSharedValue(score ?? 0);
  const [displayScore, setDisplayScore] = React.useState<number | null>(score === null ? null : 0);
  const tone = score === null ? colors.mutedForeground : score >= 4 ? colors.success : score >= 2.8 ? colors.warning : colors.destructive;

  React.useEffect(() => {
    if (score === null) {
      cancelAnimation(animatedScore);
      animatedScore.value = 0;
      setDisplayScore(null);
      return;
    }
    if (reducedMotion) {
      animatedScore.value = score;
      setDisplayScore(score);
      return;
    }
    animatedScore.value = 0;
    setDisplayScore(0);
    animatedScore.value = withTiming(score, {
      duration: size >= 90 ? 650 : 420,
      easing: Easing.out(Easing.cubic),
    });
  }, [animatedScore, reducedMotion, score, size]);

  useAnimatedReaction(
    () => animatedScore.value,
    (current) => {
      runOnJS(setDisplayScore)(current);
    },
  );

  return (
    <View
      style={[
        styles.scoreRing,
        { width: size, height: size, borderRadius: size / 2, borderColor: tone },
      ]}
    >
      <Text style={[styles.scoreNumber, { color: tone, fontSize: size * 0.31 }]}>
        {displayScore === null ? '—' : displayScore.toFixed(1)}
      </Text>
      <Text style={[styles.scoreOutOf, { color: mutedColor ?? colors.mutedForeground }]}>out of 5</Text>
    </View>
  );
}

/**
 * "4.8/5" on one line for badges and lists: the number, then "/5" smaller,
 * lighter and on the same baseline, with no space. One look everywhere the
 * score appears next to other text (the ring above stacks "out of 5" instead,
 * since a circle is too narrow for it inline).
 */
export function ScoreFraction({
  score,
  color,
  numberStyle,
}: {
  score: number | null;
  color: string;
  numberStyle?: StyleProp<TextStyle>;
}) {
  const flat = StyleSheet.flatten(numberStyle) ?? {};
  const size = typeof flat.fontSize === 'number' ? flat.fontSize : 16;
  return (
    <Text style={[numberStyle, { color, fontVariant: ['tabular-nums'] }]}>
      {score === null ? '—' : score.toFixed(1)}
      {score === null ? null : (
        <Text style={{ color, opacity: 0.7, fontFamily: 'PlusJakartaSans_600SemiBold', fontSize: Math.round(size * 0.58) }}>/5</Text>
      )}
    </Text>
  );
}

export function WarningList({ warnings }: { warnings: string[] }) {
  const colors = useColors();
  const [open, setOpen] = React.useState(false);
  if (!warnings.length) return null;
  const { facts, wording } = splitWarnings(warnings);
  const label = `${wording.length} line${wording.length === 1 ? ' was' : 's were'} reworded beyond your CV’s own words`;
  return (
    <View style={[styles.warningBox, { backgroundColor: colors.card, borderColor: colors.amber }]}>
      <View style={styles.warningHeading}>
        <Feather name="info" size={16} color={colors.amber} />
        <Text style={[styles.warningTitle, { color: colors.foreground }]}>A note from Trozi</Text>
      </View>
      {wording.length ? (
        <Pressable onPress={() => setOpen(!open)} accessibilityRole="button" accessibilityState={{ expanded: open }} accessibilityLabel={`${label}. ${open ? 'Hide them' : 'See them'}`} style={{ minHeight: 44, justifyContent: 'center' }}>
          <Text style={[styles.warningText, { color: colors.mutedForeground }]}>
            {label}. <Text style={{ color: colors.primary }}>{open ? 'Hide them' : 'Check they’re true'}</Text>
          </Text>
        </Pressable>
      ) : null}
      {[...facts, ...(open ? wording : [])].map((warning, index) => (
        <Text key={`${warning}-${index}`} style={[styles.warningText, { color: colors.mutedForeground }]}>
          {warning}
        </Text>
      ))}
    </View>
  );
}

export const styles = StyleSheet.create({
  screenContent: { paddingHorizontal: 20, gap: 20 },
  brandRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  brandName: { fontSize: 23, fontFamily: 'PlusJakartaSans_700Bold', letterSpacing: -0.8 },
  button: { minHeight: 52, borderRadius: 18, paddingHorizontal: 18, alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: 8 },
  ghostButton: { paddingHorizontal: 6, minHeight: 40 },
  buttonText: { fontFamily: 'PlusJakartaSans_600SemiBold', fontSize: 16 },
  iconButton: { width: 44, height: 44, borderRadius: 14, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  fieldGroup: { gap: 8 },
  fieldLabel: { fontFamily: 'PlusJakartaSans_600SemiBold', fontSize: 14, letterSpacing: 0.1 },
  input: { minHeight: 54, borderWidth: 1, borderRadius: 18, paddingHorizontal: 16, paddingVertical: 14, fontFamily: 'PlusJakartaSans_400Regular', fontSize: 16 },
  multilineInput: { minHeight: 145, textAlignVertical: 'top', lineHeight: 24 },
  helper: { fontFamily: 'PlusJakartaSans_400Regular', fontSize: 12, lineHeight: 18 },
  eyebrow: { fontFamily: 'PlusJakartaSans_700Bold', fontSize: 12, lineHeight: 16, letterSpacing: 0.8, textTransform: 'uppercase' },
  pageHeader: { flexDirection: 'row', alignItems: 'flex-start', gap: 10 },
  pageHeaderCopy: { flex: 1, gap: 4, paddingTop: 2 },
  pageTitle: { fontFamily: 'PlusJakartaSans_700Bold', fontSize: 28, lineHeight: 34, letterSpacing: -0.7 },
  pageSubtitle: { fontFamily: 'PlusJakartaSans_400Regular', fontSize: 16, lineHeight: 24, marginTop: 2 },
  choiceTile: { flex: 1, minHeight: 124, borderRadius: 18, borderWidth: 1, padding: 12, justifyContent: 'space-between', gap: 7 },
  choiceIcon: { width: 34, height: 34, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  choiceLabel: { fontFamily: 'PlusJakartaSans_600SemiBold', fontSize: 14, lineHeight: 18 },
  choiceCaption: { fontFamily: 'PlusJakartaSans_400Regular', fontSize: 12, lineHeight: 16 },
  statusChip: { alignSelf: 'flex-start', paddingHorizontal: 10, paddingVertical: 4, borderRadius: 99 },
  statusChipText: { fontFamily: 'PlusJakartaSans_600SemiBold', fontSize: 12, lineHeight: 16, letterSpacing: 0.2 },
  loadingState: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingVertical: 90, gap: 14 },
  loadingOrb: { width: 80, height: 80, borderRadius: 40, alignItems: 'center', justifyContent: 'center' },
  loadingTitle: { fontFamily: 'PlusJakartaSans_700Bold', fontSize: 21, textAlign: 'center' },
  loadingDetail: { fontFamily: 'PlusJakartaSans_400Regular', fontSize: 14, textAlign: 'center', lineHeight: 21, maxWidth: 300 },
  loadingNotice: { borderRadius: 16, padding: 15, flexDirection: 'row', alignItems: 'center', gap: 12 },
  loadingNoticeCopy: { flex: 1, gap: 5 },
  loadingNoticeTitle: { fontFamily: 'PlusJakartaSans_600SemiBold', fontSize: 14 },
  loadingNoticeDetail: { fontFamily: 'PlusJakartaSans_400Regular', fontSize: 14, lineHeight: 20 },
  progressGroup: { marginTop: 5, gap: 7 },
  progressTrackRow: { flexDirection: 'row', gap: 5 },
  progressSegment: { flex: 1, height: 6, borderRadius: 99, overflow: 'hidden' },
  progressFill: { height: '100%', borderRadius: 99 },
  progressLabelRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  progressLabel: { flex: 1, fontFamily: 'PlusJakartaSans_600SemiBold', fontSize: 12, lineHeight: 16 },
  progressMeta: { fontFamily: 'PlusJakartaSans_500Medium', fontSize: 12, lineHeight: 16 },
  animatedSection: { overflow: 'hidden' },
  errorBox: { borderWidth: 1, borderRadius: 15, padding: 14, flexDirection: 'row', gap: 10 },
  errorText: { fontFamily: 'PlusJakartaSans_400Regular', fontSize: 14, lineHeight: 20 },
  retryText: { fontFamily: 'PlusJakartaSans_600SemiBold', fontSize: 14 },
  scoreRing: { borderWidth: 6, alignItems: 'center', justifyContent: 'center' },
  scoreNumber: { fontFamily: 'PlusJakartaSans_700Bold', fontVariant: ['tabular-nums'] },
  scoreOutOf: { fontFamily: 'PlusJakartaSans_600SemiBold', fontSize: 12, lineHeight: 16, marginTop: 1 },
  otpRow: { flexDirection: 'row', justifyContent: 'space-between', gap: 7 },
  otpCell: { flex: 1, maxWidth: 44, height: 56, borderWidth: 1.5, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  otpInput: { alignSelf: 'stretch', height: 53, textAlign: 'center', fontFamily: 'PlusJakartaSans_700Bold', fontSize: 21, padding: 0 },
  warningBox: { borderWidth: 1, borderRadius: 15, padding: 14, gap: 8 },
  warningHeading: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  warningTitle: { fontFamily: 'PlusJakartaSans_600SemiBold', fontSize: 14 },
  warningText: { fontFamily: 'PlusJakartaSans_400Regular', fontSize: 14, lineHeight: 20, paddingLeft: 24 },
});
