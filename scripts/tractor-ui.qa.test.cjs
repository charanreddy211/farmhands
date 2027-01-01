// Run with: node --test scripts/tractor-ui.qa.test.cjs
// Exercise picker state and handlers without a native runtime.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');
const ts = require('typescript');

function createScreen(file) {
  const state = [];
  let cursor = 0;
  const react = {
    useEffect() {},
    useRef(initial) {
      const index = cursor++;
      if (!(index in state)) state[index] = { current: initial };
      return state[index];
    },
    useState(initial) {
      const index = cursor++;
      if (!(index in state)) state[index] = typeof initial === 'function' ? initial() : initial;
      return [state[index], (value) => { state[index] = typeof value === 'function' ? value(state[index]) : value; }];
    },
  };
  const native = {
    Modal: 'Modal', View: 'View', ScrollView: 'ScrollView',
    Platform: { OS: 'web' },
    StyleSheet: { create: (styles) => styles, absoluteFill: {} },
  };
  const modules = {
    react, 'react-native': native, '@expo/vector-icons': { Ionicons: 'Ionicons' },
    './AppText': 'Text', './TractorTimeSlots': 'TractorTimeSlots', './ServiceProgress': 'ServiceProgress',
    './ui': { MotionPressable: 'MotionPressable', PrimaryButton: 'PrimaryButton', FieldError: 'FieldError',
      ChoiceCard: 'ChoiceCard', SecondaryButton: 'SecondaryButton', ScreenContainer: 'ScreenContainer',
      ScreenHeader: 'ScreenHeader', TextField: 'TextField' },
    './BookingLocationField': 'BookingLocationField', '../api/requests': {},
    '../api/workers': { fetchWorkers() { throw new Error('Unexpected search without a time'); } },
    '../api/profile': { hasFarmPin: () => false }, '../api/offer-time': {},
    '../theme': { colors: {}, radii: {}, shadows: {}, spacing: {} },
    '../api/tractor-booking-config': requireConfig(),
    '../api/tractor-duration': { formatTractorDuration: (hours) => `${hours} hours` },
  };
  function requireConfig() {
    const source = fs.readFileSync(path.join(__dirname, '../api/tractor-booking-config.ts'), 'utf8');
    const output = ts.transpile(source, { module: ts.ModuleKind.CommonJS });
    const config = { exports: {} };
    new Function('module', 'exports', output)(config, config.exports);
    return config.exports;
  }
  const source = fs.readFileSync(path.join(__dirname, '../components', file), 'utf8');
  const output = ts.transpile(source, { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true });
  const module = { exports: {} };
  new Function('module', 'exports', 'require', output)(module, module.exports, (name) => {
    if (name in modules) return modules[name];
    return require(name);
  });
  return (props) => { cursor = 0; return module.exports.default(props); };
}

const createPicker = () => createScreen('TractorAvailabilityPicker.tsx');

function elements(tree, predicate, found = []) {
  if (Array.isArray(tree)) { tree.forEach((child) => elements(child, predicate, found)); return found; }
  if (!tree || typeof tree !== 'object' || !tree.props) return found;
  if (predicate(tree)) found.push(tree);
  elements(tree.props.children, predicate, found);
  return found;
}

const props = { worker: { id: 'driver', name: 'Driver' }, date: '2030-01-10', initialDuration: 1, onClose() {} };

test('changing duration clears the chosen start time', () => {
  const render = createPicker();
  let tree = render(props);
  elements(tree, (element) => element.type === 'TractorTimeSlots')[0].props.onSelect('09:00');
  tree = render(props);
  assert.equal(elements(tree, (element) => element.type === 'PrimaryButton')[0].props.disabled, false);
  const otherDuration = elements(tree, (element) => element.type === 'MotionPressable'
    && element.props.accessibilityState && !element.props.accessibilityState.selected)[0];
  otherDuration.props.onPress();
  tree = render(props);
  assert.equal(elements(tree, (element) => element.type === 'PrimaryButton')[0].props.disabled, true);
});

test('only one duration option is announced as selected in custom mode', () => {
  const render = createPicker();
  let tree = render(props);
  const custom = elements(tree, (element) => element.type === 'MotionPressable'
    && elements(element.props.children, (child) => child.props.children === 'Custom').length > 0)[0];
  assert.ok(custom);
  custom.props.onPress();
  tree = render(props);
  const selected = elements(tree, (element) => element.type === 'MotionPressable' && element.props.accessibilityState?.selected);
  assert.equal(selected.length, 1, 'Preset and Custom must not both appear selected');
  assert.equal(selected[0].props.children.props.children, 'Custom');
  const preset = elements(tree, (element) => element.type === 'MotionPressable'
    && element.props.children?.props?.children === '1 hours')[0];
  assert.ok(preset);
  preset.props.onPress();
  tree = render(props);
  const selectedPreset = elements(tree, (element) => element.type === 'MotionPressable' && element.props.accessibilityState?.selected);
  assert.equal(selectedPreset.length, 1);
  assert.equal(selectedPreset[0].props.children.props.children, '1 hours');
});

for (const driver of [null, 'driver']) {
  test(`changing date clears the start time ${driver ? 'for a selected driver' : 'for general search'}`, () => {
    const render = createScreen('TractorJobFlowScreen.tsx');
    const flowProps = {
      farmerId: 'farmer', farms: [], homeLocation: { address: 'Farm', latitude: 17, longitude: 78 },
      initialWorkerId: driver, initialScheduledDate: '2035-01-10', initialScheduledTime: '09:00',
      onBack() {}, onFarmsChange() {}, onOpenBookings() {},
    };
    let tree = render(flowProps);
    const dropdown = (label) => elements(tree, (element) => element.type?.name === 'DropdownField' && element.props.label === label)[0];
    const slots = () => elements(tree, (element) => element.type === 'TractorTimeSlots')[0];
    dropdown('DATE').props.onSelect('2035-01-10');
    tree = render(flowProps);
    assert.equal(driver ? slots().props.selectedTime : dropdown('START TIME').props.value, '09:00');
    dropdown('DATE').props.onSelect('2035-01-11');
    tree = render(flowProps);
    assert.equal(driver ? slots().props.selectedTime : dropdown('START TIME').props.value, driver ? undefined : 'Select start time');
    tree.props.footer.props.onPress();
    tree = render(flowProps);
    assert.ok(elements(tree, (element) => element.type === 'FieldError' && element.props.children === 'Choose a start time for this date.').length);
    if (driver) slots().props.onSelect('10:00');
    else dropdown('START TIME').props.onSelect('10:00');
    tree = render(flowProps);
    assert.equal(driver ? slots().props.selectedTime : dropdown('START TIME').props.value, '10:00');
    assert.equal(elements(tree, (element) => element.type === 'FieldError' && element.props.children === 'Choose a start time for this date.').length, 0);
  });
}
