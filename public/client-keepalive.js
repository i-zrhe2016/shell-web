(function attachKeepalive(globalObject) {
  const DEFAULT_INTERVAL_MS = 10000;

  function createClientKeepalive(options = {}) {
    const {
      intervalMs = DEFAULT_INTERVAL_MS,
      send,
      setIntervalFn = globalObject.setInterval.bind(globalObject),
      clearIntervalFn = globalObject.clearInterval.bind(globalObject),
    } = options;

    if (typeof send !== 'function') {
      throw new TypeError('createClientKeepalive requires a send function');
    }

    let timerId = null;

    function pingNow() {
      send({ type: 'ping' });
    }

    return {
      start() {
        if (timerId !== null) {
          return;
        }
        timerId = setIntervalFn(pingNow, intervalMs);
      },
      stop() {
        if (timerId === null) {
          return;
        }
        clearIntervalFn(timerId);
        timerId = null;
      },
      pingNow,
    };
  }

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = { createClientKeepalive, DEFAULT_INTERVAL_MS };
  }

  globalObject.createClientKeepalive = createClientKeepalive;
})(typeof globalThis === 'object' ? globalThis : window);
