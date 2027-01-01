const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');
const ts = require('typescript');

let dimensions = { width: 390, fontScale: 1 };
const native = {
  useWindowDimensions: () => dimensions,
  StyleSheet: { create: (styles) => styles },
  View: 'View',
  ScrollView: 'ScrollView',
};
const hooks = {
  useState: (initial) => [typeof initial === 'function' ? initial() : initial, () => {}],
  useRef: (initial) => ({ current: initial }),
  useEffect: () => {},
  useMemo: (fn) => fn(),
  useCallback: (fn) => fn,
};
const colors = new Proxy({}, { get: (_, key) => String(key) });
const theme = { colors, appHeader: {}, appHeaderButton: {} };
const source = fs.readFileSync(path.join(__dirname, '../components/LabourRequestsScreen.tsx'), 'utf8');
const compiled = ts.transpile(source + '\nexport { RequestCard, DetailRow, SummaryValue };', {
  module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true,
});
const moduleStub = { exports: {} };
const componentStub = new Proxy({}, {
  get: (_, key) => key === '__esModule' ? true : String(key),
});
new Function('module', 'exports', 'require', compiled)(moduleStub, moduleStub.exports, (name) => {
  if (name === 'react') return hooks;
  if (name === 'react-native') return native;
  if (name === '../theme') return theme;
  if (name === 'react/jsx-runtime') return require(name);
  return componentStub;
});
const { RequestCard, DetailRow, SummaryValue } = moduleStub.exports;

test('request details and summaries allow full values to wrap on small screens', () => {
  dimensions = { width: 320, fontScale: 1.8 };
  const value = 'A long farm address with several landmarks';
  for (const tree of [DetailRow({ icon: 'location-outline', label: 'Farm', value }), SummaryValue({ label: 'Farm', value })]) {
    assert.equal(tree.props.style[1].flexWrap, 'wrap');
    const text = tree.props.children.at(-1);
    assert.equal(text.props.children, value);
    assert.equal(text.props.numberOfLines, undefined);
    assert.equal(text.props.style[1].flexBasis, '100%');
  }
});

test('detail rows remain inline at normal desktop text sizes', () => {
  dimensions = { width: 760, fontScale: 1 };
  const tree = DetailRow({ icon: 'location-outline', label: 'Farm', value: 'Village' });
  assert.equal(tree.props.style[1], false);
  assert.equal(tree.props.children.at(-1).props.style[1], false);
});

function findByTestId(tree, id) {
  if (!tree || typeof tree !== 'object') return undefined;
  if (Array.isArray(tree)) {
    for (const child of tree) {
      const found = findByTestId(child, id);
      if (found) return found;
    }
    return undefined;
  }
  if (tree.props?.testID === id) return tree;
  for (const child of [tree.props?.children].flat(Infinity)) {
    const found = findByTestId(child, id);
    if (found) return found;
  }
  return undefined;
}

test('request actions stack at large text sizes and remain actionable', () => {
  dimensions = { width: 360, fontScale: 1.8 };
  let accepted = false;
  const item = {
    request: { serviceType: 'labour', workType: 'Harvesting', crop: 'Rice',
      startDate: '2030-01-01', endDate: '2030-01-02', payPerDay: 500 },
    expiresAt: '2030-01-01T10:00:00Z',
  };
  const tree = RequestCard({ item, bucket: 'new', now: 0, responding: false,
    onOpen() {}, onAccept() { accepted = true; }, onCall() {}, onDecline() {} });
  const accept = findByTestId(tree, 'worker-request-accept');
  const decline = findByTestId(tree, 'worker-request-decline');
  assert.equal(accept.props.style[1].width, '100%');
  assert.equal(decline.props.style[1].width, '100%');
  accept.props.onPress();
  assert.equal(accepted, true);
});
