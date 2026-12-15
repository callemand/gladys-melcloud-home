// AIR-TO-AIR unit (air conditioner).
//
// State comes as a `settings: [{name, value}]` array of STRINGS ("True",
// "Cool", "28"). Commands go to `PUT /monitor/ataunit/{id}` as a flat camelCase
// object; a change is overlaid on the current state so the rest is preserved.

import {
  DEVICE_FEATURE_CATEGORIES,
  DEVICE_FEATURE_TYPES,
  DEVICE_FEATURE_UNITS,
} from '@gladysassistant/integration-sdk';

import { POLL_FREQUENCY } from '../config.js';

export const DEVICE_TYPE = 'ata';

// The SDK's constant mirror stops at `target-temperature`; the swing types are
// defined by the Gladys core (4.84.2+), which is what validates the payload.
const SWING_FEATURE_TYPE = {
  VERTICAL: 'swing-vertical',
  HORIZONTAL: 'swing-horizontal',
};
const FAN_SPEED_FEATURE_TYPE = 'fan-speed';

export const FEATURE = {
  POWER: 'power',
  MODE: 'mode',
  TEMPERATURE: 'temperature',
  ROOM_TEMPERATURE: 'room-temperature',
  SWING_VERTICAL: 'swing-vertical',
  SWING_HORIZONTAL: 'swing-horizontal',
  FAN_SPEED: 'fan-speed',
  WIFI_SIGNAL: 'wifi-signal',
  ERROR: 'error',
};

// The Wi-Fi signal is in dBm. Gladys draws a signal feature as 0 to 5 bars
// spread between min and max: -90 dBm (unusable) to -30 dBm (next to the box).
export const WIFI_SIGNAL_MIN = -90;
export const WIFI_SIGNAL_MAX = -30;
// The text of the error feature when the unit reports none.
export const NO_ERROR_TEXT = 'OK';

// Gladys AC_MODE values (mirrors the Gladys core constants; the SDK does not
// export them).
export const AC_MODE = {
  AUTO: 0,
  COOLING: 1,
  HEATING: 2,
  DRYING: 3,
  FAN: 4,
};

// MELCloud Home air-to-air operation modes (REST string values).
export const ATA_OPERATION_MODE = {
  HEAT: 'Heat',
  DRY: 'Dry',
  COOL: 'Cool',
  FAN: 'Fan',
  AUTOMATIC: 'Automatic',
};

const MODE_TO_GLADYS = {
  [ATA_OPERATION_MODE.HEAT]: AC_MODE.HEATING,
  [ATA_OPERATION_MODE.DRY]: AC_MODE.DRYING,
  [ATA_OPERATION_MODE.COOL]: AC_MODE.COOLING,
  [ATA_OPERATION_MODE.FAN]: AC_MODE.FAN,
  [ATA_OPERATION_MODE.AUTOMATIC]: AC_MODE.AUTO,
};

const MODE_TO_MELCLOUD = {
  [AC_MODE.HEATING]: ATA_OPERATION_MODE.HEAT,
  [AC_MODE.DRYING]: ATA_OPERATION_MODE.DRY,
  [AC_MODE.COOLING]: ATA_OPERATION_MODE.COOL,
  [AC_MODE.FAN]: ATA_OPERATION_MODE.FAN,
  [AC_MODE.AUTO]: ATA_OPERATION_MODE.AUTOMATIC,
};

// --- Vanes (swing) -----------------------------------------------------------
// Gladys swing values (mirrors the core AC_SWING_* constants; the SDK does not
// export them). MELCloud's "Auto" is the core AUTO value: the unit picks the
// direction itself. Before that value existed it was mapped on OFF, so OFF is
// still accepted as an alias of Auto in commands (scenes saved back then), but
// never published.
export const AC_SWING_VERTICAL = {
  OFF: 0,
  SWING: 1,
  POSITION_1: 2,
  POSITION_2: 3,
  POSITION_3: 4,
  POSITION_4: 5,
  POSITION_5: 6,
  AUTO: 8,
};

export const AC_SWING_HORIZONTAL = {
  OFF: 0,
  SWING: 1,
  POSITION_1: 2,
  POSITION_2: 3,
  POSITION_3: 4,
  POSITION_4: 5,
  POSITION_5: 6,
  AUTO: 8,
};

// MELCloud Home vane directions. `/context` reports them as these strings; the
// values are confirmed against two independent reverse-engineering efforts
// (erwindouna/aiomelcloudhome, mgcrea/homebridge-melcloud-home). Note the
// British spelling of "Centre".
export const VANE_VERTICAL = {
  AUTO: 'Auto',
  SWING: 'Swing',
  ONE: 'One',
  TWO: 'Two',
  THREE: 'Three',
  FOUR: 'Four',
  FIVE: 'Five',
};

export const VANE_HORIZONTAL = {
  AUTO: 'Auto',
  SWING: 'Swing',
  LEFT: 'Left',
  LEFT_CENTRE: 'LeftCentre',
  CENTRE: 'Centre',
  RIGHT_CENTRE: 'RightCentre',
  RIGHT: 'Right',
};

// The same field also travels as an integer code (the real-time WebSocket feed
// uses those, and a `/context` payload occasionally does too). Keeping the code
// tables lets us read either shape. Note the codes are NOT the string order:
// vertical Swing is 6, horizontal Swing is 7.
const VANE_VERTICAL_BY_CODE = {
  0: VANE_VERTICAL.AUTO,
  1: VANE_VERTICAL.ONE,
  2: VANE_VERTICAL.TWO,
  3: VANE_VERTICAL.THREE,
  4: VANE_VERTICAL.FOUR,
  5: VANE_VERTICAL.FIVE,
  6: VANE_VERTICAL.SWING,
};

const VANE_HORIZONTAL_BY_CODE = {
  0: VANE_HORIZONTAL.AUTO,
  1: VANE_HORIZONTAL.LEFT,
  2: VANE_HORIZONTAL.LEFT_CENTRE,
  3: VANE_HORIZONTAL.CENTRE,
  4: VANE_HORIZONTAL.RIGHT_CENTRE,
  5: VANE_HORIZONTAL.RIGHT,
  7: VANE_HORIZONTAL.SWING,
};

const SWING_VERTICAL_TO_GLADYS = {
  [VANE_VERTICAL.AUTO]: AC_SWING_VERTICAL.AUTO,
  [VANE_VERTICAL.SWING]: AC_SWING_VERTICAL.SWING,
  [VANE_VERTICAL.ONE]: AC_SWING_VERTICAL.POSITION_1,
  [VANE_VERTICAL.TWO]: AC_SWING_VERTICAL.POSITION_2,
  [VANE_VERTICAL.THREE]: AC_SWING_VERTICAL.POSITION_3,
  [VANE_VERTICAL.FOUR]: AC_SWING_VERTICAL.POSITION_4,
  [VANE_VERTICAL.FIVE]: AC_SWING_VERTICAL.POSITION_5,
};

const SWING_HORIZONTAL_TO_GLADYS = {
  [VANE_HORIZONTAL.AUTO]: AC_SWING_HORIZONTAL.AUTO,
  [VANE_HORIZONTAL.SWING]: AC_SWING_HORIZONTAL.SWING,
  [VANE_HORIZONTAL.LEFT]: AC_SWING_HORIZONTAL.POSITION_1,
  [VANE_HORIZONTAL.LEFT_CENTRE]: AC_SWING_HORIZONTAL.POSITION_2,
  [VANE_HORIZONTAL.CENTRE]: AC_SWING_HORIZONTAL.POSITION_3,
  [VANE_HORIZONTAL.RIGHT_CENTRE]: AC_SWING_HORIZONTAL.POSITION_4,
  [VANE_HORIZONTAL.RIGHT]: AC_SWING_HORIZONTAL.POSITION_5,
};

const invert = (map) =>
  Object.fromEntries(Object.entries(map).map(([melcloud, gladys]) => [gladys, melcloud]));

const SWING_VERTICAL_TO_MELCLOUD = {
  ...invert(SWING_VERTICAL_TO_GLADYS),
  [AC_SWING_VERTICAL.OFF]: VANE_VERTICAL.AUTO,
};
const SWING_HORIZONTAL_TO_MELCLOUD = {
  ...invert(SWING_HORIZONTAL_TO_GLADYS),
  [AC_SWING_HORIZONTAL.OFF]: VANE_HORIZONTAL.AUTO,
};

// The label is only a fallback in the Gladys UI (the static i18n key wins when
// there is one): it is what a core without the AUTO translation displays.
// Integer keys iterate in ascending order, so buildSwingOptions moves Auto
// (the highest value) back to the top of the list, where the remote has it.
const SWING_VERTICAL_LABELS = {
  [AC_SWING_VERTICAL.AUTO]: 'Auto',
  [AC_SWING_VERTICAL.SWING]: 'Swing',
  [AC_SWING_VERTICAL.POSITION_1]: 'Position 1',
  [AC_SWING_VERTICAL.POSITION_2]: 'Position 2',
  [AC_SWING_VERTICAL.POSITION_3]: 'Position 3',
  [AC_SWING_VERTICAL.POSITION_4]: 'Position 4',
  [AC_SWING_VERTICAL.POSITION_5]: 'Position 5',
};

const SWING_HORIZONTAL_LABELS = {
  [AC_SWING_HORIZONTAL.AUTO]: 'Auto',
  [AC_SWING_HORIZONTAL.SWING]: 'Swing',
  [AC_SWING_HORIZONTAL.POSITION_1]: 'Left',
  [AC_SWING_HORIZONTAL.POSITION_2]: 'Left centre',
  [AC_SWING_HORIZONTAL.POSITION_3]: 'Centre',
  [AC_SWING_HORIZONTAL.POSITION_4]: 'Right centre',
  [AC_SWING_HORIZONTAL.POSITION_5]: 'Right',
};

// --- Fan speed ---------------------------------------------------------------
// Gladys also has QUIET and TURBO, which MELCloud has no equivalent for.
export const AC_FAN_SPEED = {
  AUTO: 0,
  LOW: 1,
  LOW_MID: 2,
  MID: 3,
  MID_HIGH: 4,
  HIGH: 5,
};

// "Off" only ever comes back on ActualFanSpeed, never as a setpoint.
export const ATA_FAN_SPEED = {
  AUTO: 'Auto',
  ONE: 'One',
  TWO: 'Two',
  THREE: 'Three',
  FOUR: 'Four',
  FIVE: 'Five',
};

const FAN_SPEED_BY_CODE = {
  0: ATA_FAN_SPEED.AUTO,
  1: ATA_FAN_SPEED.ONE,
  2: ATA_FAN_SPEED.TWO,
  3: ATA_FAN_SPEED.THREE,
  4: ATA_FAN_SPEED.FOUR,
  5: ATA_FAN_SPEED.FIVE,
};

const FAN_SPEED_TO_GLADYS = {
  [ATA_FAN_SPEED.AUTO]: AC_FAN_SPEED.AUTO,
  [ATA_FAN_SPEED.ONE]: AC_FAN_SPEED.LOW,
  [ATA_FAN_SPEED.TWO]: AC_FAN_SPEED.LOW_MID,
  [ATA_FAN_SPEED.THREE]: AC_FAN_SPEED.MID,
  [ATA_FAN_SPEED.FOUR]: AC_FAN_SPEED.MID_HIGH,
  [ATA_FAN_SPEED.FIVE]: AC_FAN_SPEED.HIGH,
};

const FAN_SPEED_TO_MELCLOUD = invert(FAN_SPEED_TO_GLADYS);

const FAN_SPEED_LABELS = {
  [AC_FAN_SPEED.AUTO]: 'Auto',
  [AC_FAN_SPEED.LOW]: 'Speed 1',
  [AC_FAN_SPEED.LOW_MID]: 'Speed 2',
  [AC_FAN_SPEED.MID]: 'Speed 3',
  [AC_FAN_SPEED.MID_HIGH]: 'Speed 4',
  [AC_FAN_SPEED.HIGH]: 'Speed 5',
};

// Gladys value of the Nth speed, so `numberOfFanSpeeds` maps to a range.
const FAN_SPEED_BY_RANK = [
  AC_FAN_SPEED.LOW,
  AC_FAN_SPEED.LOW_MID,
  AC_FAN_SPEED.MID,
  AC_FAN_SPEED.MID_HIGH,
  AC_FAN_SPEED.HIGH,
];
const MAX_FAN_SPEEDS = FAN_SPEED_BY_RANK.length;

/**
 * Build the `supported_options` of the fan speed feature: Auto plus only the
 * speeds this unit actually has.
 * @param {object} unit - Air-to-air unit.
 * @returns {Array} The supported options.
 */
function buildFanSpeedOptions(unit) {
  const reported = (unit.capabilities || {}).numberOfFanSpeeds;
  const count =
    typeof reported === 'number' && reported > 0
      ? Math.min(reported, MAX_FAN_SPEEDS)
      : MAX_FAN_SPEEDS;
  const values = [AC_FAN_SPEED.AUTO, ...FAN_SPEED_BY_RANK.slice(0, count)];
  return values.map((value, index) => ({
    value,
    label: FAN_SPEED_LABELS[value],
    sort_order: index,
  }));
}

/**
 * Normalize an enum setting to its MELCloud string, accepting the integer code.
 * @param {string|number|undefined} value - The raw setting value.
 * @param {object} byCode - The code table of that setting.
 * @returns {string|undefined} The MELCloud string.
 */
function toEnumSetting(value, byCode) {
  if (value === undefined || value === null || value === '') {
    return undefined;
  }
  if (typeof value === 'number') {
    return byCode[value];
  }
  // A numeric string ("6") is a code; anything else is already a direction.
  return /^\d+$/.test(value) ? byCode[Number(value)] : value;
}

/**
 * Build the `supported_options` of a swing feature: Gladys then offers only
 * these positions instead of its full static catalog.
 * @param {object} labels - Label by Gladys value.
 * @param {number} auto - The Gladys AUTO value, listed first.
 * @returns {Array} The supported options.
 */
function buildSwingOptions(labels, auto) {
  const values = [
    auto,
    ...Object.keys(labels)
      .map(Number)
      .filter((value) => value !== auto),
  ];
  return values.map((value, index) => ({ value, label: labels[value], sort_order: index }));
}

/**
 * Read a value from the unit `settings` array.
 * @param {object} unit - Air-to-air unit.
 * @param {string} name - Setting name.
 * @returns {string|undefined} The setting value.
 */
export function getSetting(unit, name) {
  const setting = (unit.settings || []).find((currentSetting) => currentSetting.name === name);
  return setting ? setting.value : undefined;
}

function toNumber(value) {
  if (value === undefined || value === null || value === '') {
    return null;
  }
  const parsed = Number(value);
  return Number.isNaN(parsed) ? null : parsed;
}

/**
 * Setpoint bounds of one operation mode: heating goes lower than cooling.
 * Falls back on the bounds of every mode when the unit reports none for it.
 * @param {object} unit - Air-to-air unit.
 * @param {number} mode - The Gladys AC_MODE value.
 * @returns {{min: number, max: number}} The bounds.
 */
export function getModeTemperatureBounds(unit, mode) {
  const capabilities = unit.capabilities || {};
  const byMode = {
    [AC_MODE.HEATING]: [capabilities.minTempHeat, capabilities.maxTempHeat],
    [AC_MODE.COOLING]: [capabilities.minTempCoolDry, capabilities.maxTempCoolDry],
    [AC_MODE.DRYING]: [capabilities.minTempCoolDry, capabilities.maxTempCoolDry],
    [AC_MODE.AUTO]: [capabilities.minTempAutomatic, capabilities.maxTempAutomatic],
  };
  const [min, max] = byMode[mode] || [];
  const fallback = getTemperatureBounds(unit);
  return {
    min: typeof min === 'number' ? min : fallback.min,
    max: typeof max === 'number' ? max : fallback.max,
  };
}

function getTemperatureBounds(unit) {
  const capabilities = unit.capabilities || {};
  const mins = [
    capabilities.minTempHeat,
    capabilities.minTempCoolDry,
    capabilities.minTempAutomatic,
  ].filter((value) => typeof value === 'number');
  const maxs = [
    capabilities.maxTempHeat,
    capabilities.maxTempCoolDry,
    capabilities.maxTempAutomatic,
  ].filter((value) => typeof value === 'number');
  return {
    min: mins.length > 0 ? Math.min(...mins) : 10,
    max: maxs.length > 0 ? Math.max(...maxs) : 31,
  };
}

/**
 * The setpoint increment the unit accepts, in °C.
 *
 * `hasHalfDegreeIncrements` is a reliable capability (unlike the vane flags):
 * it reads true on units that genuinely step by 0.5, confirmed both by units
 * sitting on a .5 setpoint and by a live 26.5 round-trip. When it is not
 * explicitly true, fall back to whole degrees — the safe default, since
 * offering 0.5 on a whole-degree unit would let the UI pick a value it rounds.
 * @param {object} unit - Air-to-air unit.
 * @returns {number} 0.5 or 1.
 */
export function getTemperatureStep(unit) {
  return (unit.capabilities || {}).hasHalfDegreeIncrements === true ? 0.5 : 1;
}

/**
 * Build the Gladys discovery payload for one air-to-air unit.
 * @param {object} gladys - The SDK instance.
 * @param {object} unit - Air-to-air unit.
 * @returns {object} The Gladys device.
 */
export function buildDevice(gladys, unit) {
  const ids = gladys.externalIds(DEVICE_TYPE, unit.id);
  const { min, max } = getTemperatureBounds(unit);
  const step = getTemperatureStep(unit);
  const device = {
    name: unit.givenDisplayName || unit.id,
    external_id: ids.device,
    // The API exposes no AC model; the Wi-Fi interface type is the only descriptor.
    model: unit.connectedInterfaceType || undefined,
    // `poll_frequency` alone does NOT enable polling: the Gladys scheduler only
    // picks up devices whose `should_poll` is true.
    should_poll: true,
    poll_frequency: POLL_FREQUENCY,
    features: [
      {
        name: 'Power',
        external_id: ids.feature(FEATURE.POWER),
        category: DEVICE_FEATURE_CATEGORIES.AIR_CONDITIONING,
        type: DEVICE_FEATURE_TYPES.AIR_CONDITIONING.BINARY,
        min: 0,
        max: 1,
        read_only: false,
        has_feedback: true,
        keep_history: true,
      },
      {
        name: 'Mode',
        external_id: ids.feature(FEATURE.MODE),
        category: DEVICE_FEATURE_CATEGORIES.AIR_CONDITIONING,
        type: DEVICE_FEATURE_TYPES.AIR_CONDITIONING.MODE,
        // The AC_MODE range, not a binary: auto(0) -> fan(4).
        min: AC_MODE.AUTO,
        max: AC_MODE.FAN,
        read_only: false,
        has_feedback: true,
        keep_history: true,
      },
      {
        name: 'Temperature',
        external_id: ids.feature(FEATURE.TEMPERATURE),
        category: DEVICE_FEATURE_CATEGORIES.AIR_CONDITIONING,
        type: DEVICE_FEATURE_TYPES.AIR_CONDITIONING.TARGET_TEMPERATURE,
        unit: DEVICE_FEATURE_UNITS.CELSIUS,
        min,
        max,
        // Per-feature setpoint increment (Gladys reads feature.step). The AC
        // category otherwise steps by whole degrees in the UI; these units do
        // 0.5. An older Gladys that predates feature.step just ignores it.
        step,
        read_only: false,
        has_feedback: true,
        keep_history: true,
      },
      {
        name: 'Room temperature',
        external_id: ids.feature(FEATURE.ROOM_TEMPERATURE),
        category: DEVICE_FEATURE_CATEGORIES.TEMPERATURE_SENSOR,
        type: DEVICE_FEATURE_TYPES.SENSOR.DECIMAL,
        unit: DEVICE_FEATURE_UNITS.CELSIUS,
        min: -10,
        max: 50,
        read_only: true,
        has_feedback: false,
        keep_history: true,
      },
    ],
  };

  if (getSetting(unit, 'SetFanSpeed') !== undefined) {
    device.features.push({
      name: 'Fan speed',
      external_id: ids.feature(FEATURE.FAN_SPEED),
      category: DEVICE_FEATURE_CATEGORIES.AIR_CONDITIONING,
      type: FAN_SPEED_FEATURE_TYPE,
      min: AC_FAN_SPEED.AUTO,
      max: AC_FAN_SPEED.HIGH,
      read_only: false,
      has_feedback: true,
      keep_history: true,
      supported_options: buildFanSpeedOptions(unit),
    });
  }

  // Vanes are optional hardware: only the units that actually report a vane
  // setting get the feature, so a model without one shows no dead control.
  if (getSetting(unit, 'VaneVerticalDirection') !== undefined) {
    device.features.push({
      name: 'Vertical swing',
      external_id: ids.feature(FEATURE.SWING_VERTICAL),
      category: DEVICE_FEATURE_CATEGORIES.AIR_CONDITIONING,
      type: SWING_FEATURE_TYPE.VERTICAL,
      min: AC_SWING_VERTICAL.OFF,
      max: AC_SWING_VERTICAL.AUTO,
      read_only: false,
      has_feedback: true,
      keep_history: true,
      supported_options: buildSwingOptions(SWING_VERTICAL_LABELS, AC_SWING_VERTICAL.AUTO),
    });
  }

  if (getSetting(unit, 'VaneHorizontalDirection') !== undefined) {
    device.features.push({
      name: 'Horizontal swing',
      external_id: ids.feature(FEATURE.SWING_HORIZONTAL),
      category: DEVICE_FEATURE_CATEGORIES.AIR_CONDITIONING,
      type: SWING_FEATURE_TYPE.HORIZONTAL,
      min: AC_SWING_HORIZONTAL.OFF,
      max: AC_SWING_HORIZONTAL.AUTO,
      read_only: false,
      has_feedback: true,
      keep_history: true,
      supported_options: buildSwingOptions(SWING_HORIZONTAL_LABELS, AC_SWING_HORIZONTAL.AUTO),
    });
  }

  // Health of the unit's link: read on their own schedule, not from the
  // settings (see src/wifiSignal.js), and the error the unit reports.
  device.features.push(
    {
      name: 'Wi-Fi signal',
      external_id: ids.feature(FEATURE.WIFI_SIGNAL),
      category: DEVICE_FEATURE_CATEGORIES.SIGNAL,
      type: DEVICE_FEATURE_TYPES.SIGNAL.QUALITY,
      min: WIFI_SIGNAL_MIN,
      max: WIFI_SIGNAL_MAX,
      read_only: true,
      has_feedback: false,
      keep_history: true,
    },
    {
      name: 'Error code',
      external_id: ids.feature(FEATURE.ERROR),
      category: DEVICE_FEATURE_CATEGORIES.TEXT,
      type: DEVICE_FEATURE_TYPES.TEXT.TEXT,
      min: 0,
      max: 0,
      read_only: true,
      has_feedback: false,
      keep_history: false,
    },
  );

  return device;
}

/**
 * Describe the error the unit reports: its code, "Error" when it reports
 * none, or NO_ERROR_TEXT when it is not in error. `IsInError` is a "True" /
 * "False" string like the other settings.
 * @param {object} unit - Air-to-air unit.
 * @returns {string|null} The text, or null when the unit does not say.
 */
export function readErrorText(unit) {
  const inError = getSetting(unit, 'IsInError');
  if (inError === undefined || inError === null) {
    return null;
  }
  if (String(inError).toLowerCase() !== 'true') {
    return NO_ERROR_TEXT;
  }
  const code = getSetting(unit, 'ErrorCode');
  return code ? String(code).slice(0, 40) : 'Error';
}

/**
 * Build the list of feature states to publish for a unit.
 * @param {object} gladys - The SDK instance.
 * @param {object} unit - Air-to-air unit.
 * @returns {Array} States as { device_feature_external_id, state }.
 */
export function readStates(gladys, unit) {
  const ids = gladys.externalIds(DEVICE_TYPE, unit.id);
  const power = getSetting(unit, 'Power') === 'True' ? 1 : 0;
  const mode = MODE_TO_GLADYS[getSetting(unit, 'OperationMode')];
  const setTemperature = toNumber(getSetting(unit, 'SetTemperature'));
  const roomTemperature = toNumber(getSetting(unit, 'RoomTemperature'));

  const states = [{ device_feature_external_id: ids.feature(FEATURE.POWER), state: power }];
  if (mode !== undefined) {
    states.push({ device_feature_external_id: ids.feature(FEATURE.MODE), state: mode });
  }
  if (setTemperature !== null) {
    states.push({
      device_feature_external_id: ids.feature(FEATURE.TEMPERATURE),
      state: setTemperature,
    });
  }
  if (roomTemperature !== null) {
    states.push({
      device_feature_external_id: ids.feature(FEATURE.ROOM_TEMPERATURE),
      state: roomTemperature,
    });
  }

  const fanSpeed =
    FAN_SPEED_TO_GLADYS[toEnumSetting(getSetting(unit, 'SetFanSpeed'), FAN_SPEED_BY_CODE)];
  if (fanSpeed !== undefined) {
    states.push({
      device_feature_external_id: ids.feature(FEATURE.FAN_SPEED),
      state: fanSpeed,
    });
  }

  const swingVertical =
    SWING_VERTICAL_TO_GLADYS[
      toEnumSetting(getSetting(unit, 'VaneVerticalDirection'), VANE_VERTICAL_BY_CODE)
    ];
  if (swingVertical !== undefined) {
    states.push({
      device_feature_external_id: ids.feature(FEATURE.SWING_VERTICAL),
      state: swingVertical,
    });
  }

  const swingHorizontal =
    SWING_HORIZONTAL_TO_GLADYS[
      toEnumSetting(getSetting(unit, 'VaneHorizontalDirection'), VANE_HORIZONTAL_BY_CODE)
    ];
  if (swingHorizontal !== undefined) {
    states.push({
      device_feature_external_id: ids.feature(FEATURE.SWING_HORIZONTAL),
      state: swingHorizontal,
    });
  }

  const errorText = readErrorText(unit);
  if (errorText !== null) {
    states.push({ device_feature_external_id: ids.feature(FEATURE.ERROR), text: errorText });
  }

  return states;
}

// The fields of the control body. A null field is left as it is: the BFF
// applies only the fields that are set, like the air-to-water body.
const CONTROL_FIELDS = [
  'power',
  'operationMode',
  'setFanSpeed',
  'vaneHorizontalDirection',
  'vaneVerticalDirection',
  'setTemperature',
  'temperatureIncrementOverride',
  'inStandbyMode',
];

/**
 * Build a control body that changes nothing: every field null.
 * @returns {object} The payload.
 */
export function buildNullPayload() {
  return Object.fromEntries(CONTROL_FIELDS.map((field) => [field, null]));
}

/**
 * Build the command payload for a single feature change: only the changed
 * field is set, the rest is null. Echoing the unit's current state instead
 * would send back what `/context` reports, which lags the unit by seconds
 * (tens of seconds on a unit that is off): a command sent right after another
 * would undo it, and could switch a unit back on that was just turned off.
 * @param {object} gladys - The SDK instance.
 * @param {object} unit - Air-to-air unit.
 * @param {string} featureExternalId - The changed feature external id.
 * @param {number} value - The Gladys value.
 * @returns {object|null} The payload, or null if the feature is not writable.
 */
export function buildSetPayload(gladys, unit, featureExternalId, value) {
  const payloads = buildChangesPayloads(gladys, unit, [{ featureExternalId, value }]);
  return payloads ? payloads[0] : null;
}

/**
 * Build the command payloads for several feature changes: one payload with
 * every change, except that the two vane axes never share a payload. A unit
 * without horizontal vanes applies neither axis when both are set in one
 * request (documented by the MELCloud Home Home Assistant integration), so
 * the horizontal one goes in a second payload.
 * @param {object} gladys - The SDK instance.
 * @param {object} unit - Air-to-air unit.
 * @param {Array<{featureExternalId: string, value: number}>} changes - The changes.
 * @returns {Array<object>|null} The payloads, in sending order, or null if a
 *   change is not writable.
 */
export function buildChangesPayloads(gladys, unit, changes) {
  const overlays = changes.map(({ featureExternalId, value }) =>
    buildOverlay(gladys, unit, featureExternalId, value),
  );
  if (overlays.length === 0 || overlays.includes(null)) {
    return null;
  }
  const isHorizontal = (overlay) => 'vaneHorizontalDirection' in overlay;
  const hasVertical = overlays.some((overlay) => 'vaneVerticalDirection' in overlay);
  const groups =
    hasVertical && overlays.some(isHorizontal)
      ? [overlays.filter((overlay) => !isHorizontal(overlay)), overlays.filter(isHorizontal)]
      : [overlays];
  return groups.map((group) => Object.assign(buildNullPayload(), ...group));
}

/**
 * The part of the command payload one feature change sets.
 * @param {object} gladys - The SDK instance.
 * @param {object} unit - Air-to-air unit.
 * @param {string} featureExternalId - The changed feature external id.
 * @param {number} value - The Gladys value.
 * @returns {object|null} The payload fields, or null if the feature is not writable.
 */
function buildOverlay(gladys, unit, featureExternalId, value) {
  const ids = gladys.externalIds(DEVICE_TYPE, unit.id);
  let overlay = null;
  if (featureExternalId === ids.feature(FEATURE.POWER)) {
    overlay = { power: value === 1 };
  } else if (featureExternalId === ids.feature(FEATURE.MODE)) {
    overlay = { operationMode: MODE_TO_MELCLOUD[value] };
  } else if (featureExternalId === ids.feature(FEATURE.TEMPERATURE)) {
    overlay = { setTemperature: value };
  } else if (featureExternalId === ids.feature(FEATURE.FAN_SPEED)) {
    const speed = FAN_SPEED_TO_MELCLOUD[value];
    overlay = speed ? { setFanSpeed: speed } : null;
  } else if (featureExternalId === ids.feature(FEATURE.SWING_VERTICAL)) {
    const direction = SWING_VERTICAL_TO_MELCLOUD[value];
    overlay = direction ? { vaneVerticalDirection: direction } : null;
  } else if (featureExternalId === ids.feature(FEATURE.SWING_HORIZONTAL)) {
    const direction = SWING_HORIZONTAL_TO_MELCLOUD[value];
    overlay = direction ? { vaneHorizontalDirection: direction } : null;
  }
  return overlay;
}

/**
 * Find the unit whose device external id matches, from a list of units.
 * @param {object} gladys - The SDK instance.
 * @param {Array} units - Air-to-air units.
 * @param {string} deviceExternalId - The device external id to match.
 * @returns {object|undefined} The matching unit.
 */
export function findUnitByExternalId(gladys, units, deviceExternalId) {
  return units.find((unit) => gladys.externalIds(DEVICE_TYPE, unit.id).device === deviceExternalId);
}
