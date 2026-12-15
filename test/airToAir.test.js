import { test } from 'node:test';
import assert from 'node:assert/strict';

import { createFakeGladys } from './helpers/fakeGladys.js';

import {
  buildDevice,
  readStates,
  buildNullPayload,
  buildSetPayload,
  buildChangesPayloads,
  getSetting,
  findUnitByExternalId,
  AC_MODE,
  AC_SWING_VERTICAL,
  AC_SWING_HORIZONTAL,
  AC_FAN_SPEED,
  NO_ERROR_TEXT,
  WIFI_SIGNAL_MAX,
  WIFI_SIGNAL_MIN,
  readErrorText,
} from '../src/devices/airToAir.js';

const gladys = createFakeGladys();

const buildUnit = (overrides = {}) => ({
  id: 'unit-1',
  givenDisplayName: 'Salon',
  connectedInterfaceType: 'fourthGenWifi',
  buildingId: 'b1',
  capabilities: {
    minTempHeat: 8,
    maxTempHeat: 31,
    minTempCoolDry: 16,
    maxTempCoolDry: 31,
    minTempAutomatic: 16,
    maxTempAutomatic: 31,
  },
  settings: [
    { name: 'Power', value: 'True' },
    { name: 'OperationMode', value: 'Cool' },
    { name: 'SetTemperature', value: '21' },
    { name: 'RoomTemperature', value: '23.5' },
    { name: 'SetFanSpeed', value: 'Four' },
    { name: 'VaneVerticalDirection', value: 'Swing' },
    { name: 'VaneHorizontalDirection', value: 'Auto' },
    { name: 'InStandbyMode', value: 'False' },
  ],
  ...overrides,
});

test('getSetting reads a value or undefined', () => {
  assert.equal(getSetting(buildUnit(), 'Power'), 'True');
  assert.equal(getSetting(buildUnit(), 'Nope'), undefined);
  assert.equal(getSetting({}, 'Power'), undefined);
});

test('buildDevice maps a fully equipped unit to all nine features', () => {
  const device = buildDevice(gladys, buildUnit());
  assert.equal(device.name, 'Salon');
  assert.equal(device.external_id, 'ext:test:ata:unit-1');
  assert.equal(device.model, 'fourthGenWifi');
  assert.equal(device.poll_frequency, 60000);
  // `poll_frequency` alone is inert: the Gladys scheduler polls the devices
  // flagged `should_poll`.
  assert.equal(device.should_poll, true);
  // The fixture has a fan and both vanes: power, mode, target and room
  // temperature, fan speed, the two swings, the Wi-Fi signal and the error.
  assert.equal(device.features.length, 9);
  const temp = device.features.find((f) => f.external_id.endsWith(':temperature'));
  assert.equal(temp.min, 8);
  assert.equal(temp.max, 31);
  // No half-degree capability on the base fixture -> whole-degree step.
  assert.equal(temp.step, 1);

  // No selector is published: the core derives a unique one at creation
  // (buildUniqueSelector) and strips any selector sent by an integration.
  assert.equal(device.selector, undefined);
  device.features.forEach((f) => assert.equal(f.selector, undefined));
});

test('buildDevice exposes the full AC mode range', () => {
  const device = buildDevice(gladys, buildUnit());
  const mode = device.features.find((f) => f.external_id.endsWith(':mode'));
  assert.equal(mode.min, AC_MODE.AUTO);
  assert.equal(mode.max, AC_MODE.FAN);
  Object.values(AC_MODE).forEach((value) => {
    assert.ok(value >= mode.min && value <= mode.max, `mode ${value} is within bounds`);
  });
});

test('buildDevice sets the setpoint step from hasHalfDegreeIncrements', () => {
  // Confirmed live: units reporting hasHalfDegreeIncrements accept a 0.5 step
  // (26.5 round-tripped through the real API). Anything else stays whole-degree.
  const halfUnit = buildUnit({
    capabilities: { minTempCoolDry: 16, maxTempCoolDry: 31, hasHalfDegreeIncrements: true },
  });
  const halfStep = buildDevice(gladys, halfUnit).features.find((f) =>
    f.external_id.endsWith(':temperature'),
  );
  assert.equal(halfStep.step, 0.5);

  const wholeUnit = buildUnit({
    capabilities: { minTempCoolDry: 16, maxTempCoolDry: 31, hasHalfDegreeIncrements: false },
  });
  const wholeStep = buildDevice(gladys, wholeUnit).features.find((f) =>
    f.external_id.endsWith(':temperature'),
  );
  assert.equal(wholeStep.step, 1);

  // Missing capability -> safe whole-degree default, never a phantom 0.5.
  const unknown = buildDevice(gladys, { id: 'x', settings: [] }).features.find((f) =>
    f.external_id.endsWith(':temperature'),
  );
  assert.equal(unknown.step, 1);
});

test('buildDevice falls back to unit id and default bounds', () => {
  const device = buildDevice(gladys, { id: 'x', settings: [] });
  assert.equal(device.name, 'x');
  assert.equal(device.model, undefined);
  const temp = device.features.find((f) => f.external_id.endsWith(':temperature'));
  assert.equal(temp.min, 10);
  assert.equal(temp.max, 31);
});

test('readStates publishes power, mode and temperatures', () => {
  const states = readStates(gladys, buildUnit());
  assert.deepEqual(states, [
    { device_feature_external_id: 'ext:test:ata:unit-1:power', state: 1 },
    { device_feature_external_id: 'ext:test:ata:unit-1:mode', state: AC_MODE.COOLING },
    { device_feature_external_id: 'ext:test:ata:unit-1:temperature', state: 21 },
    { device_feature_external_id: 'ext:test:ata:unit-1:room-temperature', state: 23.5 },
    { device_feature_external_id: 'ext:test:ata:unit-1:fan-speed', state: AC_FAN_SPEED.MID_HIGH },
    {
      device_feature_external_id: 'ext:test:ata:unit-1:swing-vertical',
      state: AC_SWING_VERTICAL.SWING,
    },
    {
      device_feature_external_id: 'ext:test:ata:unit-1:swing-horizontal',
      state: AC_SWING_HORIZONTAL.AUTO,
    },
  ]);
});

test('readStates skips an unknown mode and non-numeric temperatures', () => {
  const states = readStates(
    gladys,
    buildUnit({
      settings: [
        { name: 'Power', value: 'False' },
        { name: 'OperationMode', value: 'Weird' },
        { name: 'SetTemperature', value: '' },
        { name: 'RoomTemperature', value: 'abc' },
      ],
    }),
  );
  assert.deepEqual(states, [{ device_feature_external_id: 'ext:test:ata:unit-1:power', state: 0 }]);
});

test('buildNullPayload changes nothing: every control field is null', () => {
  assert.deepEqual(buildNullPayload(), {
    power: null,
    operationMode: null,
    setFanSpeed: null,
    vaneHorizontalDirection: null,
    vaneVerticalDirection: null,
    setTemperature: null,
    temperatureIncrementOverride: null,
    inStandbyMode: null,
  });
});

test('buildSetPayload sets the changed field only, never the current state', () => {
  const unit = buildUnit();
  // Off: power alone, the mode is not echoed back.
  assert.deepEqual(buildSetPayload(gladys, unit, 'ext:test:ata:unit-1:power', 0), {
    ...buildNullPayload(),
    power: false,
  });

  // A mode change never carries `power`: it cannot switch an off unit on.
  const mode = buildSetPayload(gladys, unit, 'ext:test:ata:unit-1:mode', AC_MODE.HEATING);
  assert.deepEqual(mode, { ...buildNullPayload(), operationMode: 'Heat' });

  const temp = buildSetPayload(gladys, unit, 'ext:test:ata:unit-1:temperature', 22);
  assert.deepEqual(temp, { ...buildNullPayload(), setTemperature: 22 });
});

test('buildChangesPayloads puts several changes in one payload', () => {
  const payloads = buildChangesPayloads(gladys, buildUnit(), [
    { featureExternalId: 'ext:test:ata:unit-1:mode', value: AC_MODE.HEATING },
    { featureExternalId: 'ext:test:ata:unit-1:fan-speed', value: AC_FAN_SPEED.AUTO },
    { featureExternalId: 'ext:test:ata:unit-1:swing-vertical', value: AC_SWING_VERTICAL.AUTO },
  ]);
  assert.deepEqual(payloads, [
    {
      ...buildNullPayload(),
      operationMode: 'Heat',
      setFanSpeed: 'Auto',
      vaneVerticalDirection: 'Auto',
    },
  ]);
});

test('buildChangesPayloads never sends both vane axes in one payload', () => {
  const payloads = buildChangesPayloads(gladys, buildUnit(), [
    { featureExternalId: 'ext:test:ata:unit-1:swing-horizontal', value: AC_SWING_HORIZONTAL.SWING },
    { featureExternalId: 'ext:test:ata:unit-1:mode', value: AC_MODE.COOLING },
    { featureExternalId: 'ext:test:ata:unit-1:swing-vertical', value: AC_SWING_VERTICAL.SWING },
  ]);
  assert.deepEqual(payloads, [
    { ...buildNullPayload(), operationMode: 'Cool', vaneVerticalDirection: 'Swing' },
    { ...buildNullPayload(), vaneHorizontalDirection: 'Swing' },
  ]);

  // The horizontal axis alone shares the payload of the other changes.
  const horizontalOnly = buildChangesPayloads(gladys, buildUnit(), [
    { featureExternalId: 'ext:test:ata:unit-1:mode', value: AC_MODE.COOLING },
    { featureExternalId: 'ext:test:ata:unit-1:swing-horizontal', value: AC_SWING_HORIZONTAL.AUTO },
  ]);
  assert.equal(horizontalOnly.length, 1);
  assert.equal(horizontalOnly[0].vaneHorizontalDirection, 'Auto');
});

test('buildChangesPayloads refuses an empty or a partly unwritable change list', () => {
  const unit = buildUnit();
  assert.equal(buildChangesPayloads(gladys, unit, []), null);
  assert.equal(
    buildChangesPayloads(gladys, unit, [
      { featureExternalId: 'ext:test:ata:unit-1:power', value: 0 },
      { featureExternalId: 'ext:test:ata:unit-1:room-temperature', value: 20 },
    ]),
    null,
  );
});

test('buildSetPayload returns null for a read-only feature', () => {
  assert.equal(
    buildSetPayload(gladys, buildUnit(), 'ext:test:ata:unit-1:room-temperature', 22),
    null,
  );
});

test('findUnitByExternalId matches by device external id', () => {
  const units = [buildUnit({ id: 'a' }), buildUnit({ id: 'b' })];
  const found = findUnitByExternalId(gladys, units, 'ext:test:ata:b');
  assert.equal(found.id, 'b');
  assert.equal(findUnitByExternalId(gladys, units, 'ext:test:ata:z'), undefined);
});

// --- Vanes (swing) -----------------------------------------------------------

test('buildDevice exposes both swing features when the unit reports vanes', () => {
  const device = buildDevice(gladys, buildUnit());
  const vertical = device.features.find((f) => f.external_id.endsWith(':swing-vertical'));
  const horizontal = device.features.find((f) => f.external_id.endsWith(':swing-horizontal'));

  assert.equal(vertical.type, 'swing-vertical');
  assert.equal(horizontal.type, 'swing-horizontal');
  [vertical, horizontal].forEach((feature) => {
    assert.equal(feature.category, 'air-conditioning');
    assert.equal(feature.read_only, false);
    assert.equal(feature.min, 0);
    assert.equal(feature.max, 8);
    // Gladys offers only the positions declared here instead of its full catalog:
    // Auto first, then swing and the five positions. Never OFF, which MELCloud lacks.
    assert.deepEqual(
      feature.supported_options.map((option) => option.value),
      [8, 1, 2, 3, 4, 5, 6],
    );
    feature.supported_options.forEach((option, index) => {
      assert.equal(option.sort_order, index);
      assert.ok(option.label.length > 0);
    });
    assert.equal(feature.supported_options[0].label, 'Auto');
  });
  assert.equal(horizontal.supported_options[2].label, 'Left');
});

test('buildDevice omits a swing feature the unit does not report', () => {
  const unit = buildUnit({
    settings: [
      { name: 'Power', value: 'True' },
      { name: 'VaneVerticalDirection', value: 'Auto' },
    ],
  });
  const ids = buildDevice(gladys, unit).features.map((f) => f.external_id);
  assert.ok(ids.some((id) => id.endsWith(':swing-vertical')));
  assert.ok(!ids.some((id) => id.endsWith(':swing-horizontal')));
});

test('readStates maps the vane directions to the Gladys swing values', () => {
  const states = readStates(
    gladys,
    buildUnit({
      settings: [
        { name: 'Power', value: 'True' },
        { name: 'VaneVerticalDirection', value: 'Swing' },
        { name: 'VaneHorizontalDirection', value: 'Centre' },
      ],
    }),
  );
  const byId = Object.fromEntries(states.map((s) => [s.device_feature_external_id, s.state]));
  assert.equal(byId['ext:test:ata:unit-1:swing-vertical'], AC_SWING_VERTICAL.SWING);
  assert.equal(byId['ext:test:ata:unit-1:swing-horizontal'], AC_SWING_HORIZONTAL.POSITION_3);
});

test('readStates maps "Auto" onto the Gladys AUTO swing value', () => {
  const states = readStates(
    gladys,
    buildUnit({
      settings: [
        { name: 'Power', value: 'True' },
        { name: 'VaneVerticalDirection', value: 'Auto' },
        { name: 'VaneHorizontalDirection', value: 'Auto' },
      ],
    }),
  );
  const byId = Object.fromEntries(states.map((s) => [s.device_feature_external_id, s.state]));
  assert.equal(byId['ext:test:ata:unit-1:swing-vertical'], AC_SWING_VERTICAL.AUTO);
  assert.equal(byId['ext:test:ata:unit-1:swing-horizontal'], AC_SWING_HORIZONTAL.AUTO);
});

test('readStates also accepts the integer vane codes', () => {
  // The real-time feed sends codes, and they are NOT the string order:
  // vertical Swing is 6, horizontal Swing is 7.
  const states = readStates(
    gladys,
    buildUnit({
      settings: [
        { name: 'Power', value: 'True' },
        { name: 'VaneVerticalDirection', value: 6 },
        { name: 'VaneHorizontalDirection', value: '7' },
      ],
    }),
  );
  const byId = Object.fromEntries(states.map((s) => [s.device_feature_external_id, s.state]));
  assert.equal(byId['ext:test:ata:unit-1:swing-vertical'], AC_SWING_VERTICAL.SWING);
  assert.equal(byId['ext:test:ata:unit-1:swing-horizontal'], AC_SWING_HORIZONTAL.SWING);
});

test('readStates skips an unknown vane direction', () => {
  const states = readStates(
    gladys,
    buildUnit({
      settings: [
        { name: 'Power', value: 'True' },
        { name: 'VaneVerticalDirection', value: 'Nope' },
      ],
    }),
  );
  const ids = states.map((s) => s.device_feature_external_id);
  assert.ok(!ids.includes('ext:test:ata:unit-1:swing-vertical'));
});

test('buildSetPayload sends one vane axis and leaves the other one null', () => {
  const unit = buildUnit();

  const vertical = buildSetPayload(gladys, unit, 'ext:test:ata:unit-1:swing-vertical', 4);
  assert.equal(vertical.vaneVerticalDirection, 'Three');
  assert.equal(vertical.vaneHorizontalDirection, null);
  assert.equal(vertical.operationMode, null);

  const horizontal = buildSetPayload(gladys, unit, 'ext:test:ata:unit-1:swing-horizontal', 1);
  assert.equal(horizontal.vaneHorizontalDirection, 'Swing');
  assert.equal(horizontal.vaneVerticalDirection, null);
});

test('buildSetPayload maps every swing value both ways', () => {
  const unit = buildUnit();
  const published = (values) => Object.values(values).filter((value) => value !== 0);
  published(AC_SWING_VERTICAL).forEach((value) => {
    const payload = buildSetPayload(gladys, unit, 'ext:test:ata:unit-1:swing-vertical', value);
    assert.ok(payload, `vertical ${value} is writable`);
    assert.equal(
      readStates(gladys, {
        ...unit,
        settings: [{ name: 'VaneVerticalDirection', value: payload.vaneVerticalDirection }],
      }).find((s) => s.device_feature_external_id.endsWith(':swing-vertical')).state,
      value,
      `vertical ${value} round-trips`,
    );
  });
  published(AC_SWING_HORIZONTAL).forEach((value) => {
    const payload = buildSetPayload(gladys, unit, 'ext:test:ata:unit-1:swing-horizontal', value);
    assert.ok(payload, `horizontal ${value} is writable`);
  });
});

test('buildSetPayload still reads OFF as Auto, for scenes saved before AUTO existed', () => {
  const unit = buildUnit();
  const vertical = buildSetPayload(gladys, unit, 'ext:test:ata:unit-1:swing-vertical', 0);
  const horizontal = buildSetPayload(gladys, unit, 'ext:test:ata:unit-1:swing-horizontal', 0);
  assert.equal(vertical.vaneVerticalDirection, 'Auto');
  assert.equal(horizontal.vaneHorizontalDirection, 'Auto');
});

test('buildSetPayload rejects a swing value outside the mapping', () => {
  assert.equal(
    buildSetPayload(gladys, buildUnit(), 'ext:test:ata:unit-1:swing-vertical', 99),
    null,
  );
});

// --- Fan speed ---------------------------------------------------------------

test('buildDevice exposes the fan speed with the unit own number of speeds', () => {
  const device = buildDevice(gladys, buildUnit());
  const fan = device.features.find((f) => f.external_id.endsWith(':fan-speed'));
  assert.equal(fan.type, 'fan-speed');
  assert.equal(fan.category, 'air-conditioning');
  assert.equal(fan.read_only, false);
  assert.equal(fan.min, AC_FAN_SPEED.AUTO);
  assert.equal(fan.max, AC_FAN_SPEED.HIGH);
  // No numberOfFanSpeeds in the fixture: the full range.
  assert.deepEqual(
    fan.supported_options.map((o) => o.value),
    [0, 1, 2, 3, 4, 5],
  );
});

test('a unit with fewer speeds only offers the ones it has', () => {
  const unit = buildUnit({ capabilities: { numberOfFanSpeeds: 3 } });
  const fan = buildDevice(gladys, unit).features.find((f) => f.external_id.endsWith(':fan-speed'));
  // Auto plus speeds 1-3, never a dead speed 4 or 5.
  assert.deepEqual(
    fan.supported_options.map((o) => o.value),
    [AC_FAN_SPEED.AUTO, AC_FAN_SPEED.LOW, AC_FAN_SPEED.LOW_MID, AC_FAN_SPEED.MID],
  );
  assert.deepEqual(
    fan.supported_options.map((o) => o.sort_order),
    [0, 1, 2, 3],
  );
});

test('an absurd number of speeds is clamped to what MELCloud defines', () => {
  [0, -1, 99, null, 'x'].forEach((numberOfFanSpeeds) => {
    const unit = buildUnit({ capabilities: { numberOfFanSpeeds } });
    const fan = buildDevice(gladys, unit).features.find((f) =>
      f.external_id.endsWith(':fan-speed'),
    );
    assert.equal(
      fan.supported_options.length,
      6,
      `${numberOfFanSpeeds} falls back to the full range`,
    );
  });
});

test('buildDevice omits the fan speed on a unit that reports none', () => {
  const unit = buildUnit({ settings: [{ name: 'Power', value: 'True' }] });
  const ids = buildDevice(gladys, unit).features.map((f) => f.external_id);
  assert.ok(!ids.some((id) => id.endsWith(':fan-speed')));
});

test('readStates maps the fan speed, including the integer code form', () => {
  const read = (value) => {
    const states = readStates(gladys, buildUnit({ settings: [{ name: 'SetFanSpeed', value }] }));
    const match = states.find((s) => s.device_feature_external_id.endsWith(':fan-speed'));
    return match ? match.state : undefined;
  };
  assert.equal(read('Auto'), AC_FAN_SPEED.AUTO);
  assert.equal(read('One'), AC_FAN_SPEED.LOW);
  assert.equal(read('Five'), AC_FAN_SPEED.HIGH);
  assert.equal(read(3), AC_FAN_SPEED.MID);
  assert.equal(read('5'), AC_FAN_SPEED.HIGH);
  // "Off" only ever appears on ActualFanSpeed and has no Gladys equivalent.
  assert.equal(read('Off'), undefined);
  assert.equal(read('Nope'), undefined);
});

test('buildSetPayload round-trips every fan speed', () => {
  const unit = buildUnit();
  Object.values(AC_FAN_SPEED).forEach((value) => {
    const payload = buildSetPayload(gladys, unit, 'ext:test:ata:unit-1:fan-speed', value);
    assert.ok(payload, `speed ${value} is writable`);
    const back = readStates(
      gladys,
      buildUnit({ settings: [{ name: 'SetFanSpeed', value: payload.setFanSpeed }] }),
    ).find((s) => s.device_feature_external_id.endsWith(':fan-speed'));
    assert.equal(back.state, value, `speed ${value} round-trips`);
  });
});

test('buildSetPayload sends the speed alone and rejects an unknown speed', () => {
  const unit = buildUnit();
  const payload = buildSetPayload(gladys, unit, 'ext:test:ata:unit-1:fan-speed', AC_FAN_SPEED.LOW);
  assert.equal(payload.setFanSpeed, 'One');
  assert.equal(payload.operationMode, null);
  assert.equal(payload.setTemperature, null);
  assert.equal(buildSetPayload(gladys, unit, 'ext:test:ata:unit-1:fan-speed', 99), null);
});

test('buildDevice adds a read-only Wi-Fi signal in dBm and a text error feature', () => {
  const device = buildDevice(gladys, buildUnit());
  const signal = device.features.find((f) => f.external_id === 'ext:test:ata:unit-1:wifi-signal');
  assert.deepEqual(
    {
      category: signal.category,
      type: signal.type,
      min: signal.min,
      max: signal.max,
      read_only: signal.read_only,
      keep_history: signal.keep_history,
    },
    {
      category: 'signal',
      type: 'integer',
      min: WIFI_SIGNAL_MIN,
      max: WIFI_SIGNAL_MAX,
      read_only: true,
      keep_history: true,
    },
  );
  const error = device.features.find((f) => f.external_id === 'ext:test:ata:unit-1:error');
  assert.equal(error.name, 'Error code');
  assert.equal(error.category, 'text');
  assert.equal(error.type, 'text');
  assert.equal(error.read_only, true);
  assert.equal(buildSetPayload(gladys, buildUnit(), signal.external_id, -50), null);
  assert.equal(buildSetPayload(gladys, buildUnit(), error.external_id, 1), null);
});

test('readErrorText reads IsInError and ErrorCode', () => {
  const withSettings = (settings) => buildUnit({ settings });
  assert.equal(readErrorText(buildUnit()), null, 'not reported');
  assert.equal(readErrorText(withSettings([{ name: 'IsInError', value: 'False' }])), NO_ERROR_TEXT);
  assert.equal(readErrorText(withSettings([{ name: 'IsInError', value: false }])), NO_ERROR_TEXT);
  assert.equal(
    readErrorText(
      withSettings([
        { name: 'IsInError', value: 'True' },
        { name: 'ErrorCode', value: 'E6' },
      ]),
    ),
    'E6',
  );
  assert.equal(
    readErrorText(
      withSettings([
        { name: 'IsInError', value: 'true' },
        { name: 'ErrorCode', value: '' },
      ]),
    ),
    'Error',
  );
});

test('readStates publishes the error as a text state', () => {
  const unit = buildUnit();
  unit.settings.push({ name: 'IsInError', value: 'False' }, { name: 'ErrorCode', value: '' });
  const states = readStates(gladys, unit);
  assert.deepEqual(states.at(-1), {
    device_feature_external_id: 'ext:test:ata:unit-1:error',
    text: NO_ERROR_TEXT,
  });
});
