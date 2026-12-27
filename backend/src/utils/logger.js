function format(level, message, ...args) {
  const ts = new Date().toISOString();
  console[level](`[${ts}] [${level.toUpperCase()}] ${message}`, ...args);
}

export const logger = {
  info: (msg, ...args) => format('log', msg, ...args),
  warn: (msg, ...args) => format('warn', msg, ...args),
  error: (msg, ...args) => format('error', msg, ...args),
};
