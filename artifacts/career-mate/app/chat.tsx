import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Linking, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import * as Clipboard from 'expo-clipboard';
import * as WebBrowser from 'expo-web-browser';
import { Redirect, router } from 'expo-router';
import { useQueryClient } from '@tanstack/react-query';
import { Feather } from '@expo/vector-icons';
import Animated, { FadeInDown } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { KeyboardAvoidingView } from 'react-native-keyboard-controller';
import { api, blockedJobSite, isFallbackToPaste, isReadOnPhone } from '@/lib/api';
import type { CvContent, JobDetail, WorkRightsVerdict } from '@/lib/api';
import { useAuth } from '@/context/AuthContext';
import { useColors } from '@/hooks/useColors';
import { type } from '@/constants/typography';
import { TroziMark } from '@/components/TroziMark';
import { ScoreRing } from '@/components/ScoreRing';
import { CvPreview } from '@/components/DocumentPreview';
import { useReducedMotion } from '@/components/ui';
import { MIN_AD_TEXT, readEntry } from '@/lib/jobEntry';

// Trozi as a conversation. The steps are a fixed script, on purpose: the
// work-rights check must never be skipped, so the model is not choosing what to
// do next. Every step calls the same API as the screens (assess, build the CV);
// the chat only asks, shows its work, and waits for a tap before each big step.
// Slice 1 covers: ask for the job, assess it, offer and build the CV.

type Chip = { key: string; label: string; primary?: boolean };
type Msg =
  | { id: number; from: 'agent' | 'user'; kind: 'text'; text: string }
  | { id: number; from: 'agent'; kind: 'working'; label: string }
  | { id: number; from: 'agent'; kind: 'score'; job: JobDetail }
  | { id: number; from: 'agent'; kind: 'cv'; content: CvContent }
  | { id: number; from: 'agent'; kind: 'chips'; chips: Chip[] };

// Omit<Msg, 'id'> would collapse the union, so take 'id' off each member.
type NewMsg = Msg extends infer M ? (M extends { id: number } ? Omit<M, 'id'> : never) : never;

type Phase = 'ask' | 'evaluating' | 'offerCv' | 'buildingCv' | 'cvDone';

const VERDICT_HEADLINE: Record<WorkRightsVerdict, string> = {
  eligible: 'Yes, you can take this job',
  check: 'Check your visa first',
  not_eligible: 'Not allowed on your visa',
  unknown: 'Set your work rights to check',
};

export default function Chat() {
  const { session, hydrated } = useAuth();
  if (hydrated && !session) return <Redirect href="/" />;
  return <ChatBody />;
}

function ChatBody() {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const queryClient = useQueryClient();
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [phase, setPhase] = useState<Phase>('ask');
  const [draft, setDraft] = useState('');
  const idRef = useRef(0);
  const scrollRef = useRef<ScrollView>(null);
  const jobRef = useRef<{ id: string; detail: JobDetail | null; pdfUrl: string | null } | null>(null);
  const started = useRef(false);

  const add = useCallback((m: NewMsg) => {
    const id = ++idRef.current;
    setMsgs((prev) => [...prev, { ...m, id } as Msg]);
    return id;
  }, []);
  const remove = useCallback((id: number) => setMsgs((prev) => prev.filter((m) => m.id !== id)), []);
  const clearChips = useCallback(() => setMsgs((prev) => prev.filter((m) => m.kind !== 'chips')), []);
  const say = useCallback((text: string) => add({ from: 'agent', kind: 'text', text }), [add]);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    say('Hi, I’m Trozi. What job are you applying for?');
    setTimeout(() => say('Paste the link, or the text of the ad, and I’ll check it against your CV and your visa.'), 450);
  }, [say]);

  // Keep the newest message in view.
  useEffect(() => {
    const t = setTimeout(() => scrollRef.current?.scrollToEnd({ animated: true }), 60);
    return () => clearTimeout(t);
  }, [msgs]);

  const askAgain = useCallback(() => {
    jobRef.current = null;
    setPhase('ask');
    say('Paste the next job link or ad whenever you’re ready.');
  }, [say]);

  const assess = useCallback(
    async (raw: string) => {
      const read = readEntry(raw);
      if (read.kind === 'empty') return;
      add({ from: 'user', kind: 'text', text: raw.trim().length > 240 ? `${raw.trim().slice(0, 237)}…` : raw.trim() });

      if (read.kind === 'text' && read.text.length < MIN_AD_TEXT) {
        say('That looks short for a job ad. Paste the whole ad, or the link to it.');
        return;
      }
      if (read.kind === 'link' && blockedJobSite(read.url)) {
        say(`${blockedJobSite(read.url)} doesn’t let apps read its ads, so I’ll open it here for you. Tap “Use this ad” when you can see it.`);
        router.push({ pathname: '/read-ad', params: { url: read.url } });
        return;
      }

      setPhase('evaluating');
      const working = add({ from: 'agent', kind: 'working', label: 'Reading the ad and checking it against your CV and your visa. This can take a minute or two.' });
      try {
        const result =
          read.kind === 'link' ? await api.evaluateUrl(read.url) : await api.evaluateText(read.kind === 'text' ? read.text : '');
        const detail = await api.getJob(result.job_id);
        jobRef.current = { id: result.job_id, detail, pdfUrl: null };
        void queryClient.invalidateQueries({ queryKey: ['pipeline'] });
        queryClient.setQueryData(['job', result.job_id], detail);
        remove(working);

        const verdict = (detail.work_rights?.verdict ?? detail.work_rights_verdict ?? 'unknown') as WorkRightsVerdict;
        say(`Done. Here’s what I found for ${detail.title || 'this role'}${detail.company ? ` at ${detail.company}` : ''}.`);
        add({ from: 'agent', kind: 'score', job: detail });
        say('I’ve saved it to your tracker.');
        setPhase('offerCv');
        if (verdict === 'not_eligible') {
          say('This one isn’t open to your visa. I can still build a CV if you want it for reference.');
          add({ from: 'agent', kind: 'chips', chips: [{ key: 'cv', label: 'Build it anyway' }, { key: 'next', label: 'Check another job', primary: true }] });
        } else {
          say('Want me to build a CV tailored to this job?');
          add({ from: 'agent', kind: 'chips', chips: [{ key: 'cv', label: 'Yes, build my CV', primary: true }, { key: 'next', label: 'Not now' }] });
        }
      } catch (error) {
        remove(working);
        if (read.kind === 'link' && isReadOnPhone(error)) {
          say('That site blocks my server, but your phone can read it. Opening it here.');
          setPhase('ask');
          router.push({ pathname: '/read-ad', params: { url: read.url } });
          return;
        }
        setPhase('ask');
        if (read.kind === 'link' && isFallbackToPaste(error)) {
          say('I couldn’t read that link. Paste the text of the ad instead and I’ll take it from there.');
          return;
        }
        say(error instanceof Error ? `I couldn’t check that one: ${error.message}` : 'I couldn’t check that one. Try again, or paste the ad’s text.');
      }
    },
    [add, remove, say, queryClient],
  );

  const buildCv = useCallback(async () => {
    const job = jobRef.current;
    if (!job) return;
    setPhase('buildingCv');
    const working = add({ from: 'agent', kind: 'working', label: 'Building your CV. Picking your strongest matches, writing the draft, then laying it out. About a minute.' });
    try {
      const made = await api.generateCv(job.id);
      const { content } = await api.getCv(job.id);
      job.pdfUrl = made.pdf_url;
      void queryClient.invalidateQueries({ queryKey: ['job', job.id] });
      void queryClient.invalidateQueries({ queryKey: ['cv', job.id] });
      remove(working);
      say('Your CV is ready. Have a read:');
      add({ from: 'agent', kind: 'cv', content });
      if (made.warnings?.length) say(`One thing to check: ${made.warnings[0]}`);
      say('Happy with it? I can also suggest points that would make it stronger.');
      add({
        from: 'agent',
        kind: 'chips',
        chips: [
          { key: 'download', label: 'Download CV', primary: true },
          { key: 'stronger', label: 'Make it stronger' },
          { key: 'next', label: 'Check another job' },
        ],
      });
      setPhase('cvDone');
    } catch (error) {
      remove(working);
      say(error instanceof Error ? `I couldn’t build the CV: ${error.message}` : 'I couldn’t build the CV just now.');
      add({ from: 'agent', kind: 'chips', chips: [{ key: 'cv', label: 'Try again', primary: true }, { key: 'next', label: 'Check another job' }] });
      setPhase('offerCv');
    }
  }, [add, remove, say, queryClient]);

  const onChip = useCallback(
    (chip: Chip) => {
      clearChips();
      add({ from: 'user', kind: 'text', text: chip.label });
      const job = jobRef.current;
      if (chip.key === 'cv') void buildCv();
      else if (chip.key === 'next') askAgain();
      else if (chip.key === 'download' && job?.pdfUrl) {
        void WebBrowser.openBrowserAsync(job.pdfUrl).catch(() => Linking.openURL(job.pdfUrl as string));
        say('Opening your CV. Save it from there.');
        add({ from: 'agent', kind: 'chips', chips: [{ key: 'stronger', label: 'Make it stronger' }, { key: 'next', label: 'Check another job', primary: true }] });
      } else if (chip.key === 'stronger' && job) {
        say('Opening the points that would make it stronger.');
        router.push(`/job/${job.id}/cv` as never);
        add({ from: 'agent', kind: 'chips', chips: [{ key: 'download', label: 'Download CV', primary: true }, { key: 'next', label: 'Check another job' }] });
      }
    },
    [add, askAgain, buildCv, clearChips, say],
  );

  const send = () => {
    const value = draft.trim();
    if (!value || phase !== 'ask') return;
    setDraft('');
    void assess(value);
  };
  const paste = async () => {
    const copied = (await Clipboard.getStringAsync()).trim();
    if (copied) setDraft(copied);
  };

  const canType = phase === 'ask';

  return (
    <View style={{ flex: 1, backgroundColor: colors.background }}>
      <View style={{ paddingTop: insets.top + 8, paddingHorizontal: 16, paddingBottom: 10, flexDirection: 'row', alignItems: 'center', gap: 12, borderBottomWidth: 1, borderBottomColor: colors.border }}>
        <Pressable onPress={() => (router.canGoBack() ? router.back() : router.replace('/(tabs)'))} accessibilityRole="button" accessibilityLabel="Close the chat" hitSlop={10} style={{ minHeight: 44, minWidth: 44, alignItems: 'center', justifyContent: 'center' }}>
          <Feather name="arrow-left" size={22} color={colors.navy} />
        </Pressable>
        <TroziMark size={34} />
        <View style={{ flex: 1 }}>
          <Text style={[type.bodySemibold, { color: colors.navy }]}>Trozi</Text>
          <Text style={[type.labelCaption, { color: colors.mutedForeground }]}>Your application assistant</Text>
        </View>
      </View>

      <KeyboardAvoidingView behavior="padding" style={{ flex: 1 }}>
        <ScrollView ref={scrollRef} style={{ flex: 1 }} contentContainerStyle={{ padding: 16, gap: 12 }} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
          {msgs.map((m) => <Bubble key={m.id} msg={m} onChip={onChip} />)}
        </ScrollView>

        <View style={{ paddingHorizontal: 12, paddingTop: 8, paddingBottom: insets.bottom + 8, borderTopWidth: 1, borderTopColor: colors.border, backgroundColor: colors.card, flexDirection: 'row', alignItems: 'flex-end', gap: 8 }}>
          <Pressable onPress={() => void paste()} disabled={!canType} accessibilityRole="button" accessibilityLabel="Paste from clipboard" hitSlop={6} style={{ minHeight: 44, minWidth: 44, alignItems: 'center', justifyContent: 'center', opacity: canType ? 1 : 0.4 }}>
            <Feather name="clipboard" size={20} color={colors.primary} />
          </Pressable>
          <TextInput
            value={draft}
            onChangeText={setDraft}
            editable={canType}
            placeholder={canType ? 'Paste a job link or the ad…' : 'Trozi is working…'}
            placeholderTextColor={colors.mutedForeground}
            multiline
            autoCapitalize="none"
            autoCorrect={false}
            accessibilityLabel="Message Trozi"
            style={[type.bodyMd, { flex: 1, maxHeight: 120, minHeight: 44, borderRadius: 22, paddingHorizontal: 16, paddingTop: 12, paddingBottom: 12, backgroundColor: colors.muted, color: colors.foreground }]}
          />
          <Pressable onPress={send} disabled={!canType || !draft.trim()} accessibilityRole="button" accessibilityLabel="Send" style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center', opacity: canType && draft.trim() ? 1 : 0.4 }}>
            <Feather name="arrow-up" size={20} color={colors.primaryForeground} />
          </Pressable>
        </View>
      </KeyboardAvoidingView>
    </View>
  );
}

function Bubble({ msg, onChip }: { msg: Msg; onChip: (chip: Chip) => void }) {
  const colors = useColors();
  const reduced = useReducedMotion();
  const entering = reduced ? undefined : FadeInDown.duration(220);

  if (msg.kind === 'chips') {
    return (
      <Animated.View entering={entering} style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        {msg.chips.map((chip) => (
          <Pressable
            key={chip.key}
            onPress={() => onChip(chip)}
            accessibilityRole="button"
            style={({ pressed }) => ({ minHeight: 44, paddingHorizontal: 18, borderRadius: 22, alignItems: 'center', justifyContent: 'center', backgroundColor: chip.primary ? colors.primary : colors.card, borderWidth: 1, borderColor: chip.primary ? colors.primary : colors.border, opacity: pressed ? 0.8 : 1 })}
          >
            <Text style={[type.bodySemibold, { color: chip.primary ? colors.primaryForeground : colors.navy }]}>{chip.label}</Text>
          </Pressable>
        ))}
      </Animated.View>
    );
  }

  if (msg.kind === 'score') return <ScoreCard job={msg.job} />;
  if (msg.kind === 'cv') return <CvCard content={msg.content} />;

  if (msg.kind === 'working') {
    return (
      <Animated.View entering={entering} style={{ alignSelf: 'flex-start', maxWidth: '88%', flexDirection: 'row', gap: 10, alignItems: 'flex-start', padding: 14, borderRadius: 18, backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border }}>
        <Feather name="loader" size={16} color={colors.teal} style={{ marginTop: 3 }} />
        <Text style={[type.bodyMd, { color: colors.mutedForeground, flex: 1 }]}>{msg.label}</Text>
      </Animated.View>
    );
  }

  const mine = msg.from === 'user';
  return (
    <Animated.View
      entering={entering}
      style={{ alignSelf: mine ? 'flex-end' : 'flex-start', maxWidth: '88%', paddingHorizontal: 14, paddingVertical: 11, borderRadius: 18, borderBottomRightRadius: mine ? 6 : 18, borderBottomLeftRadius: mine ? 18 : 6, backgroundColor: mine ? colors.primary : colors.card, borderWidth: mine ? 0 : 1, borderColor: colors.border }}
    >
      <Text style={[type.bodyMd, { color: mine ? colors.primaryForeground : colors.foreground }]}>{msg.text}</Text>
    </Animated.View>
  );
}

function ScoreCard({ job }: { job: JobDetail }) {
  const colors = useColors();
  const verdict = (job.work_rights?.verdict ?? job.work_rights_verdict ?? 'unknown') as WorkRightsVerdict;
  const score = typeof job.score === 'number' ? job.score : null;
  const ring = verdict === 'eligible' ? colors.success : verdict === 'check' ? colors.warning : verdict === 'not_eligible' ? colors.destructive : colors.primary;
  return (
    <View style={{ alignItems: 'center', gap: 10, padding: 18, borderRadius: 22, backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border }}>
      <ScoreRing score={score} color={ring} size={168} />
      <Text style={[type.headlineSm, { color: ring, textAlign: 'center' }]}>{VERDICT_HEADLINE[verdict]}</Text>
      {job.work_rights?.summary ? <Text style={[type.bodyMd, { color: colors.mutedForeground, textAlign: 'center' }]}>{job.work_rights.summary}</Text> : null}
      <Pressable onPress={() => router.push(`/job/${job.job_id}/verdict` as never)} accessibilityRole="link" hitSlop={8} style={{ minHeight: 44, justifyContent: 'center' }}>
        <Text style={[type.bodySemibold, { color: colors.primary }]}>Why this score</Text>
      </Pressable>
    </View>
  );
}

// The CV as a card that opens a short way and expands to the whole thing.
function CvCard({ content }: { content: CvContent }) {
  const colors = useColors();
  const [open, setOpen] = useState(false);
  if (open) {
    return (
      <View style={{ gap: 8 }}>
        <CvPreview content={content} />
        <Pressable onPress={() => setOpen(false)} accessibilityRole="button" hitSlop={8} style={{ minHeight: 44, justifyContent: 'center' }}>
          <Text style={[type.bodySemibold, { color: colors.primary }]}>Show less</Text>
        </Pressable>
      </View>
    );
  }
  const firstJob = content.experience?.[0];
  return (
    <View style={{ gap: 8, padding: 16, borderRadius: 20, backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border }}>
      <Text style={[type.headlineSm, { color: colors.navy }]}>{content.name}</Text>
      {content.headline ? <Text style={[type.bodySemibold, { color: colors.teal }]}>{content.headline}</Text> : null}
      {content.summary ? <Text style={[type.bodyMd, { color: colors.foreground }]} numberOfLines={5}>{content.summary}</Text> : null}
      {firstJob ? <Text style={[type.labelCaption, { color: colors.mutedForeground }]}>{[firstJob.title, firstJob.company].filter(Boolean).join(', ')} and {Math.max(0, (content.experience?.length ?? 1) - 1)} more roles</Text> : null}
      <Pressable onPress={() => setOpen(true)} accessibilityRole="button" hitSlop={8} style={{ minHeight: 44, justifyContent: 'center' }}>
        <Text style={[type.bodySemibold, { color: colors.primary }]}>Read the full CV</Text>
      </Pressable>
    </View>
  );
}
