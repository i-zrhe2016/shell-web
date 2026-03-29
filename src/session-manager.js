const crypto = require('node:crypto');

const DEFAULT_BUFFER_BYTES = 200 * 1024;
const DEFAULT_COLS = 80;
const DEFAULT_ROWS = 24;
const DEFAULT_RESTART_DELAY_MS = 500;

function tailByBytes(input, maxBytes) {
  const bytes = Buffer.from(input, 'utf8');
  if (bytes.length <= maxBytes) {
    return input;
  }
  return bytes.subarray(bytes.length - maxBytes).toString('utf8');
}

function safeSend(client, payload) {
  if (!client || client.readyState !== 1) {
    return;
  }

  try {
    client.send(JSON.stringify(payload));
  } catch {
    // Ignore client send failures; heartbeat/close handling cleans up stale sockets.
  }
}

class ShellSession {
  constructor({
    id,
    createPty,
    maxBufferBytes = DEFAULT_BUFFER_BYTES,
    defaultCols = DEFAULT_COLS,
    defaultRows = DEFAULT_ROWS,
    restartDelayMs = DEFAULT_RESTART_DELAY_MS,
  }) {
    this.id = id;
    this.createPty = createPty;
    this.maxBufferBytes = maxBufferBytes;
    this.cols = defaultCols;
    this.rows = defaultRows;
    this.restartDelayMs = restartDelayMs;

    this.clients = new Set();
    this.outputBuffer = '';
    this.pty = null;
    this.isRestarting = false;

    this.spawn();
  }

  spawn() {
    this.pty = this.createPty({ cols: this.cols, rows: this.rows, sessionId: this.id });

    if (!this.pty || typeof this.pty.onData !== 'function' || typeof this.pty.onExit !== 'function') {
      throw new Error('createPty must return a node-pty compatible object');
    }

    this.isRestarting = false;

    this.pty.onData((data) => {
      this.emitOutput(data);
    });

    this.pty.onExit((event) => {
      this.handleExit(event);
    });
  }

  handleExit(event) {
    if (this.isRestarting) {
      return;
    }

    this.isRestarting = true;
    const code = Number.isInteger(event && event.exitCode) ? event.exitCode : 'unknown';
    this.emitOutput(`\r\n[shell exited (${code}), restarting...]\r\n`);

    setTimeout(() => {
      try {
        this.spawn();
        this.emitOutput('[shell restarted]\r\n');
      } catch {
        this.isRestarting = false;
        this.emitOutput('[shell restart failed, retrying...]\r\n');
        this.handleExit({ exitCode: code });
      }
    }, this.restartDelayMs);
  }

  emitOutput(data) {
    if (typeof data !== 'string' || data.length === 0) {
      return;
    }

    this.outputBuffer = tailByBytes(this.outputBuffer + data, this.maxBufferBytes);

    const payload = { type: 'output', data };
    for (const client of this.clients) {
      safeSend(client, payload);
    }
  }

  attachClient(client) {
    this.clients.add(client);
  }

  detachClient(client) {
    this.clients.delete(client);
  }

  writeInput(data) {
    if (!this.pty || typeof data !== 'string') {
      return;
    }
    this.pty.write(data);
  }

  resize(cols, rows) {
    if (!Number.isInteger(cols) || !Number.isInteger(rows)) {
      return;
    }
    if (cols < 2 || rows < 2) {
      return;
    }

    this.cols = cols;
    this.rows = rows;

    if (this.pty && typeof this.pty.resize === 'function') {
      this.pty.resize(cols, rows);
    }
  }

  getBufferedOutput() {
    return this.outputBuffer;
  }
}

class SessionManager {
  constructor({
    createPty,
    idFactory = () => crypto.randomUUID(),
    maxBufferBytes = DEFAULT_BUFFER_BYTES,
    restartDelayMs = DEFAULT_RESTART_DELAY_MS,
  }) {
    if (typeof createPty !== 'function') {
      throw new Error('SessionManager requires a createPty function');
    }

    this.createPty = createPty;
    this.idFactory = idFactory;
    this.maxBufferBytes = maxBufferBytes;
    this.restartDelayMs = restartDelayMs;
    this.sessions = new Map();
  }

  getSession(sessionId) {
    if (typeof sessionId !== 'string') {
      return null;
    }
    return this.sessions.get(sessionId) || null;
  }

  createSession({ cols = DEFAULT_COLS, rows = DEFAULT_ROWS } = {}) {
    let sessionId = this.idFactory();

    while (this.sessions.has(sessionId)) {
      sessionId = this.idFactory();
    }

    const session = new ShellSession({
      id: sessionId,
      createPty: this.createPty,
      maxBufferBytes: this.maxBufferBytes,
      defaultCols: cols,
      defaultRows: rows,
      restartDelayMs: this.restartDelayMs,
    });

    this.sessions.set(session.id, session);
    return session;
  }

  restoreOrCreate(requestedSessionId, { cols = DEFAULT_COLS, rows = DEFAULT_ROWS } = {}) {
    if (typeof requestedSessionId === 'string' && requestedSessionId.length > 0) {
      const existing = this.getSession(requestedSessionId);
      if (existing) {
        existing.resize(cols, rows);
        return { session: existing, restored: true };
      }
    }

    return { session: this.createSession({ cols, rows }), restored: false };
  }
}

module.exports = {
  SessionManager,
  ShellSession,
  tailByBytes,
};
