// iPhone behaviour that can be checked without an iPhone. This proves the code
// asks iOS for the right thing, not that a phone does it.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { flush, run } from './harness.mjs';
import { anyColors, anyType, makeRenderer } from './render.mjs';

// Stands in for any imported value the screen only passes along.
const anything = () => {
  const fn = () => anything();
  return new Proxy(fn, { get: (_, key) => (key === '__esModule' ? true : key === 'then' ? undefined : anything()) });
};
const safeArea = { useSafeAreaInsets: () => ({ top: 0, bottom: 0 }) };
const scrollViews = (screen) => screen.all((n) => n.type === 'ScrollView');

describe('the keyboard does not cover what you are typing', () => {
  const nativeFor = (React) => ({
    View: 'View', Text: 'Text', ScrollView: 'ScrollView', Pressable: 'Pressable', TextInput: 'TextInput',
    ActivityIndicator: 'ActivityIndicator', AccessibilityInfo: {}, StyleSheet: { create: (s) => s }, Platform: { OS: 'ios' },
  });

  test('on screens built with Screen', () => {
    const { React, mount } = makeRenderer();
    const { Screen } = run('components/ui.tsx', {
      react: React,
      'react-native': nativeFor(React),
      '@expo/vector-icons': { Feather: 'Feather' },
      moti: { MotiView: 'View' },
      '@/lib/warningText': run('lib/warningText.ts', {}), '@/components/TroziMark': { TroziMark: 'TroziMark' },
      'react-native-reanimated': anything(),
      'react-native-safe-area-context': safeArea,
      '@/hooks/useColors': { useColors: anyColors },
    });
    const [scroll] = scrollViews(mount(Screen, { children: null }));
    assert.equal(scroll.props.automaticallyAdjustKeyboardInsets, true);
  });

  test('on step screens (CV and letter editing)', () => {
    const { React, mount } = makeRenderer();
    const { StepScreen } = run('components/StepScreen.tsx', {
      react: React,
      'react-native': nativeFor(React),
      'expo-router': { router: {} },
      'expo-haptics': {},
      'react-native-reanimated': { __esModule: true, default: { View: 'View' }, FadeInDown: { duration: () => null } },
      'react-native-safe-area-context': safeArea,
      '@/components/ui': { Button: 'Button', IconButton: 'IconButton', useReducedMotion: () => true },
      '@/hooks/useColors': { useColors: anyColors },
      '@/constants/typography': { type: anyType },
    });
    const [scroll] = scrollViews(mount(StepScreen, { title: 'Edit', children: null }));
    assert.equal(scroll.props.automaticallyAdjustKeyboardInsets, true);
  });
});

test('replacing a CV has a back button (an iPhone has no back key)', () => {
  for (const [redo, expected] of [['1', true], [undefined, false]]) {
    const { React, mount } = makeRenderer();
    const Setup = run('app/setup.tsx', {
      react: React,
      'react-native': { View: 'View', Text: 'Text' },
      'expo-document-picker': {},
      'expo-router': { router: { back: () => {}, canGoBack: () => true }, useLocalSearchParams: () => ({ redo }) },
      '@/components/ui': { Button: 'Button', ChoiceTile: 'ChoiceTile', ErrorNotice: 'ErrorNotice', Field: 'Field', LoadingNotice: 'LoadingNotice', PageHeader: 'PageHeader', Screen: 'Screen' },
      '@/hooks/useColors': { useColors: anyColors },
      '@/lib/api': { api: {}, isFallbackToPaste: () => false },
      '@/components/WorkRights': { WorkRightsPicker: 'WorkRightsPicker' },
      '@/context/AuthContext': { useAuth: () => ({ refreshProfile: async () => {} }) },
    }).default;
    const [header] = mount(Setup, {}).all((n) => n.type === 'PageHeader');
    assert.equal(typeof header.props.onBack === 'function', expected);
  }
});

test('the email step says so when the phone has no email app set up', async () => {
  const { React, mount } = makeRenderer();
  const alerts = [];
  const Email = run('app/job/[id]/email.tsx', {
    react: React,
    'react-native': { View: 'View', Text: 'Text', TextInput: 'TextInput', Alert: { alert: (title) => alerts.push(title) }, Linking: { openURL: async () => { throw Error('no handler'); } } },
    'expo-router': { router: {} },
    '@tanstack/react-query': { useQuery: () => ({}) },
    'expo-clipboard': {},
    '@/lib/savePdf': { savePdf: async () => {} },
    '@/components/JobGate': { JobGate: ({ children }) => children({ title: 'Test', raw_description: 'x' }, 'job-1') },
    '@/components/StepScreen': { StepScreen: 'StepScreen' },
    '@/components/ui': { Button: 'Button' },
    '@/lib/api': { api: {}, getDocumentUrl: () => null },
    '@/lib/contactDetails': {},
    '@/lib/adContact': { findAdEmail: () => 'jobs@employer.test', draftApplicationEmail: () => ({ subject: 's', body: 'b' }) },
    '@/hooks/useColors': { useColors: anyColors },
    '@/constants/typography': { type: anyType },
  }).default;
  const screen = mount(Email, {});
  const [step] = screen.all((n) => n.type === 'StepScreen');
  step.props.primary.onPress();
  await flush();
  assert.deepEqual(alerts, ['No email app found']);
});

describe('saving a PDF on an iPhone', () => {
  function iphone() {
    const opened = [], alerts = [];
    let close;
    const state = { fail: false };
    const { savePdf } = run('lib/savePdf.ts', {
      'react-native': { Alert: { alert: (title, message) => alerts.push(`${title}. ${message}`) }, Platform: { OS: 'ios' } },
      'expo-file-system': {},
      // Like the real one: resolves when closed, and refuses a second browser.
      'expo-web-browser': {
        openBrowserAsync: (url) => {
          if (close) return Promise.reject(Error('Another WebBrowser is already being presented.'));
          opened.push(url);
          return new Promise((resolve) => { close = () => { close = undefined; resolve(); }; });
        },
      },
      './api': {
        api: { getJob: async () => { if (state.fail) throw Error('offline'); return {}; } },
        currentLoginGeneration: () => 1,
        getDocumentUrl: () => 'https://files.test/cv.pdf',
      },
    });
    return { savePdf, opened, alerts, state, close: () => close?.() };
  }

  test('a double tap opens the PDF once, with no false error, and works again after closing', async () => {
    const env = iphone();
    void env.savePdf('job-1', 'cv');
    void env.savePdf('job-1', 'cv');
    await flush();
    assert.equal(env.opened.length, 1);
    assert.deepEqual(env.alerts, []);
    env.close();
    await flush();
    void env.savePdf('job-1', 'cv');
    await flush();
    assert.equal(env.opened.length, 2);
  });

  test('a failure does not talk about folders', async () => {
    const env = iphone();
    env.state.fail = true;
    await env.savePdf('job-1', 'cv');
    assert.deepEqual(env.alerts, ['PDF not opened. Check your connection, then try again.']);
  });
});
