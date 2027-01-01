// Run with: node --test scripts/role-navigation.qa.test.cjs
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');
const ts = require('typescript');

function loadComponent(file, modules) {
  const source = fs.readFileSync(path.join(__dirname, '../components', file), 'utf8');
  const output = ts.transpile(source, {
    module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true,
  });
  const module = { exports: {} };
  new Function('module', 'exports', 'require', output)(module, module.exports, (name) => {
    if (name in modules) return modules[name];
    return require(name);
  });
  return module.exports;
}

const colors = new Proxy({}, { get: (_, name) => String(name) });
let dimensions = { width: 375, fontScale: 1 };
const native = {
  Pressable: 'Pressable', View: 'View',
  StyleSheet: { create: (styles) => styles },
  useWindowDimensions: () => dimensions,
};
const modules = {
  'react-native': native,
  '@expo/vector-icons': { Ionicons: 'Ionicons', MaterialCommunityIcons: 'MaterialCommunityIcons' },
  './AppText': 'Text', './ui': { StatusBadge: 'StatusBadge' },
  '../theme': { colors, radii: {}, spacing: {}, shadows: {}, appHeaderButton: {} },
};
const Tab = loadComponent('RoleTabButton.tsx', modules).default;
const presentation = loadComponent('servicePresentation.ts', modules);
modules['./servicePresentation'] = presentation;
const spray = loadComponent('SprayUI.tsx', { ...modules, '../theme': { colors, radii: {} } });

test('role tabs retain selection, accessible labels and badge counts', () => {
  for (const label of ['Home', 'Requests', 'Bookings', 'Profile', 'Find', 'Updates']) {
    let pressed = false;
    const tree = Tab({ label, icon: 'home-outline', selected: true, badgeCount: 12, onPress: () => { pressed = true; } });
    assert.equal(tree.props.accessibilityRole, 'tab');
    assert.equal(tree.props.accessibilityLabel, `${label}, 12 new`);
    assert.equal(tree.props.accessibilityState.selected, true);
    tree.props.onPress();
    assert.equal(pressed, true);
    assert.equal(tree.props.children[0].props.children[1].props.children.props.children, '9+');
  }
});

test('large text allows two tab-label lines', () => {
  dimensions = { width: 320, fontScale: 1.5 };
  const tree = Tab({ label: 'Bookings', icon: 'document-outline', selected: false, onPress() {} });
  assert.equal(tree.props.children[1].props.numberOfLines, 2);
  dimensions = { width: 375, fontScale: 1 };
});

test('long spray addresses stack on narrow screens while short values stay inline', () => {
  dimensions = { width: 320, fontScale: 1 };
  const long = spray.SprayRow({ label: 'Farm', value: 'A very long village address, Telangana, India' });
  assert.ok(long.props.style[1]);
  const short = spray.SprayRow({ label: 'Area', value: '5 acres' });
  assert.equal(short.props.style[1], false);
  dimensions = { width: 375, fontScale: 1 };
  assert.equal(presentation.serviceBookingStyles.detailValue.flexShrink, 1);
});
