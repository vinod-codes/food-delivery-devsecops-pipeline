// FoodFleet server entry point.
const { createApp } = require('./app');

const DEFAULT_PORT = 3000;

// A missing, blank, non-numeric or out-of-range PORT falls back to the
// default with a warning, instead of crashing startup — the deploy
// stage sets PORT, so a typo there must not kill the container.
function parsePort(portEnv) {
  if (portEnv === undefined || String(portEnv).trim() === '') {
    return DEFAULT_PORT;
  }
  const port = Number(portEnv);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    console.error(`Warning: invalid PORT '${portEnv}', using default port ${DEFAULT_PORT}`);
    return DEFAULT_PORT;
  }
  return port;
}

const PORT = parsePort(process.env.PORT);
const app = createApp();

const server = app.listen(PORT, () => {
  console.log(`FoodFleet listening on port ${PORT}`);
});

// Bound how long a connection may take to send headers and a full
// request. Node's defaults (60s headers, 300s request) let a slow
// caller hold sockets open far longer than any real API call needs;
// these values keep slow-loris style abuse from tying up the server
// while staying generous for slow networks.
server.headersTimeout = 10_000;
server.requestTimeout = 30_000;
server.keepAliveTimeout = 5_000;

// Graceful shutdown: stop accepting connections, let in-flight requests
// finish, and force-exit after 10s so a stuck connection cannot hang
// the container stop forever. Docker sends SIGTERM; Ctrl+C sends SIGINT.
let shuttingDown = false;
function shutdown(signal) {
  if (shuttingDown) {
    return;
  }
  shuttingDown = true;
  console.log(`Received ${signal}, shutting down...`);
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(1), 10000).unref();
}

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
