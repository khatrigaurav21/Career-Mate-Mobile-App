// In-memory harness for the real lib/api.ts and context/AuthContext.tsx.
//
// The app has no test runner and both files import Expo/React Native modules
// that Node cannot load. So: transpile the real source with the installed
// TypeScript, run it with small stubs for those imports, and drive it with a
// controllable fetch, fake timers, fake secure storage and a minimal hook
// runtime. Nothing here touches the network or any real account; every
// session and profile is fictional.
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const require = createRequire(import.meta.url);
const ts = require('typescript');
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

function compile(relPath) {
  const source = readFileSync(path.join(root, relPath), 'utf8');
  return ts.transpileModule(source, {
    fileName: relPath,
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      jsx: ts.JsxEmit.React,
      esModuleInterop: true,
    },
  }).outputText;
}

export function run(relPath, stubs, globals = {}) {
  const module = { exports: {} };
  const requireStub = (id) => {
    if (!(id in stubs)) throw new Error(`Unstubbed import "${id}" in ${relPath}`);
    return stubs[id];
  };
  const names = ['require', 'module', 'exports', ...Object.keys(globals)];
  new Function(...names, compile(relPath))(requireStub, module, module.exports, ...Object.values(globals));
  return module.exports;
}

/** Let every promise callback already queued run. */
export const flush = async () => {
  for (let i = 0; i < 8; i += 1) await new Promise((resolve) => setImmediate(resolve));
};

export function gate() {
  let open;
  const promise = new Promise((resolve) => { open = resolve; });
  return { promise, open };
}

/** A fetch whose answers the test decides, one call at a time. */
export function makeFetch() {
  const calls = [];
  const fn = (url, init = {}) =>
    new Promise((resolve, reject) => {
      calls.push({
        url: String(url),
        method: init.method ?? 'GET',
        body: init.body,
        auth: init.headers?.Authorization ?? null,
        resolve,
        reject,
      });
    });
  fn.calls = calls;
  fn.to = (suffix) => calls.filter((c) => c.url.endsWith(suffix));
  return fn;
}

/** Answer a pending call. `bodyGate` holds the body back to test late body reads. */
export function reply(call, status, body = {}, { bodyGate } = {}) {
  const text = bodyGate ? bodyGate.promise.then(() => JSON.stringify(body)) : Promise.resolve(JSON.stringify(body));
  call.resolve({ status, ok: status >= 200 && status < 300, text: () => text });
}

export function failNetwork(call) {
  call.reject(new Error('network down'));
}

export function makeTimers() {
  let next = 1;
  const pending = new Map();
  return {
    setTimeout: (fn, ms) => { const id = next++; pending.set(id, { fn, ms }); return id; },
    clearTimeout: (id) => { pending.delete(id); },
    get count() { return pending.size; },
    /** Run what is queued now (timers set while running wait for the next call). */
    async fire() {
      const due = [...pending.entries()];
      pending.clear();
      for (const [, { fn }] of due) fn();
      await flush();
    },
  };
}

const stubConfig = {
  API_BASE_URL: 'http://api.test',
  SESSION_KEY: 'career_mate_session',
  PRIVACY_POLICY_URL: '',
  TERMS_URL: '',
  reportLabels: {},
};

/** The real lib/api.ts, with Expo imports stubbed. A fresh copy per call, so module state starts clean. */
export function loadApi({ fetch = makeFetch(), timers = makeTimers() } = {}) {
  const mod = run(
    'lib/api.ts',
    {
      'expo/fetch': { fetch },
      'expo-file-system': { File: class File {} },
      '@/lib/config': stubConfig,
    },
    { fetch, setTimeout: timers.setTimeout, clearTimeout: timers.clearTimeout },
  );
  return { mod, api: mod.api, fetch, timers };
}

/** Minimal hook runtime: enough for AuthProvider (state, ref, memo, effect, context). */
function makeReactRuntime() {
  const React = {};
  let active = null;

  React.createContext = (defaultValue) => ({ _default: defaultValue, Provider: { _provider: true } });
  React.createElement = (type, props, ...children) => ({ type, props: { ...props, children: children.length === 1 ? children[0] : children } });
  React.useContext = (ctx) => (active.contextValue !== undefined ? active.contextValue : ctx._default);

  const slot = () => {
    const i = active.cursor++;
    return { i, hooks: active.hooks };
  };
  React.useState = (initial) => {
    const { i, hooks } = slot();
    const inst = active;
    if (!(i in hooks)) {
      const cell = { value: typeof initial === 'function' ? initial() : initial };
      cell.set = (next) => {
        cell.value = typeof next === 'function' ? next(cell.value) : next;
        inst.schedule();
      };
      hooks[i] = cell;
    }
    return [hooks[i].value, hooks[i].set];
  };
  React.useRef = (initial) => {
    const { i, hooks } = slot();
    if (!(i in hooks)) hooks[i] = { current: initial };
    return hooks[i];
  };
  React.useMemo = (fn, deps) => {
    const { i, hooks } = slot();
    const prev = hooks[i];
    if (!prev || deps.some((d, k) => !Object.is(d, prev.deps[k]))) hooks[i] = { value: fn(), deps };
    return hooks[i].value;
  };
  React.useEffect = (fn, deps) => {
    const { i, hooks } = slot();
    const prev = hooks[i];
    const changed = !prev || !deps || deps.some((d, k) => !Object.is(d, prev.deps[k]));
    if (changed) {
      hooks[i] = { deps, cleanup: prev?.cleanup };
      active.effects.push(() => {
        hooks[i].cleanup?.();
        const cleanup = fn();
        hooks[i].cleanup = typeof cleanup === 'function' ? cleanup : undefined;
      });
    }
  };

  /** Mount a component and return a handle to its latest output. */
  const mount = (Component, props) => {
    const inst = { hooks: [], cursor: 0, effects: [], dirty: false, queued: false, unmounted: false, output: null };
    const render = () => {
      inst.cursor = 0;
      inst.effects = [];
      const previous = active;
      active = inst;
      try {
        inst.output = Component(props);
      } finally {
        active = previous;
      }
      for (const effect of inst.effects) effect();
    };
    inst.schedule = () => {
      if (inst.unmounted || inst.queued) return;
      inst.queued = true;
      queueMicrotask(() => { inst.queued = false; if (!inst.unmounted) render(); });
    };
    render();
    return {
      get value() { return inst.output.props.value; },
      unmount() {
        inst.unmounted = true;
        for (const cell of inst.hooks) cell?.cleanup?.();
      },
    };
  };

  return { React, mount };
}

/**
 * The real AuthProvider on top of the real api module, with fake storage.
 * `store.value` is what is "saved on the phone"; gates hold storage reads or writes back.
 */
export function mountAuth({ stored = null, readGate = null, writeGate = null, deleteGate = null } = {}) {
  const fetch = makeFetch();
  const timers = makeTimers();
  const { mod, api } = loadApi({ fetch, timers });
  const { React, mount } = makeReactRuntime();

  const store = { value: stored ? JSON.stringify(stored) : null, writes: 0 };
  const secureStore = {
    getItemAsync: async () => {
      if (readGate) await readGate.promise;
      return store.value;
    },
    setItemAsync: async (_key, value) => {
      if (writeGate) await writeGate.promise;
      store.value = value;
      store.writes += 1;
    },
    deleteItemAsync: async () => {
      if (deleteGate) await deleteGate.promise;
      store.value = null;
    },
  };
  const queryClient = { clearCount: 0, clear() { this.clearCount += 1; } };

  const authModule = run(
    'context/AuthContext.tsx',
    {
      react: { __esModule: true, default: React, ...React },
      'react-native': { Platform: { OS: 'ios' } },
      '@tanstack/react-query': { useQueryClient: () => queryClient },
      '@/lib/errorReporting': { setErrorReportingUser: () => {} },
      'expo-secure-store': secureStore,
      '@react-native-async-storage/async-storage': { __esModule: true, default: {} },
      '@/lib/config': stubConfig,
      '@/lib/api': mod,
    },
    { setTimeout: timers.setTimeout, clearTimeout: timers.clearTimeout },
  );

  const provider = mount(authModule.AuthProvider, { children: null });
  function remount() {
    provider.unmount();
    return mount(authModule.AuthProvider, { children: null });
  }
  return { provider, remount, value: () => provider.value, fetch, timers, api, mod, store, queryClient };
}

let counter = 0;
/** A fictional login. */
export function fakeSession(label, extra = {}) {
  counter += 1;
  return {
    access_token: `access-${label}-${counter}`,
    refresh_token: `refresh-${label}-${counter}`,
    expires_in: 3600,
    user_id: `user-${label}`,
    email: `${label}@example.test`,
    ...extra,
  };
}

export const fakeProfile = (label) => ({ profile_id: `profile-${label}`, cv_markdown: `# Fictional CV ${label}`, target_roles: null, preferences: null });
