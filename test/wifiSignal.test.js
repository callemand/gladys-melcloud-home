import { test } from 'node:test';
import assert from 'node:assert/strict';

import { createWifiSignalReader } from '../src/wifiSignal.js';

const at = (iso, value) => ({ value, time: new Date(iso) });

test('a reading is published once, stamped with its own time', async () => {
  const readings = [at('2026-11-23T10:00:00Z', -64), at('2026-11-23T10:00:00Z', -64)];
  const reader = createWifiSignalReader({ getWifiSignal: async () => readings.shift() });
  assert.deepEqual(await reader.read('u1', 'f1'), {
    device_feature_external_id: 'f1',
    state: -64,
    created_at: '2026-11-23T10:00:00.000Z',
  });
  assert.equal(await reader.read('u1', 'f1'), null, 'same reading: nothing new');
});

test('a newer reading is published, an older one is not', async () => {
  const readings = [
    at('2026-11-23T10:00:00Z', -64),
    at('2026-11-23T09:00:00Z', -70),
    at('2026-11-23T10:30:00Z', -58),
  ];
  const reader = createWifiSignalReader({ getWifiSignal: async () => readings.shift() });
  await reader.read('u1', 'f1');
  assert.equal(await reader.read('u1', 'f1'), null);
  assert.equal((await reader.read('u1', 'f1')).state, -58);
});

test('features are tracked apart, and forget publishes again', async () => {
  const reader = createWifiSignalReader({
    getWifiSignal: async () => at('2026-11-23T10:00:00Z', -64),
  });
  assert.ok(await reader.read('u1', 'f1'));
  assert.ok(await reader.read('u2', 'f2'));
  assert.equal(await reader.read('u1', 'f1'), null);
  reader.forget();
  assert.ok(await reader.read('u1', 'f1'));
});

test('no reading or a failed request publishes nothing', async () => {
  const empty = createWifiSignalReader({ getWifiSignal: async () => null });
  assert.equal(await empty.read('u1', 'f1'), null);
  const failing = createWifiSignalReader({
    getWifiSignal: async () => {
      throw Object.assign(new Error('Request failed with status code 500'), {
        response: { status: 500, data: { title: 'An error occurred' } },
      });
    },
  });
  assert.equal(await failing.read('u1', 'f1'), null);
});

test('the widget gets the newest reading of a unit, even one published already', async () => {
  const readings = [
    at('2026-11-23T10:00:00Z', -64),
    at('2026-11-23T10:00:00Z', -64),
    at('2026-11-23T09:00:00Z', -70),
    null,
  ];
  const reader = createWifiSignalReader({ getWifiSignal: async () => readings.shift() });
  assert.equal(reader.latest('u1'), undefined, 'nothing before the first reading');
  await reader.read('u1', 'f1');
  await reader.read('u1', 'f1');
  assert.equal(reader.latest('u1'), -64);
  await reader.read('u1', 'f1');
  assert.equal(reader.latest('u1'), -64, 'an older reading does not replace it');
  await reader.read('u1', 'f1');
  reader.forget();
  assert.equal(reader.latest('u1'), -64, 'kept across an empty answer and forget');
  assert.equal(reader.latest('u2'), undefined);
});

test('a failed request is remembered until the unit answers again', async () => {
  const answers = [
    () => {
      throw new Error('Request failed with status code 500');
    },
    () => null,
    () => {
      throw new Error('Request failed with status code 500');
    },
    () => at('2026-11-23T10:00:00Z', -64),
  ];
  const reader = createWifiSignalReader({ getWifiSignal: async () => answers.shift()() });
  assert.equal(reader.failed('u1'), false);
  await reader.read('u1', 'f1');
  assert.equal(reader.failed('u1'), true);
  assert.equal(reader.failed('u2'), false, 'per unit');
  await reader.read('u1', 'f1');
  assert.equal(reader.failed('u1'), false, 'an empty answer is not a failure');
  await reader.read('u1', 'f1');
  assert.equal(reader.failed('u1'), true);
  await reader.read('u1', 'f1');
  assert.equal(reader.failed('u1'), false);
});
