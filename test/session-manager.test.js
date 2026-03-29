const test = require('node:test');
const assert = require('node:assert/strict');

const { SessionManager } = require('../src/session-manager');

function createFakePty() {
  let onDataHandler = null;
  let onExitHandler = null;

  return {
    instance: {
      writes: [],
      resized: [],
      write(data) {
        this.writes.push(data);
      },
      resize(cols, rows) {
        this.resized.push({ cols, rows });
      },
      onData(handler) {
        onDataHandler = handler;
      },
      onExit(handler) {
        onExitHandler = handler;
      },
      emitData(data) {
        if (onDataHandler) {
          onDataHandler(data);
        }
      },
      emitExit(payload) {
        if (onExitHandler) {
          onExitHandler(payload);
        }
      },
    },
  };
}

test('restoreOrCreate creates new session and restores by sessionId', () => {
  const fakePty = createFakePty();
  const manager = new SessionManager({
    createPty: () => fakePty.instance,
    idFactory: () => 'session-new',
    restartDelayMs: 0,
    maxBufferBytes: 100,
  });

  const first = manager.restoreOrCreate(undefined, { cols: 100, rows: 40 });
  assert.equal(first.restored, false);
  assert.equal(first.session.id, 'session-new');

  const second = manager.restoreOrCreate('session-new', { cols: 120, rows: 50 });
  assert.equal(second.restored, true);
  assert.equal(second.session.id, 'session-new');
  assert.equal(second.session, first.session);
});

test('session output buffer keeps only newest bytes', () => {
  const fakePty = createFakePty();
  const manager = new SessionManager({
    createPty: () => fakePty.instance,
    idFactory: () => 'buffer-case',
    restartDelayMs: 0,
    maxBufferBytes: 10,
  });

  const { session } = manager.restoreOrCreate();
  fakePty.instance.emitData('12345');
  fakePty.instance.emitData('67890');
  fakePty.instance.emitData('abc');

  assert.equal(session.getBufferedOutput(), '4567890abc');
});

test('unknown sessionId returns a fresh session id', () => {
  let count = 0;
  const manager = new SessionManager({
    createPty: () => createFakePty().instance,
    idFactory: () => {
      count += 1;
      return `fresh-${count}`;
    },
    restartDelayMs: 0,
    maxBufferBytes: 100,
  });

  const first = manager.restoreOrCreate('missing-id');
  assert.equal(first.restored, false);
  assert.equal(first.session.id, 'fresh-1');

  const second = manager.restoreOrCreate('still-missing');
  assert.equal(second.restored, false);
  assert.equal(second.session.id, 'fresh-2');
});
