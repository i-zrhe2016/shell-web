const test = require('node:test');
const assert = require('node:assert/strict');

const { createClientKeepalive } = require('../public/client-keepalive');

test('createClientKeepalive schedules periodic ping packets and can stop', () => {
  const sent = [];
  const timers = new Map();
  let nextId = 1;

  const keepalive = createClientKeepalive({
    intervalMs: 5000,
    send(packet) {
      sent.push(packet);
    },
    setIntervalFn(callback, intervalMs) {
      const id = nextId;
      nextId += 1;
      timers.set(id, { callback, intervalMs });
      return id;
    },
    clearIntervalFn(id) {
      timers.delete(id);
    },
  });

  keepalive.start();
  assert.equal(timers.size, 1);

  const [[timerId, timer]] = [...timers.entries()];
  assert.equal(timer.intervalMs, 5000);

  timer.callback();
  assert.deepEqual(sent, [{ type: 'ping' }]);

  keepalive.stop();
  assert.equal(timers.has(timerId), false);
});

test('createClientKeepalive does not create duplicate timers on repeated start', () => {
  const sent = [];
  const timers = new Map();
  let nextId = 1;

  const keepalive = createClientKeepalive({
    intervalMs: 3000,
    send(packet) {
      sent.push(packet);
    },
    setIntervalFn(callback) {
      const id = nextId;
      nextId += 1;
      timers.set(id, callback);
      return id;
    },
    clearIntervalFn(id) {
      timers.delete(id);
    },
  });

  keepalive.start();
  keepalive.start();
  assert.equal(timers.size, 1);

  keepalive.pingNow();
  assert.deepEqual(sent, [{ type: 'ping' }]);
});
