const { setTimeout: sleep } = require('node:timers/promises');

function normalizeCommand(text) {
  const trimmed = String(text || '').trim();
  if (!trimmed.startsWith('/')) {
    return { command: null, args: '' };
  }

  const [rawCommand, ...rest] = trimmed.split(/\s+/);
  const command = rawCommand.split('@')[0].slice(1).toLowerCase();
  return { command, args: rest.join(' ').trim() };
}

function isAuthorizedChat(chatId, configuredChatId) {
  if (!configuredChatId) {
    return true;
  }
  return String(chatId) === String(configuredChatId);
}

class TelegramBotApp {
  constructor({
    token,
    chatId,
    tracker,
    logger,
    fetchImpl
  }) {
    this.token = token || process.env.TELEGRAM_BOT_TOKEN || '';
    this.chatId = chatId || process.env.TELEGRAM_CHAT_ID || '';
    this.tracker = tracker;
    this.logger = logger || console;
    this.fetchImpl = fetchImpl || global.fetch;
    this.offset = 0;
    this.running = false;
    this.pollPromise = null;
    this.baseUrl = `https://api.telegram.org/bot${this.token}`;
  }

  async start() {
    if (this.running) {
      return this.pollPromise;
    }
    if (!this.token) {
      throw new Error('TELEGRAM_BOT_TOKEN is missing.');
    }

    this.running = true;
    this.pollPromise = this.pollLoop();
    return this.pollPromise;
  }

  stop() {
    this.running = false;
  }

  async pollLoop() {
    while (this.running) {
      try {
        const updates = await this.getUpdates();
        for (const update of updates) {
          this.offset = update.update_id + 1;
          await this.handleUpdate(update);
        }
      } catch (error) {
        this.logger.error('Telegram poll failed', error.message || String(error));
        await sleep(1000);
      }
    }
  }

  async getUpdates() {
    const url = `${this.baseUrl}/getUpdates`;
    const response = await this.fetchImpl(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        offset: this.offset,
        timeout: 30,
        allowed_updates: ['message']
      })
    });

    if (!response.ok) {
      throw new Error(`Telegram getUpdates failed with status ${response.status}`);
    }

    const payload = await response.json();
    return payload.result || [];
  }

  async sendMessage(chatId, text) {
    const url = `${this.baseUrl}/sendMessage`;
    const response = await this.fetchImpl(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chat_id: chatId,
        text
      })
    });

    if (!response.ok) {
      const body = await safeReadBody(response);
      throw new Error(`Telegram sendMessage failed with status ${response.status}: ${body}`);
    }

    return response.json();
  }

  async handleUpdate(update) {
    const message = update.message || update.edited_message;
    if (!message || !message.text) {
      return;
    }

    const chatId = message.chat?.id;
    if (!isAuthorizedChat(chatId, this.chatId)) {
      return;
    }

    const { command, args } = normalizeCommand(message.text);
    if (!command) {
      return;
    }

    const responseText = await this.handleCommand(command, args);
    if (responseText) {
      await this.sendMessage(chatId, responseText);
    }
  }

  async handleCommand(command, args) {
    switch (command) {
      case 'start':
      case 'help':
        return this.tracker.buildHelp();
      case 'add': {
        if (!args) {
          return 'Usage: /add username';
        }
        const result = await this.tracker.addTrackedUser(args);
        return `Added @${result.trackedUser.username} and saved current followings as baseline.`;
      }
      case 'remove': {
        if (!args) {
          return 'Usage: /remove username';
        }
        this.tracker.removeTrackedUser(args);
        return `Removed @${String(args).replace(/^@/, '').toLowerCase()} from active tracking.`;
      }
      case 'list': {
        const users = this.tracker.listActiveTrackedUsers();
        if (!users.length) {
          return 'No active tracked users.';
        }
        return [
          'Active tracked users:',
          ...users.map((user) => `- @${user.username}`)
        ].join('\n');
      }
      case 'check': {
        const result = await this.tracker.runScan('manual');
        if (result.rateLimited) {
          return `Scan paused due to rate limit. Retrying in about ${Math.ceil(result.retryAfterMs / 1000)} seconds.`;
        }
        return `Scan complete. Processed ${result.processedUsers} users, detected ${result.newEvents} new follows, sent ${result.hotAlerts} hot alerts.`;
      }
      case 'status':
        return this.tracker.buildStatus();
      case 'provider':
        return this.tracker.buildProviderStatus();
      default:
        return this.tracker.buildHelp();
    }
  }
}

async function safeReadBody(response) {
  try {
    return await response.text();
  } catch (error) {
    return '';
  }
}

function createTelegramBotApp(options) {
  return new TelegramBotApp(options);
}

module.exports = {
  TelegramBotApp,
  createTelegramBotApp,
  normalizeCommand,
  isAuthorizedChat
};
