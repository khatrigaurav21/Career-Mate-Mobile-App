import { CvReview, draftFrom } from '@/components/CvReview';
import { StepScreen } from '@/components/StepScreen';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import * as Clipboard from 'expo-clipboard';
import { savePdf } from '@/lib/savePdf';
import { RoleChecks } from '@/components/RoleChecks';
import { EmployerLink } from '@/components/EmployerLink';
import { Redirect, router, useLocalSearchParams } from 'expo-router';
import { useQueryClient } from '@tanstack/react-query';
import { Feather } from '@expo/vector-icons';
import Animated, { FadeInDown } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { KeyboardAvoidingView } from 'react-native-keyboard-controller';
import { api, blockedJobSite, getDocumentUrl, isFallbackToPaste, isReadOnPhone, isStaleLogin } from '@/lib/api';
import { warningText } from '@/lib/warningText';
import { askForExample, canPrepare } from '@/lib/pack';
import type { ApplicationAnswer, CvContent, JobDetail, LetterContent } from '@/lib/api';
import { useAuth } from '@/context/AuthContext';
import { useColors } from '@/hooks/useColors';
import { type } from '@/constants/typography';
import { TroziMark } from '@/components/TroziMark';
import { ScoreRing } from '@/components/ScoreRing';
import { CvPreview, LetterPreview } from '@/components/DocumentPreview';
import { useReducedMotion } from '@/components/ui';
import { MIN_AD_TEXT, readEmployerLink, readEntry } from '@/lib/jobEntry';

// Trozi as a conversation. The steps are a fixed script, on purpose: the
// work-rights check must never be skipped, so the model is not choosing what to
// do next. Every step calls the same API as the screens; the chat only asks,
// shows its work, and waits for a tap before each big step.
//
// The script: ask for the job -> assess (score card) -> CV -> cover letter ->
// application questions -> the package -> mark as applied -> interview prep.

// keep: the chip does something (a download) without moving the conversation on,
// so the buttons stay put.
type Chip = { key: string; label: string; primary?: boolean; keep?: boolean };
type Pack = { cv: boolean; letter: boolean; answers: number };
type Msg =
  | { id: number; from: 'agent' | 'user'; kind: 'text'; text: string }
  | { id: number; from: 'agent'; kind: 'working'; label: string }
  | { id: number; from: 'agent'; kind: 'score'; job: JobDetail }
  | { id: number; from: 'agent'; kind: 'cv'; content: CvContent }
  | { id: number; from: 'agent'; kind: 'letter'; content: LetterContent }
  | { id: number; from: 'agent'; kind: 'answer'; answer: ApplicationAnswer }
  | { id: number; from: 'agent'; kind: 'package'; pack: Pack }
  | { id: number; from: 'agent'; kind: 'chips'; chips: Chip[] };

// Omit<Msg, 'id'> would collapse the union, so take 'id' off each member.
type NewMsg = Msg extends infer M ? (M extends { id: number } ? Omit<M, 'id'> : never) : never;

// ask: waiting for a job. question: waiting for an application question.
// busy: Trozi is working. idle: waiting for a tap on the buttons.
type Phase = 'ask' | 'question' | 'busy' | 'idle';

type Progress = {
  id: string;
  cvUrl: string | null;
  letterUrl: string | null;
  answers: number;
  questionsDone: boolean;
  applied: boolean;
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
  // Set when the in-app reader hands a Seek/Indeed job back to this chat.
  const { job: resumeJob } = useLocalSearchParams<{ job?: string }>();
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [phase, setPhase] = useState<Phase>('ask');
  const [draft, setDraft] = useState('');
  // The employer's own page for the next job, optional. null until asked for.
  const [employer, setEmployer] = useState<string | null>(null);
  const [review,setReview]=useState<{error:unknown;job:string} | null>(null);
  const idRef = useRef(0);
  const scrollRef = useRef<ScrollView>(null);
  const progress = useRef<Progress | null>(null);
  const started = useRef(false);
  const resumed = useRef<string | null>(null);

  const add = useCallback((m: NewMsg) => {
    const id = ++idRef.current;
    setMsgs((prev) => [...prev, { ...m, id } as Msg]);
    return id;
  }, []);
  const remove = useCallback((id: number) => setMsgs((prev) => prev.filter((m) => m.id !== id)), []);
  const clearChips = useCallback(() => setMsgs((prev) => prev.filter((m) => m.kind !== 'chips')), []);
  const say = useCallback((text: string) => add({ from: 'agent', kind: 'text', text }), [add]);
  const chips = useCallback((list: Chip[]) => { add({ from: 'agent', kind: 'chips', chips: list }); setPhase('idle'); }, [add]);

  // Keep the newest message in view.
  useEffect(() => {
    const t = setTimeout(() => scrollRef.current?.scrollToEnd({ animated: true }), 60);
    return () => clearTimeout(t);
  }, [msgs]);

  const refreshJob = useCallback((id: string) => {
    void queryClient.invalidateQueries({ queryKey: ['job', id] });
    void queryClient.invalidateQueries({ queryKey: ['pipeline'] });
  }, [queryClient]);

  // What to offer next, from what is already done: CV, then letter, then
  // application questions, then the package.
  const offerNext = useCallback(() => {
    const p = progress.current;
    if (!p) return;
    if (!p.cvUrl) {
      chips([{ key: 'cv', label: 'Yes, build my CV', primary: true }, { key: 'next', label: 'Not now' }]);
    } else if (!p.letterUrl) {
      say('Want me to write the cover letter too?');
      chips([
        { key: 'letter', label: 'Write my cover letter', primary: true },
        { key: 'dl-cv', label: 'Download CV', keep: true },
        { key: 'stronger-cv', label: 'Make the CV stronger', keep: true },
        { key: 'skip-letter', label: 'Skip the letter' },
      ]);
    } else if (!p.questionsDone) {
      say('Does the application form have any questions you’d like help with, like “Why do you want this job?”');
      chips([{ key: 'q-yes', label: 'Yes, I have one', primary: true }, { key: 'q-no', label: 'No, that’s all' }]);
    } else {
      wrapUp();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chips, say]);

  const wrapUp = useCallback(() => {
    const p = progress.current;
    if (!p) return;
    say('That’s everything for this one. Here’s your package:');
    add({ from: 'agent', kind: 'package', pack: { cv: !!p.cvUrl, letter: !!p.letterUrl, answers: p.answers } });
    if (p.applied) {
      say('It’s marked as applied in your tracker. Come back when you get an interview and I’ll prepare you.');
      chips([{ key: 'prep', label: 'Interview prep', primary: true }, { key: 'next', label: 'Check another job' }]);
    } else {
      say('Apply when you’re ready, then tell me and I’ll track it. If you get an interview, come back and I’ll prepare you.');
      chips([
        { key: 'apply', label: 'Open the application', primary: true },
        { key: 'applied', label: 'I’ve applied' },
        ...(p.cvUrl ? [{ key: 'dl-cv', label: 'Download CV', keep: true }] : []),
        ...(p.letterUrl ? [{ key: 'dl-letter', label: 'Download letter', keep: true }] : []),
        { key: 'prep', label: 'Interview prep' },
        { key: 'next', label: 'Check another job' },
      ]);
    }
  }, [add, chips, say]);

  const present = useCallback(
    (detail: JobDetail) => {
      const cvUrl = getDocumentUrl(detail, 'cv');
      const letterUrl = getDocumentUrl(detail, 'cover');
      progress.current = { id: detail.job_id, cvUrl, letterUrl, answers: 0, questionsDone: false, applied: detail.status !== 'evaluated' };
      setEmployer(null);
      queryClient.setQueryData(['job', detail.job_id], detail);
      void queryClient.invalidateQueries({ queryKey: ['pipeline'] });
      say(`Done. Here’s what I found for ${detail.title || 'this role'}${detail.company ? ` at ${detail.company}` : ''}.`);
      add({ from: 'agent', kind: 'score', job: detail });
      say('I’ve saved it to your tracker.');
      if (!canPrepare(detail) || askForExample(detail)) {
        chips([{key:'pack', label:askForExample(detail) ? 'Answer one question' : 'Review this job', primary:true, keep:true},
          {key:'next', label:'Check another job'}]);
      } else {
        if (!cvUrl) say('Want me to build a CV tailored to this job?');
        offerNext();
      }
    },
    [add, chips, offerNext, say, queryClient],
  );

  const askAgain = useCallback(() => {
    progress.current = null;
    setPhase('ask');
    say('Paste the next job link or ad whenever you’re ready.');
  }, [say]);

  // First message, or carrying on with a job handed back from the reader.
  useEffect(() => {
    if (resumeJob) {
      if (resumed.current === resumeJob) return;
      resumed.current = resumeJob;
      started.current = true;
      setPhase('busy');
      const working = add({ from: 'agent', kind: 'working', label: 'Got the ad. Checking it against your CV and your visa.' });
      void api.getJob(resumeJob).then(
        (detail) => { remove(working); present(detail); },
        () => { remove(working); say('I couldn’t open that job. Paste the link or ad again.'); setPhase('ask'); },
      );
      return;
    }
    if (started.current) return;
    started.current = true;
    say('Hi, I’m Trozi. What job are you applying for?');
    setTimeout(() => say('Paste the link, or the text of the ad, and I’ll check it against your CV and your visa.'), 450);
  }, [resumeJob, add, remove, say, present]);

  const assess = useCallback(
    async (raw: string, employerUrl?: string) => {
      const forReader = employerUrl ? { employer: employerUrl } : {};
      const read = readEntry(raw);
      if (read.kind === 'empty') return;
      add({ from: 'user', kind: 'text', text: raw.trim().length > 240 ? `${raw.trim().slice(0, 237)}…` : raw.trim() });

      if (read.kind === 'text' && read.text.length < MIN_AD_TEXT) {
        say('That looks short for a job ad. Paste the whole ad, or the link to it.');
        return;
      }
      if (read.kind === 'link' && blockedJobSite(read.url)) {
        say(`${blockedJobSite(read.url)} doesn’t let apps read its ads, so I’ll open it here for you. Tap “Use this ad” when you can see it, and I’ll carry on.`);
        router.push({ pathname: '/read-ad', params: { url: read.url, chat: '1', ...forReader } });
        return;
      }

      setPhase('busy');
      const working = add({ from: 'agent', kind: 'working', label: 'Reading the ad and checking it against your CV and your visa. This can take a minute or two.' });
      try {
        const result = read.kind === 'link' ? await api.evaluateUrl(read.url, undefined, employerUrl) : await api.evaluateText(read.kind === 'text' ? read.text : '', employerUrl);
        const detail = await api.getJob(result.job_id);
        remove(working);
        present(detail);
      } catch (error) {
        if (isStaleLogin(error)) return;
        remove(working);
        if (read.kind === 'link' && isReadOnPhone(error)) {
          say('That site blocks my server, but your phone can read it. Opening it here.');
          setPhase('ask');
          router.push({ pathname: '/read-ad', params: { url: read.url, chat: '1', ...forReader } });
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
    [add, remove, say, present],
  );

  const buildCv = useCallback(async () => {
    const p = progress.current;
    if (!p) return;
    setPhase('busy');
    const working = add({ from: 'agent', kind: 'working', label: 'Building your CV. Picking your strongest matches, writing the draft, then laying it out. About a minute.' });
    try {
      const made = await api.generateCv(p.id);
      p.cvUrl = made.pdf_url;
      const { content } = await api.getCv(p.id);
      refreshJob(p.id);
      remove(working);
      say('Your CV is ready. Have a read:');
      add({ from: 'agent', kind: 'cv', content });
      const check = warningText(made.warnings);
      if (check) say(check);
      offerNext();
    } catch (error) {
      remove(working);
      if (draftFrom(error)) {
        setReview({error,job:p.id});
        return;
      }
      if (p.cvUrl) {
        refreshJob(p.id);
        say('Your CV was saved. Reopen the job to read it.');
        chips([{key:'pack',label:'Open job',keep:true,primary:true},{key:'next',label:'Check another job'}]);
        return;
      }
      say(error instanceof Error ? `I couldn’t build the CV: ${error.message}` : 'I couldn’t build the CV just now.');
      chips([{ key: 'cv', label: 'Try again', primary: true }, { key: 'next', label: 'Check another job' }]);
    }
  }, [add, chips, offerNext, refreshJob, remove, say]);

  const buildLetter = useCallback(async () => {
    const p = progress.current;
    if (!p) return;
    setPhase('busy');
    const working = add({ from: 'agent', kind: 'working', label: 'Writing your cover letter from your CV and what this job asks for. About a minute.' });
    try {
      const made = await api.generateCoverLetter(p.id);
      const { content } = await api.getCoverLetter(p.id);
      p.letterUrl = made.pdf_url;
      refreshJob(p.id);
      remove(working);
      say('Your cover letter is ready. Have a read:');
      add({ from: 'agent', kind: 'letter', content });
      const check = warningText(made.warnings);
      if (check) say(check);
      chips([
        { key: 'continue', label: 'Looks good, continue', primary: true },
        { key: 'dl-letter', label: 'Download letter', keep: true },
        { key: 'stronger-letter', label: 'Make it stronger', keep: true },
      ]);
    } catch (error) {
      remove(working);
      say(error instanceof Error ? `I couldn’t write the letter: ${error.message}` : 'I couldn’t write the letter just now.');
      chips([{ key: 'letter', label: 'Try again', primary: true }, { key: 'skip-letter', label: 'Skip the letter' }]);
    }
  }, [add, chips, refreshJob, remove, say]);

  const draftQuestion = useCallback(
    async (question: string) => {
      const p = progress.current;
      if (!p) return;
      add({ from: 'user', kind: 'text', text: question.length > 240 ? `${question.slice(0, 237)}…` : question });
      setPhase('busy');
      const working = add({ from: 'agent', kind: 'working', label: 'Drafting an answer from your CV, so it only claims what you can back up.' });
      try {
        const { answer } = await api.draftAnswer(p.id, question);
        p.answers += 1;
        remove(working);
        add({ from: 'agent', kind: 'answer', answer });
        chips([{ key: 'q-yes', label: 'Another question', primary: true }, { key: 'q-no', label: 'That’s all' }]);
      } catch (error) {
        remove(working);
        say(error instanceof Error ? `I couldn’t draft that: ${error.message}` : 'I couldn’t draft that answer. Try the question again.');
        setPhase('question');
      }
    },
    [add, chips, remove, say],
  );

  const onChip = useCallback(
    (chip: Chip) => {
      const p = progress.current;
      if (chip.keep) {
        if (chip.key === 'pack' && p) router.push(`/job/${p.id}` as never);
        else if (chip.key === 'dl-cv' && p) void savePdf(p.id,'cv');
        else if (chip.key === 'dl-letter' && p) void savePdf(p.id,'cover');
        else if (chip.key === 'stronger-cv' && p) router.push(`/job/${p.id}/cv` as never);
        else if (chip.key === 'stronger-letter' && p) router.push(`/job/${p.id}/letter` as never);
        return;
      }
      clearChips();
      add({ from: 'user', kind: 'text', text: chip.label });
      switch (chip.key) {
        case 'cv': void buildCv(); break;
        case 'letter': void buildLetter(); break;
        case 'skip-letter':
          say('No problem, we’ll leave the letter. Does the application form have any questions you’d like help with?');
          chips([{ key: 'q-yes', label: 'Yes, I have one', primary: true }, { key: 'q-no', label: 'No, that’s all' }]);
          break;
        case 'continue': offerNext(); break;
        case 'q-yes': say('Paste the question and I’ll draft an answer.'); setPhase('question'); break;
        case 'q-no': if (p) p.questionsDone = true; wrapUp(); break;
        case 'apply': if (p) router.push(`/job/${p.id}/apply` as never); chips([{ key: 'applied', label: 'I’ve applied', primary: true }, { key: 'next', label: 'Check another job' }]); break;
        case 'applied':
          if (p) {
            setPhase('busy');
            void api.setJobStatus(p.id, 'applied').then(
              () => { p.applied = true; refreshJob(p.id); say('Marked as applied in your tracker. Good luck. If you get an interview, come back and I’ll prepare you.'); chips([{ key: 'prep', label: 'Interview prep', primary: true }, { key: 'next', label: 'Check another job' }]); },
              () => { say('I couldn’t update the tracker just now. You can set it from the job’s page.'); chips([{ key: 'next', label: 'Check another job', primary: true }]); },
            );
          }
          break;
        case 'prep':
          if (p) router.push(`/prep/${p.id}` as never);
          chips([{ key: 'next', label: 'Check another job', primary: true }]);
          break;
        case 'next': askAgain(); break;
      }
    },
    [add, askAgain, buildCv, buildLetter, chips, clearChips, offerNext, refreshJob, say, wrapUp],
  );

  // "Same job" can fold the job being worked on into an older saved one, so
  // stop building documents on the hidden entry.
  const onMoved = useCallback((from: string) => {
    if (progress.current?.id !== from) return;
    progress.current = null;
    setReview(null);
    clearChips();
    say('I’ve combined those into one saved job. Carry on from that one.');
    chips([{ key: 'next', label: 'Check another job', primary: true }]);
  }, [chips, clearChips, say]);

  const send = () => {
    const value = draft.trim();
    if (!value) return;
    if (phase === 'ask') {
      const link = readEmployerLink(employer);
      if (link.error) { say(link.error); return; }
      setDraft('');
      void assess(value, link.url);
    }
    else if (phase === 'question') { setDraft(''); void draftQuestion(value); }
  };
  const paste = async () => {
    const copied = (await Clipboard.getStringAsync()).trim();
    if (copied) setDraft(copied);
  };

  const held = draftFrom(review?.error);
  if (review && held) return <StepScreen title="Check your CV" eyebrow="Application draft" onBack={()=>{
    setReview(null);
    say('Draft discarded.');
    chips([{key:'pack',label:'Open job',keep:true},{key:'next',label:'Check another job'}]);
  }}>
    <CvReview draft={held} error={review.error} jobId={review.job} onSaved={saved=>{
      setReview(null);
      if (progress.current?.id!==review.job) return;
      progress.current.cvUrl=saved.pdf_url;
      add({from:'agent',kind:'cv',content:saved.content});
      const check = warningText(saved.warnings);
      if (check) say(check);
      offerNext();
    }}/>
  </StepScreen>;

  const canType = phase === 'ask' || phase === 'question';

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
          {msgs.map((m) => <Bubble key={m.id} msg={m} onChip={onChip} onMoved={onMoved} />)}
        </ScrollView>

        {phase === 'ask' ? (
          <View style={{ paddingHorizontal: 16 }}>
            <EmployerLink value={employer} onChange={setEmployer} />
          </View>
        ) : null}

        <View style={{ paddingHorizontal: 12, paddingTop: 8, paddingBottom: insets.bottom + 8, borderTopWidth: 1, borderTopColor: colors.border, backgroundColor: colors.card, flexDirection: 'row', alignItems: 'flex-end', gap: 8 }}>
          <Pressable onPress={() => void paste()} disabled={!canType} accessibilityRole="button" accessibilityLabel="Paste from clipboard" hitSlop={6} style={{ minHeight: 44, minWidth: 44, alignItems: 'center', justifyContent: 'center', opacity: canType ? 1 : 0.4 }}>
            <Feather name="clipboard" size={20} color={colors.primary} />
          </Pressable>
          <TextInput
            value={draft}
            onChangeText={setDraft}
            editable={canType}
            placeholder={phase === 'ask' ? 'Paste a job link or the ad…' : phase === 'question' ? 'Paste the application question…' : phase === 'busy' ? 'Trozi is working…' : 'Tap an option above'}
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

function Bubble({ msg, onChip, onMoved }: { msg: Msg; onChip: (chip: Chip) => void; onMoved: (from: string) => void }) {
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

  if (msg.kind === 'score') return <ScoreCard job={msg.job} onMoved={onMoved} />;
  if (msg.kind === 'cv') return <CvCard content={msg.content} />;
  if (msg.kind === 'letter') return <LetterCard content={msg.content} />;
  if (msg.kind === 'answer') return <AnswerCard answer={msg.answer} />;
  if (msg.kind === 'package') return <PackageCard pack={msg.pack} />;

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

function ScoreCard({ job, onMoved }: { job: JobDetail; onMoved: (from: string) => void }) {
  const colors = useColors();

  const score = typeof job.score === 'number' ? job.score : null;
  const ring = job.recommendation === 'Apply' ? colors.success : job.recommendation === 'Skip' ? colors.destructive : colors.primary;
  return (
    <View style={{ alignItems: 'center', gap: 10, padding: 18, borderRadius: 22, backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border }}>
      {job.profile_changed ? <Text style={[type.bodyMd,{color:colors.foreground}]}>Your profile changed since this report.</Text> : null}
      <RoleChecks job={job} onMoved={() => onMoved(job.job_id)} />
      <ScoreRing score={score} color={ring} size={168} />
      {job.report?.P ? <Text style={[type.bodySemibold, { color: colors.navy, textAlign: 'center' }]}>{job.report.P}</Text> : null}
      {job.report?.T ? <Text style={[type.bodyMd, { color: colors.navy, textAlign: 'center' }]}>{job.report.T}</Text> : null}
      <Text style={[job.report?.P ? type.bodyMd : type.headlineSm, { color: ring, textAlign: 'center' }]}>{job.recommendation ?? 'Check first'}</Text>
      {job.work_rights?.summary ? <Text style={[type.bodyMd, { color: colors.mutedForeground, textAlign: 'center' }]}>{job.work_rights.summary}</Text> : null}
      <Pressable onPress={() => router.push(`/job/${job.job_id}/verdict` as never)} accessibilityRole="link" hitSlop={8} style={{ minHeight: 44, justifyContent: 'center' }}>
        <Text style={[type.bodySemibold, { color: colors.primary }]}>Why this score</Text>
      </Pressable>
    </View>
  );
}

// A document as a card that opens a short way and expands to the whole thing.
function DocCard({ title, subtitle, excerpt, full, openLabel }: { title: string; subtitle?: string; excerpt: string; full: React.ReactNode; openLabel: string }) {
  const colors = useColors();
  const [open, setOpen] = useState(false);
  if (open) {
    return (
      <View style={{ gap: 8 }}>
        {full}
        <Pressable onPress={() => setOpen(false)} accessibilityRole="button" hitSlop={8} style={{ minHeight: 44, justifyContent: 'center' }}>
          <Text style={[type.bodySemibold, { color: colors.primary }]}>Show less</Text>
        </Pressable>
      </View>
    );
  }
  return (
    <View style={{ gap: 8, padding: 16, borderRadius: 20, backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border }}>
      <Text style={[type.headlineSm, { color: colors.navy }]}>{title}</Text>
      {subtitle ? <Text style={[type.bodySemibold, { color: colors.teal }]}>{subtitle}</Text> : null}
      <Text style={[type.bodyMd, { color: colors.foreground }]} numberOfLines={5}>{excerpt}</Text>
      <Pressable onPress={() => setOpen(true)} accessibilityRole="button" hitSlop={8} style={{ minHeight: 44, justifyContent: 'center' }}>
        <Text style={[type.bodySemibold, { color: colors.primary }]}>{openLabel}</Text>
      </Pressable>
    </View>
  );
}

function CvCard({ content }: { content: CvContent }) {
  return <DocCard title={content.name ?? 'Your CV'} subtitle={content.headline} excerpt={content.summary ?? ''} full={<CvPreview content={content} />} openLabel="Read the full CV" />;
}

function LetterCard({ content }: { content: LetterContent }) {
  return (
    <DocCard
      title="Cover letter"
      excerpt={[content.opening, content.profile_intro].filter(Boolean).join(' ')}
      full={<LetterPreview content={content} />}
      openLabel="Read the full letter"
    />
  );
}

function AnswerCard({ answer }: { answer: ApplicationAnswer }) {
  const colors = useColors();
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    await Clipboard.setStringAsync(answer.answer);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };
  return (
    <View style={{ gap: 10, padding: 16, borderRadius: 20, backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border }}>
      <Text style={[type.labelCaption, { color: colors.mutedForeground }]}>{answer.word_count} words</Text>
      <Text style={[type.bodyMd, { color: colors.foreground }]} selectable>{answer.answer}</Text>
      {answer.note ? <Text style={[type.labelCaption, { color: colors.mutedForeground }]}>{answer.note}</Text> : null}
      {answer.warnings?.length ? <Text style={[type.labelCaption, { color: colors.warning }]}>{warningText(answer.warnings)}</Text> : null}
      <Pressable onPress={() => void copy()} accessibilityRole="button" accessibilityLabel="Copy the answer" hitSlop={8} style={{ minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <Feather name={copied ? 'check' : 'copy'} size={16} color={colors.primary} />
        <Text style={[type.bodySemibold, { color: colors.primary }]}>{copied ? 'Copied' : 'Copy answer'}</Text>
      </Pressable>
    </View>
  );
}

function PackageCard({ pack }: { pack: Pack }) {
  const colors = useColors();
  const rows: { label: string; done: boolean }[] = [
    { label: 'Tailored CV', done: pack.cv },
    { label: 'Cover letter', done: pack.letter },
    { label: pack.answers ? `${pack.answers} application answer${pack.answers === 1 ? '' : 's'}` : 'Application answers', done: pack.answers > 0 },
  ];
  return (
    <View style={{ gap: 10, padding: 16, borderRadius: 20, backgroundColor: colors.successSoft, borderWidth: 1, borderColor: colors.success }}>
      {rows.map((r) => (
        <View key={r.label} style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
          <Feather name={r.done ? 'check-circle' : 'minus-circle'} size={18} color={r.done ? colors.success : colors.mutedForeground} />
          <Text style={[type.bodySemibold, { color: r.done ? colors.navy : colors.mutedForeground }]}>{r.label}</Text>
        </View>
      ))}
    </View>
  );
}
