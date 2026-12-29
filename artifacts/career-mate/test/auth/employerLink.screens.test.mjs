// The employer link on the three ways in: the form, the in-app reader and the
// chat. Real screens and lib/api.ts; fake fetch; fictional links only.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { flush, loadApi, reply, run } from './harness.mjs';
import { anyColors, anyType, makeRenderer } from './render.mjs';

const EMPLOYER = 'https://employer.test/role';
const AD = 'Fleet Coordinator wanted in Darwin. '.repeat(5);
const sent = (call) => JSON.parse(call.body);
const jobEntry = run('lib/jobEntry.ts', {});

function world() {
  const { mod, api, fetch } = loadApi();
  mod.setTokenGetter(() => 'tok-A');
  const renderer = makeRenderer();
  const seen = { pushed: [], injected: 0 };
  const push = (to) => seen.pushed.push(to);
  const router = { push, replace: push, dismissTo: push, back: () => {}, canGoBack: () => true, setParams: () => {} };
  const params = {};
  const stubs = {
    react: renderer.React,
    'expo-router': { router, useLocalSearchParams: () => params, Redirect: 'Redirect' },
    '@tanstack/react-query': { useQuery: () => ({ data: undefined }), useQueryClient: () => ({ invalidateQueries: async () => {}, setQueryData: () => {} }) },
    '@expo/vector-icons': { Feather: 'Feather' },
    'react-native-safe-area-context': { useSafeAreaInsets: () => ({ top: 0, bottom: 0 }) },
    '@/components/ui': { Button: 'Button', Field: 'Field', ErrorNotice: 'ErrorNotice', LoadingNotice: 'LoadingNotice', IconButton: 'IconButton', ScoreFraction: 'ScoreFraction', SectionEyebrow: 'SectionEyebrow', useReducedMotion: () => true },
    '@/components/EmployerLink': { EmployerLink: 'EmployerLink' },
    '@/hooks/useColors': { useColors: anyColors },
    '@/constants/typography': { type: anyType },
    '@/context/AuthContext': { useAuth: () => ({ session: {}, hydrated: true, profile: null, profileChecked: true }) },
    '@/lib/api': mod,
    '@/lib/jobEntry': jobEntry,
  };
  const option = (screen) => screen.all((n) => n.type === 'EmployerLink')[0];
  return { mod, api, fetch, seen, params, stubs, mount: renderer.mount, option };
}

const native = { View: 'View', Text: 'Text', Pressable: 'Pressable', ScrollView: 'ScrollView', TextInput: 'TextInput', Platform: { OS: 'ios' } };

function form() {
  const env = world();
  const file = { uri: 'file://ad.pdf', name: 'ad.pdf', mimeType: 'application/pdf' };
  const Screen = run('app/(tabs)/submit.tsx', {
    ...env.stubs,
    'react-native': native,
    'expo-document-picker': { getDocumentAsync: async () => ({ canceled: false, assets: [file] }) },
    'expo-clipboard': { getStringAsync: async () => '' },
    '@/components/AppHeader': { AppHeader: 'AppHeader' },
    '@/components/KeyboardAwareScrollViewCompat': { KeyboardAwareScrollViewCompat: 'ScrollView' },
    '@/components/WorkRights': { visaSummary: () => ({ title: '' }) },
  }).default;
  const screen = env.mount(Screen, {});
  const open = async (entry) => {
    await screen.press('Use the form instead');
    if (entry) screen.control('Job link or job ad').props.onChangeText(entry);
  };
  const setEmployer = (value) => env.option(screen).props.onChange(value);
  const errors = () => screen.all((n) => n.type === 'ErrorNotice').map((n) => n.props.message);
  return { ...env, screen, open, setEmployer, errors };
}

describe('the form', () => {
  test('offers the employer page for a link and sends it', async () => {
    const env = form();
    await env.open('https://jobs.test/1');
    assert.equal(env.option(env.screen).props.value, null, 'closed until asked for');
    env.setEmployer(EMPLOYER);
    await env.screen.press('Check this job');
    assert.deepEqual(sent(env.fetch.calls[0]), { job_url: 'https://jobs.test/1', employer_url: EMPLOYER });
  });

  test('checking a link without it is unchanged and one tap', async () => {
    const env = form();
    await env.open('https://jobs.test/1');
    await env.screen.press('Check this job');
    assert.deepEqual(sent(env.fetch.calls[0]), { job_url: 'https://jobs.test/1' });
  });

  test('offers it for pasted text and for a file', async () => {
    const text = form();
    await text.open(AD);
    text.setEmployer(EMPLOYER);
    await text.screen.press('Check this job');
    assert.equal(sent(text.fetch.calls[0]).employer_url, EMPLOYER);

    const file = form();
    await file.open('');
    await file.screen.press('Upload a file instead');
    assert.ok(file.option(file.screen), 'offered with a file chosen');
  });

  test('a link that cannot be used is explained and nothing is sent', async () => {
    const env = form();
    await env.open('https://jobs.test/1');
    env.setEmployer('Territory Freight');
    await env.screen.press('Check this job');
    assert.equal(env.fetch.calls.length, 0);
    assert.match(env.errors()[0], /https:\/\//);
  });

  test('a Seek link takes the employer page to the reader', async () => {
    const env = form();
    await env.open('https://www.seek.com.au/job/1');
    env.setEmployer(EMPLOYER);
    await env.screen.press('Open the ad');
    assert.deepEqual(env.seen.pushed, [{ pathname: '/read-ad', params: { url: 'https://www.seek.com.au/job/1', employer: EMPLOYER } }]);
  });

  test('two quick taps check the job once', async () => {
    const env = form();
    await env.open('https://jobs.test/1');
    const button = env.screen.control('Check this job');
    button.props.onPress();
    button.props.onPress();
    await flush();
    assert.equal(env.fetch.calls.length, 1);
  });

  test('an account switch mid-request leaves no error and opens nothing', async () => {
    const env = form();
    await env.open('https://jobs.test/1');
    await env.screen.press('Check this job');
    env.mod.advanceLoginGeneration();
    reply(env.fetch.calls[0], 200, { job_id: 'job-1' });
    await flush();
    assert.deepEqual(env.seen.pushed, []);
    assert.deepEqual(env.errors(), []);
  });
});

function reader(params) {
  const env = world();
  Object.assign(env.params, params);
  const Screen = run('app/read-ad.tsx', {
    ...env.stubs,
    'react-native': native,
    'react-native-webview': { WebView: 'WebView' },
    'react-native-keyboard-controller': { KeyboardAvoidingView: 'KeyboardAvoidingView' },
    '@/lib/adCapture': { CAPTURE_SCRIPT: 'capture', checkCapturedAd: () => ({ ok: true, ad: { text: AD, url: 'https://www.seek.com.au/job/1' } }) },
  }).default;
  const screen = env.mount(Screen, {});
  const webView = () => screen.all((n) => n.type === 'WebView')[0];
  const capture = () => webView().props.onMessage({ nativeEvent: { data: '{}' } });
  return { ...env, screen, webView, capture };
}

describe('the in-app reader', () => {
  test('sends the employer page it was given, once, even if the page reports twice', async () => {
    const env = reader({ url: 'https://www.seek.com.au/job/1', employer: EMPLOYER });
    assert.equal(env.option(env.screen).props.value, EMPLOYER);
    env.capture();
    env.capture();
    await flush();
    assert.equal(env.fetch.calls.length, 1);
    assert.equal(sent(env.fetch.calls[0]).employer_url, EMPLOYER);
  });

  test('lets the person add one, or none, on this screen', async () => {
    const env = reader({ url: 'https://www.seek.com.au/job/1' });
    assert.equal(env.option(env.screen).props.value, null);
    env.option(env.screen).props.onChange(EMPLOYER);
    env.screen.tree();
    env.capture();
    await flush();
    assert.equal(sent(env.fetch.calls[0]).employer_url, EMPLOYER);
  });
});

function chat() {
  const env = world();
  const Screen = run('app/chat.tsx', {
    ...env.stubs,
    'react-native': native,
    'expo-clipboard': { getStringAsync: async () => '' },
    'react-native-reanimated': { __esModule: true, default: { View: 'View' }, FadeInDown: { duration: () => null } },
    'react-native-keyboard-controller': { KeyboardAvoidingView: 'KeyboardAvoidingView' },
    '@/components/CvReview': { CvReview: 'CvReview', draftFrom: () => null },
    '@/components/StepScreen': { StepScreen: 'StepScreen' },
    '@/components/RoleChecks': { RoleChecks: 'RoleChecks' },
    '@/components/TroziMark': { TroziMark: 'TroziMark' },
    '@/components/ScoreRing': { ScoreRing: 'ScoreRing' },
    '@/components/DocumentPreview': { CvPreview: 'CvPreview', LetterPreview: 'LetterPreview' },
    '@/lib/savePdf': { savePdf: async () => {} },
    '@/lib/warningText': run('lib/warningText.ts', {}),
    '@/lib/pack': { canMake: () => false, canPrepare: () => false },
    '@/components/CvNotes': { AdTerms: 'AdTerms' },
  }, { setTimeout: () => 0, clearTimeout: () => {} }).default;
  // Chat is a sign-in check around the conversation.
  const Body = Screen({}).type;
  const screen = env.mount(Body, {});
  const say = async (text) => {
    screen.control('Message Trozi').props.onChangeText(text);
    screen.tree();
    await screen.press('Send');
  };
  return { ...env, screen, say };
}

describe('the chat', () => {
  test('offers the employer page and sends it with the next job', async () => {
    const env = chat();
    assert.equal(env.option(env.screen).props.value, null);
    env.option(env.screen).props.onChange(EMPLOYER);
    await env.say('https://jobs.test/1');
    assert.deepEqual(sent(env.fetch.calls[0]), { job_url: 'https://jobs.test/1', employer_url: EMPLOYER });
  });

  test('sends nothing extra without it', async () => {
    const env = chat();
    await env.say('https://jobs.test/1');
    assert.deepEqual(sent(env.fetch.calls[0]), { job_url: 'https://jobs.test/1' });
  });

  test('takes it to the reader for a Seek link', async () => {
    const env = chat();
    env.option(env.screen).props.onChange(EMPLOYER);
    await env.say('https://www.seek.com.au/job/1');
    assert.deepEqual(env.seen.pushed, [{ pathname: '/read-ad', params: { url: 'https://www.seek.com.au/job/1', chat: '1', employer: EMPLOYER } }]);
  });

  test('keeps the message when the employer link cannot be used', async () => {
    const env = chat();
    env.option(env.screen).props.onChange('Territory Freight');
    await env.say('https://jobs.test/1');
    assert.equal(env.fetch.calls.length, 0);
    assert.equal(env.screen.control('Message Trozi').props.value, 'https://jobs.test/1');
    assert.match(env.screen.text(), /https:\/\//);
  });
});

describe('the chat after "Same job"', () => {
  test('stops working on an entry that was folded into another', async () => {
    const env = chat();
    await env.say('https://jobs.test/1');
    reply(env.fetch.calls[0], 200, { job_id: 'job-1' });
    await flush();
    reply(env.fetch.calls[1], 200, { job_id: 'job-1', title: 'Fleet Coordinator', report: {}, status: 'evaluated' });
    await flush();
    const [card] = env.screen.all((n) => n.type === 'RoleChecks');
    card.props.onMoved('job-9');
    assert.match(env.screen.text(), /combined those into one saved job/);
    assert.ok(env.screen.control('Check another job'));
    assert.equal(env.screen.control('Review this job'), null);
  });
});
