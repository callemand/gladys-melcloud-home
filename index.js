// -----------------------------------------------------------------------------
// Entry point of the MELCloud Home external integration.
//
// Role of this file: wire the SDK to the device registry (src/devices/). It
// holds NO device logic — the mapping between a MELCloud Home unit and a Gladys
// device lives in the device modules, the routing in the registry. This file
// only:
//   1. instantiates the SDK (connection, auth, reconnection: handled for you);
//   2. owns the MELCloud Home client and its (re)authentication;
//   3. registers the event handlers BEFORE connect();
//   4. connects and publishes the discovered devices.
//
// Env vars provided by the Gladys supervisor (read automatically by the SDK):
//   GLADYS_HOST_API_URL, GLADYS_INTEGRATION_TOKEN, GLADYS_INTEGRATION_SELECTOR
// -----------------------------------------------------------------------------

import { readFileSync } from 'node:fs';

import { GladysIntegration, logger } from '@gladysassistant/integration-sdk';
import { normalizeConfig } from './src/config.js';
import { MELCloudHomeApi } from './src/melcloud-home-api.js';
import { createDeviceRegistry } from './src/devices/index.js';
import { createRealtimeClient } from './src/realtime.js';
import { COMMAND_INIT_WAIT, createInitGate } from './src/initGate.js';
import { createPendingStates } from './src/pendingStates.js';
import { createWidgetRefresher } from './src/widgetRefresh.js';
import {
  WIFI_SIGNAL_INTERVAL,
  WIFI_SIGNAL_RETRY_DELAY,
  createWifiSignalReader,
} from './src/wifiSignal.js';
import {
  REMOTE_WIDGET_KEY,
  buildRemoteContent,
  buildRemoteMessageContent,
  planRemoteAction,
} from './src/widgets/remote.js';

const gladys = new GladysIntegration();
const registry = createDeviceRegistry({ gladys });

// Stamped in the connection log so a bug report tells us which build is running
// (package.json is copied into the image, see the Dockerfile).
const { version: VERSION } = JSON.parse(
  readFileSync(new URL('./package.json', import.meta.url), 'utf8'),
);

// Current configuration (hot-reloaded via onConfigUpdated).
let config = normalizeConfig();
// The MELCloud Home client, null until the credentials are known and valid.
let api = null;
// Why `api` is null, for the widget: 'starting', 'notConfigured' or
// 'connectionFailed'.
let apiProblem = 'starting';
// Requests landing while the client is (re)built wait for it (see src/initGate.js).
const initGate = createInitGate();
// Values commanded to the units, until MELCloud reports them: every state
// published from a MELCloud read goes through it (see src/pendingStates.js).
const pendingStates = createPendingStates();

/**
 * Remember commanded values, with the value MELCloud reported before each.
 * @param {Array} reportedStates - The unit states read before the command.
 * @param {Array<{featureExternalId: string, value: number}>} changes - The commanded values.
 * @returns {void} Nothing.
 */
function rememberCommands(reportedStates, changes) {
  const reported = new Map(
    reportedStates.map((state) => [state.device_feature_external_id, state.state]),
  );
  changes.forEach(({ featureExternalId, value }) => {
    pendingStates.set(featureExternalId, value, reported.get(featureExternalId));
  });
}

/**
 * Publish the states read from a unit. The numeric ones go out on every read,
 * with the commanded values on top; a text state (the unit's error) only when
 * it changed, as the core asks: it is the same "OK" read after read.
 * @param {Array} states - The states of one unit.
 * @returns {Promise<void>} Nothing.
 */
async function publishUnitStates(states) {
  const applied = pendingStates.apply(states);
  await gladys.publishStates(applied.filter((state) => 'state' in state));
  const texts = applied.filter((state) => !('state' in state));
  if (texts.length > 0) {
    await gladys.publishChangedStates(texts);
  }
}

/**
 * (Re)build the API client from the current config and check the connection.
 * @returns {Promise<void>} Nothing.
 */
function initApi() {
  return initGate.run(buildApi);
}

/**
 * Build the API client from the current config and check the connection.
 * @returns {Promise<void>} Nothing.
 */
async function buildApi() {
  // No request sees a client before its login succeeded, nor the previous
  // account's client: they wait for the gate meanwhile.
  api = null;
  apiProblem = 'starting';
  config = normalizeConfig(await gladys.getConfig());
  // The previous account's units must not survive a credentials change.
  registry.invalidate();

  if (!config.email || !config.password) {
    api = null;
    apiProblem = 'notConfigured';
    await gladys.setConnectionStatus(false, {
      en: 'Enter your MELCloud Home email and password.',
      fr: 'Renseignez votre email et mot de passe MELCloud Home.',
    });
    return;
  }

  const client = new MELCloudHomeApi({
    email: config.email,
    password: config.password,
    refreshToken: config.melcloud_refresh_token,
    persistRefreshToken: (token) => gladys.setConfig({ melcloud_refresh_token: token }),
  });

  try {
    await client.getAccessToken();
    api = client;
    apiProblem = null;
    await gladys.setConnectionStatus(true);
    logger.info(`Connected to MELCloud Home (integration v${VERSION})`);
  } catch (e) {
    apiProblem = 'connectionFailed';
    logger.error('MELCloud Home connection failed:', e.message);
    await gladys.setConnectionStatus(false, {
      en: 'Login failed, please check your credentials.',
      fr: 'Échec de connexion, vérifiez vos identifiants.',
    });
  }
}

// --- Discovery ---------------------------------------------------------------
/**
 * Publish every unit of the account as a discovered device.
 *
 * The SDK swallows the errors thrown by its event handlers (they carry no ack),
 * so a rejected publish would leave the Discovery screen empty with nothing in
 * the logs: the failure is logged explicitly here.
 * @returns {Promise<void>} Nothing.
 */
async function doPublishDevices() {
  if (!api) {
    logger.warn('Skipping discovery: MELCloud Home is not configured');
    return;
  }
  const devices = await registry.buildDiscoveredDevices(api);
  try {
    await gladys.publishDiscoveredDevices(devices);
    logger.info(`Published ${devices.length} discovered device(s) to Gladys`);
  } catch (e) {
    logger.error('Failed to publish the discovered devices to Gladys:', e.message);
    throw e;
  }
}

// Connecting, a config change and a Scan can each ask for a publish at once,
// duplicating the log line and the POST.
let publishInFlight = null;

/**
 * Publish the discovered devices, joining a publish already in flight.
 * @returns {Promise<void>} Nothing.
 */
function publishDevices() {
  if (!publishInFlight) {
    publishInFlight = doPublishDevices().finally(() => {
      publishInFlight = null;
    });
  }
  return publishInFlight;
}

// --- Real time ---------------------------------------------------------------
/**
 * Refresh and publish the state of every created device. Costs one `/context`
 * request in total: the unit cache shares it across the devices.
 * @returns {Promise<void>} Nothing.
 */
async function refreshAllStates() {
  if (!api) {
    return;
  }
  registry.invalidate();
  const devices =
    gladys.devices && gladys.devices.length ? gladys.devices : await gladys.getDevices();
  for (const device of devices) {
    const states = await registry.readStates(api, device);
    if (states) {
      await publishUnitStates(states);
    }
  }
  refreshWidgets();
}

// The core drops a widget refresh sent less than 10 s after the previous one:
// the refresher postpones it instead (see src/widgetRefresh.js).
const widgetRefresher = createWidgetRefresher({
  request: () => gladys.requestWidgetRefresh(REMOTE_WIDGET_KEY),
});

/**
 * Ask Gladys to re-pull the widgets: their status list is computed here,
 * unlike the temperature tiles that follow the device states. A no-op when no
 * widget is open.
 * @returns {void} Nothing.
 */
function refreshWidgets() {
  widgetRefresher.refresh();
}

const realtime = createRealtimeClient({
  getApi: () => api,
  onUnitsChanged: refreshAllStates,
  logger,
});

// A scan is an explicit user gesture: never answer it from the cache.
gladys.onScanRequest(async () => {
  registry.invalidate();
  await publishDevices();
});

// --- Command -----------------------------------------------------------------
gladys.onSetValue(async (device, feature, value) => {
  // Only while the client is being built, and briefly: see COMMAND_INIT_WAIT.
  if (!api) {
    await initGate.wait({ timeout: COMMAND_INIT_WAIT });
  }
  if (!api) {
    // Throw: the SDK sends a success:false acknowledgement to Gladys.
    throw new Error(`MELCloud Home is not available (${apiProblem || 'notConfigured'})`);
  }
  const reported = await registry.setValue(api, device, feature, value);
  rememberCommands(reported, [{ featureExternalId: feature.external_id, value }]);
  await gladys.publishState(feature.external_id, value);
  refreshWidgets();
});

// --- "PAC MELCloud" widget ---------------------------------------------------
/**
 * Find the air-to-air unit a widget instance is set to.
 * @param {object} settings - The widget instance settings.
 * @returns {Promise<{unit: object}|{reason: string}>} The unit, or why there is none.
 */
async function findWidgetUnit(settings) {
  await initGate.wait();
  if (!api) {
    return { reason: apiProblem || 'notConfigured' };
  }
  const match = await registry.findUnit(api, settings.unit);
  if (!match) {
    return { reason: 'notFound' };
  }
  if (match.blueprint.key !== 'ata') {
    return { reason: 'notAnAirConditioner' };
  }
  return { unit: match.unit };
}

/**
 * Name of the Gladys room of a device, from the devices the SDK keeps (read at
 * connection, updated when the user edits a device).
 * @param {string} deviceExternalId - The device external_id.
 * @returns {string|undefined} The room name, if the device is in a room.
 */
function roomNameOf(deviceExternalId) {
  const device = (gladys.devices || []).find((one) => one.external_id === deviceExternalId);
  return device && device.room ? device.room.name : undefined;
}

gladys.onWidgetGet(REMOTE_WIDGET_KEY, async ({ settings }) => {
  const { unit, reason } = await findWidgetUnit(settings);
  if (!unit) {
    return buildRemoteMessageContent(reason);
  }
  return buildRemoteContent(gladys, unit, {
    settings,
    pending: pendingStates,
    roomName: roomNameOf(settings.unit),
    wifiSignal: wifiSignal.latest(unit.id),
  });
});

gladys.onWidgetAction(REMOTE_WIDGET_KEY, async (actionKey, params, { settings, values }) => {
  const { unit, reason } = await findWidgetUnit(settings);
  if (!unit) {
    // Throw: the SDK sends a success:false acknowledgement to Gladys.
    throw new Error(`Heat pump widget unavailable: ${reason}`);
  }
  const { changes, message } = planRemoteAction(gladys, unit, actionKey, params, {
    values,
    pending: pendingStates,
  });
  if (changes.length === 0) {
    return message;
  }
  const reported = await registry.setValues(api, { external_id: settings.unit }, changes);
  rememberCommands(reported, changes);
  for (const { featureExternalId, value } of changes) {
    await gladys.publishState(featureExternalId, value);
  }
  // No refresh nudge: after a successful action the core re-pulls the content.
  return message;
});

// --- Wi-Fi signal ------------------------------------------------------------
const wifiSignal = createWifiSignalReader({
  getWifiSignal: (unitId) => api.getWifiSignal(unitId),
});
let wifiSignalTimer = null;
let wifiSignalRetryTimer = null;
let wifiSignalInFlight = null;

/**
 * Read and publish the Wi-Fi signal of every created device that has the
 * feature (devices created before 1.7.0 get it from Discovery, "Update").
 * One telemetry request per unit, one unit after the other. The units whose
 * request failed are read once more WIFI_SIGNAL_RETRY_DELAY later.
 * @param {Set<string>} [onlyUnitIds] - Read only these units (a retry, which
 *   is not retried itself).
 * @returns {Promise<void>} Nothing.
 */
async function doRefreshWifiSignals(onlyUnitIds) {
  if (!api) {
    return;
  }
  const devices =
    gladys.devices && gladys.devices.length ? gladys.devices : await gladys.getDevices();
  const failedUnitIds = new Set();
  for (const device of devices) {
    const feature = (device.features || []).find((f) =>
      String(f.external_id).endsWith(':wifi-signal'),
    );
    const match = feature ? await registry.findUnit(api, device.external_id) : null;
    if (!match || !api || (onlyUnitIds && !onlyUnitIds.has(match.unit.id))) {
      continue;
    }
    const state = await wifiSignal.read(match.unit.id, feature.external_id);
    if (wifiSignal.failed(match.unit.id)) {
      failedUnitIds.add(match.unit.id);
    }
    if (state) {
      // The widget shows the signal in its status list.
      refreshWidgets();
      try {
        await gladys.publishStates([state]);
      } catch (e) {
        // Published again on the next round.
        wifiSignal.forget();
        logger.warn('Failed to publish a Wi-Fi signal to Gladys:', e.message);
      }
    }
  }
  if (!onlyUnitIds && failedUnitIds.size > 0) {
    clearTimeout(wifiSignalRetryTimer);
    wifiSignalRetryTimer = setTimeout(() => {
      wifiSignalRetryTimer = null;
      refreshWifiSignals(failedUnitIds);
    }, WIFI_SIGNAL_RETRY_DELAY);
    wifiSignalRetryTimer.unref();
  }
}

/**
 * Refresh the Wi-Fi signals, joining a refresh already in flight.
 * @param {Set<string>} [onlyUnitIds] - Read only these units.
 * @returns {Promise<void>} Nothing.
 */
function refreshWifiSignals(onlyUnitIds) {
  if (!wifiSignalInFlight) {
    wifiSignalInFlight = doRefreshWifiSignals(onlyUnitIds)
      .catch((e) => logger.warn('MELCloud Home Wi-Fi signal refresh failed:', e.message))
      .finally(() => {
        wifiSignalInFlight = null;
      });
  }
  return wifiSignalInFlight;
}

/**
 * Read the signals now, then every WIFI_SIGNAL_INTERVAL.
 * @returns {void} Nothing.
 */
function startWifiSignals() {
  refreshWifiSignals();
  if (!wifiSignalTimer) {
    wifiSignalTimer = setInterval(() => refreshWifiSignals(), WIFI_SIGNAL_INTERVAL);
    wifiSignalTimer.unref();
  }
}

// A device created or updated from Discovery may have just gained the feature:
// read its signal at once rather than at the next round.
const onDeviceSaved = () => {
  wifiSignal.forget();
  refreshWifiSignals();
};
gladys.onDeviceCreated(onDeviceSaved);
gladys.onDeviceUpdated(onDeviceSaved);

// --- Polling -----------------------------------------------------------------
gladys.onPoll(async (device) => {
  if (!api) {
    return;
  }
  const states = await registry.readStates(api, device);
  if (states) {
    await publishUnitStates(states);
  }
});

// --- Config change -----------------------------------------------------------
gladys.onConfigUpdated(async (newConfig) => {
  // Persisting the refresh token is itself a config write and comes back here:
  // re-initializing on it would rebuild the client, refresh, persist again.
  const next = normalizeConfig(newConfig);
  if (next.email === config.email && next.password === config.password) {
    config = next;
    return;
  }
  await initApi();
  // New credentials can expose a different set of units: re-publish so the
  // Discovery screen reflects the account actually connected
  // (publishDiscoveredDevices upserts by external_id).
  await publishDevices();
  // The hash is tied to the account.
  realtime.restart();
  wifiSignal.forget();
  refreshWifiSignals();
});

// --- Connection lifecycle ----------------------------------------------------
// The SDK itself logs the WebSocket lifecycle (connections, disconnections,
// reconnection attempts); this handler only runs the integration's own
// (re)initialization. Authenticating and publishing here instead of only on
// `onScanRequest` means the devices show up in the Discovery screen without the
// user having to hit "Scan" first.
gladys.on('connected', async () => {
  try {
    await initApi();
    await publishDevices();
    realtime.start();
    startWifiSignals();
  } catch (e) {
    logger.error('MELCloud Home initialization failed:', e.message);
  }
});

// --- Graceful shutdown -------------------------------------------------------
// The SDK disconnects cleanly and exits with code 0 when the supervisor stops
// the container (SIGTERM/SIGINT).
gladys.handleShutdown((signal) => {
  logger.info(`Received ${signal} -> graceful shutdown`);
  realtime.stop();
  clearInterval(wifiSignalTimer);
  clearTimeout(wifiSignalRetryTimer);
});

// --- Startup -----------------------------------------------------------------
logger.info(`Starting the MELCloud Home integration (v${VERSION})...`);
gladys.connect().catch((err) => {
  logger.error('Initial connection failed', err);
  process.exit(1);
});
