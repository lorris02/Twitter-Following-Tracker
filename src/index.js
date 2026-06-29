const fs = require('node:fs');
const path = require('node:path');
const { createLogger } = require('./logger');
const { createDatabase } = require('./db');
const { createProvider } = require('./providers');
const { createTracker } = require('./tracker');
const { createTelegramBotApp } = require('./bot');

function loadDotEnv(filePath) {
  if (!fs.existsSync(filePath)) {
    return;
  }

  const lines = fs.readFileSync(filePath, 'utf8').split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) {
      continue;
    }

    const index = trimmed.indexOf('=');
    if (index === -1) {
      continue;
    }

    const key = trimmed.slice(0, index).trim();
    let value = trimmed.slice(index + 1).trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }

    if (!process.env[key]) {
      process.env[key] = value;
    }
  }
}

async function main() {
  loadDotEnv(path.join(process.cwd(), '.env'));

  const logger = createLogger();
  const databasePath = path.resolve(process.cwd(), process.env.DATABASE_PATH || './tracker.db');
  const db = createDatabase(databasePath);
  const provider = createProvider({
    provider: process.env.PROVIDER,
    logger,
    baseUrl: process.env.SOCIALDATA_BASE_URL,
    apiKey: process.env.SOCIALDATA_API_KEY,
    maxPagesPerUser: Number(process.env.MAX_PAGES_PER_USER || 20)
  });

  const telegramBot = createTelegramBotApp({
    token: process.env.TELEGRAM_BOT_TOKEN,
    chatId: process.env.TELEGRAM_CHAT_ID,
    logger
  });

  const tracker = createTracker({
    db,
    provider,
    logger,
    sendTelegramMessage: (text) => telegramBot.sendMessage(process.env.TELEGRAM_CHAT_ID, text),
    config: {
      providerName: process.env.PROVIDER || 'socialdata',
      telegramChatId: process.env.TELEGRAM_CHAT_ID,
      pollIntervalMinutes: Number(process.env.POLL_INTERVAL_MINUTES || 120),
      hotThresholdMin: Number(process.env.HOT_THRESHOLD_MIN || 3),
      hotThresholdMax: Number(process.env.HOT_THRESHOLD_MAX || 5),
      maxPagesPerUser: Number(process.env.MAX_PAGES_PER_USER || 20),
      scanOnStart: String(process.env.SCAN_ON_START || 'false') === 'true',
      databasePath
    }
  });

  telegramBot.tracker = tracker;

  const shutdown = async () => {
    logger.info('Shutting down');
    tracker.stop();
    telegramBot.stop();
    db.close();
    process.exit(0);
  };

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);

  logger.info('X Following Tracker starting');
  tracker.start();
  telegramBot.start().catch((error) => logger.error('Telegram bot stopped unexpectedly', error.message || String(error)));
}

main().catch((error) => {
  const logger = createLogger();
  logger.error('Fatal startup error', error.message || String(error));
  process.exit(1);
});
