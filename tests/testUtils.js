const { createDatabase } = require('../src/db');
const { createTracker } = require('../src/tracker');

function silentLogger() {
  return {
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
    debug: jest.fn()
  };
}

function makeTracker({ provider, sendTelegramMessage, config = {} }) {
  const db = createDatabase(':memory:');
  const logger = silentLogger();
  const tracker = createTracker({
    db,
    provider,
    logger,
    sendTelegramMessage: sendTelegramMessage || jest.fn().mockResolvedValue(undefined),
    config: {
      providerName: config.providerName || 'manual',
      telegramChatId: config.telegramChatId || '123',
      pollIntervalMinutes: config.pollIntervalMinutes || 120,
      hotThresholdMin: config.hotThresholdMin || 3,
      hotThresholdMax: config.hotThresholdMax || 5,
      maxPagesPerUser: config.maxPagesPerUser || 20,
      scanOnStart: config.scanOnStart || false,
      databasePath: config.databasePath || ':memory:',
      autoSchedule: false
    }
  });

  return { db, tracker, logger };
}

function createFetchResponse({ status = 200, json, text, headers = {} }) {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: {
      get(name) {
        const key = String(name).toLowerCase();
        return headers[key] ?? headers[name] ?? null;
      }
    },
    async json() {
      if (typeof json === 'function') {
        return json();
      }
      return json;
    },
    async text() {
      if (typeof text === 'function') {
        return text();
      }
      if (text !== undefined) {
        return text;
      }
      return typeof json === 'string' ? json : JSON.stringify(json);
    }
  };
}

module.exports = {
  makeTracker,
  createFetchResponse
};
