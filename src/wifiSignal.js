// Wi-Fi signal of the units' adapters.
//
// It does not come with the unit settings of `/context` (its top-level `rssi`
// stopped updating in September 2026) but from a telemetry series, one request
// per unit: it is read every WIFI_SIGNAL_INTERVAL, not on every poll. A reading
// is published once, with the time the adapter took it, so the history shows
// when the signal moved rather than when it was fetched.

import { logger } from '@gladysassistant/integration-sdk';

export const WIFI_SIGNAL_INTERVAL = 30 * 60 * 1000;
// A failed request is tried once more after this delay, then waits for the
// next round: MELCloud answers some of them with an HTTP 500.
export const WIFI_SIGNAL_RETRY_DELAY = 2 * 60 * 1000;

/**
 * The start of the body of a failed request, for the log: what MELCloud says
 * about an error tells more than its status code.
 * @param {Error} error - The error of the request.
 * @returns {string} " (body: ...)", or "" when there is none.
 */
function describeBody(error) {
  const data = error && error.response && error.response.data;
  if (data === undefined || data === null || data === '') {
    return '';
  }
  const text = typeof data === 'string' ? data : JSON.stringify(data);
  return ` (body: ${text.replace(/\s+/g, ' ').slice(0, 200)})`;
}

/**
 * Run the signal reads one at a time. A read asked while another one runs
 * joins it, except a full read (no unit list), which runs again once that one
 * ends: the running read listed the devices earlier, so it misses a feature a
 * device saved meanwhile has just gained. A retry asked during a full read
 * joins it, as the full read covers its units.
 * @param {Function} run - (onlyUnitIds) => Promise, the read itself.
 * @returns {Function} (onlyUnitIds) => Promise of the read in flight.
 */
export function createSerialRefresh(run) {
  let inFlight = null;
  let fullReadAsked = false;

  const refresh = (onlyUnitIds) => {
    if (inFlight) {
      if (!onlyUnitIds) {
        fullReadAsked = true;
      }
      return inFlight;
    }
    inFlight = Promise.resolve()
      .then(() => run(onlyUnitIds))
      .catch((e) => logger.warn('MELCloud Home Wi-Fi signal refresh failed:', e.message))
      .finally(() => {
        inFlight = null;
        if (fullReadAsked) {
          fullReadAsked = false;
          refresh();
        }
      });
    return inFlight;
  };
  return refresh;
}

/**
 * Build the reader that turns the newest reading of each unit into a state to
 * publish, once per reading.
 * @param {object} options - Options.
 * @param {Function} options.getWifiSignal - (unitId) => Promise<{value, time}|null>.
 * @returns {{read: Function, failed: Function, latest: Function, forget: Function}} The reader.
 */
export function createWifiSignalReader({ getWifiSignal }) {
  // Time of the last reading published, by feature external id.
  const published = new Map();
  // The newest reading ({value, time}), by unit id, for the widget. An adapter only
  // uploads when its signal moves, so an old reading is still the current one.
  const latestValues = new Map();
  // Units whose last request failed.
  const failedUnits = new Set();

  return {
    /**
     * Read a unit's signal.
     * @param {string} unitId - The MELCloud unit id.
     * @param {string} featureExternalId - The Gladys feature to publish it to.
     * @returns {Promise<object|null>} The state to publish, or null when there
     *   is no reading newer than the last one published, or the request failed.
     */
    async read(unitId, featureExternalId) {
      let reading;
      try {
        reading = await getWifiSignal(unitId);
      } catch (e) {
        failedUnits.add(unitId);
        logger.warn(
          `MELCloud Home: no Wi-Fi signal for unit ${unitId}: ${e.message}${describeBody(e)}`,
        );
        return null;
      }
      failedUnits.delete(unitId);
      if (!reading) {
        logger.debug(`MELCloud Home: no Wi-Fi signal reading for unit ${unitId} this time`);
        return null;
      }
      const time = reading.time.getTime();
      const latest = latestValues.get(unitId);
      if (!latest || latest.time <= time) {
        latestValues.set(unitId, { value: reading.value, time });
      }
      if (published.has(featureExternalId) && published.get(featureExternalId) >= time) {
        return null;
      }
      published.set(featureExternalId, time);
      return {
        device_feature_external_id: featureExternalId,
        state: reading.value,
        created_at: reading.time.toISOString(),
      };
    },

    /**
     * Whether the last request for a unit failed (an empty answer is not a
     * failure).
     * @param {string} unitId - The MELCloud unit id.
     * @returns {boolean} True when it failed.
     */
    failed(unitId) {
      return failedUnits.has(unitId);
    },

    /**
     * The newest signal read for a unit.
     * @param {string} unitId - The MELCloud unit id.
     * @returns {number|undefined} The signal in dBm, or undefined before the
     *   first reading.
     */
    latest(unitId) {
      const latest = latestValues.get(unitId);
      return latest ? latest.value : undefined;
    },

    /**
     * Forget what was published, so the next read publishes again (another
     * account, or devices created again).
     * @returns {void} Nothing.
     */
    forget() {
      published.clear();
    },
  };
}
