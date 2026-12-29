// Preload only in the installed agent process. Restrict Node TCP connections
// to the synthetic provider and fail even if the caller catches the error.
const { Socket } = require('node:net');
const connect = Socket.prototype.connect;
const endpoint = new URL(process.env.OPENAI_BASE_URL);
Socket.prototype.connect = function (...args) {
  const options = Array.isArray(args[0]) ? args[0][0] : args[0];
  if (options?.host !== '127.0.0.1' || String(options.port) !== endpoint.port) {
    console.error('Unexpected socket in offline installer check');
    process.exit(79);
  }
  return connect.apply(this, args);
};
