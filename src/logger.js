function timestamp() {
  return new Date().toISOString();
}

function format(level, message, extra) {
  const prefix = `[${timestamp()}] [${level}] ${message}`;
  if (extra === undefined) {
    return prefix;
  }
  if (typeof extra === 'string') {
    return `${prefix} ${extra}`;
  }
  return `${prefix} ${JSON.stringify(extra)}`;
}

function createLogger() {
  return {
    info(message, extra) {
      console.log(format('INFO', message, extra));
    },
    warn(message, extra) {
      console.warn(format('WARN', message, extra));
    },
    error(message, extra) {
      console.error(format('ERROR', message, extra));
    },
    debug(message, extra) {
      if (process.env.DEBUG) {
        console.log(format('DEBUG', message, extra));
      }
    }
  };
}

module.exports = {
  createLogger
};
