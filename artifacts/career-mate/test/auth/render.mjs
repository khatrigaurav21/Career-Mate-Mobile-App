// A very small renderer for the real .tsx components. Host components are plain
// strings, so a test reads the tree and presses things the way a person would.
import { flush } from './harness.mjs';

export function makeRenderer() {
  const React = {};
  const store = new Map();
  let hooks = null;
  let cursor = 0;
  let effects = [];

  React.Fragment = 'Fragment';
  React.createElement = (type, props, ...children) => ({ type, props: { ...props, children: children.length === 1 ? children[0] : children } });
  React.useState = (initial) => {
    const own = hooks;
    const i = cursor++;
    if (!(i in own)) own[i] = { value: typeof initial === 'function' ? initial() : initial };
    return [own[i].value, (next) => { own[i].value = typeof next === 'function' ? next(own[i].value) : next; }];
  };
  React.useRef = (initial) => {
    const i = cursor++;
    if (!(i in hooks)) hooks[i] = { current: initial };
    return hooks[i];
  };
  React.useEffect = (fn, deps) => {
    const i = cursor++;
    const previous = hooks[i];
    if (!previous || !deps || deps.some((value, k) => !Object.is(value, previous[k]))) effects.push(fn);
    hooks[i] = deps;
  };
  React.useCallback = (fn) => fn;
  React.useMemo = (fn) => fn();

  const expand = (node, path) => {
    if (node === null || node === undefined || node === false || node === true || node === '') return [];
    if (Array.isArray(node)) return node.flatMap((child, i) => expand(child, `${path}.${child?.props?.key ?? i}`));
    if (typeof node !== 'object') return [String(node)];
    if (typeof node.type === 'function') {
      const id = `${path}/${node.type.name}:${node.props.key ?? ''}`;
      if (!store.has(id)) store.set(id, {});
      const previous = [hooks, cursor];
      hooks = store.get(id);
      cursor = 0;
      const out = node.type(node.props);
      [hooks, cursor] = previous;
      return expand(out, id);
    }
    return [{ type: node.type, props: node.props, children: expand(node.props.children, path) }];
  };

  /** Mount a component. `screen.tree()` renders it again with the current state. */
  const mount = (Component, props) => {
    const screen = {
      props,
      tree() {
        effects = [];
        const out = expand(React.createElement(Component, screen.props), 'root');
        for (const effect of effects) effect();
        return out;
      },
      all(match = () => true) {
        const found = [];
        const walk = (node) => {
          if (typeof node === 'string') return;
          if (match(node)) found.push(node);
          node.children.forEach(walk);
        };
        screen.tree().forEach(walk);
        return found;
      },
      text() {
        const read = (node) => (typeof node === 'string' ? node : node.children.map(read).join(node.type === 'Text' ? '' : '\n'));
        return screen.tree().map(read).join('\n');
      },
      /** The control with this screen-reader label (or visible text). */
      control(name) {
        const read = (node) => (typeof node === 'string' ? node : node.children.map(read).join(''));
        const matches = screen.all((n) => (n.props.onPress || n.props.onChangeText) && (n.props.accessibilityLabel === name || read(n) === name));
        return matches[0] ?? null;
      },
      async press(name) {
        const target = screen.control(name);
        if (!target) throw new Error(`No control named "${name}" on:\n${screen.text()}`);
        if (!target.props.disabled) target.props.onPress();
        await flush();
      },
    };
    screen.tree();
    return screen;
  };

  return { React: { __esModule: true, default: React, ...React }, mount };
}

export const anyColors = () => new Proxy({}, { get: (_, key) => key });
export const anyType = new Proxy({}, { get: () => ({}) });
