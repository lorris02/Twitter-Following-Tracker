const { SocialDataRateLimitError } = require('./providers/socialDataProvider');
const {
  formatNormalFollowAlert,
  formatHotFollowAlert,
  formatStatusMessage,
  formatProviderMessage,
  formatHelpMessage
} = require('./alerts');

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function normalizeUsername(username) {
  return String(username || '').trim().replace(/^@/, '').toLowerCase();
}

function buildAccountFallback(account) {
  const username = normalizeUsername(account.username);
  return {
    ...account,
    username,
    profileUrl: account.profileUrl || `https://x.com/${username}`
  };
}

class Tracker {
  constructor({
    db,
    provider,
    logger,
    sendTelegramMessage,
    config
  }) {
    this.db = db;
    this.provider = provider;
    this.logger = logger || console;
    this.sendTelegramMessage = sendTelegramMessage;
    this.config = {
      providerName: config?.providerName || 'unknown',
      telegramChatId: config?.telegramChatId || process.env.TELEGRAM_CHAT_ID || '',
      pollIntervalMinutes: Number(config?.pollIntervalMinutes || process.env.POLL_INTERVAL_MINUTES || 120),
      hotThresholdMin: Number(config?.hotThresholdMin || process.env.HOT_THRESHOLD_MIN || 3),
      hotThresholdMax: Number(config?.hotThresholdMax || process.env.HOT_THRESHOLD_MAX || 5),
      maxPagesPerUser: Number(config?.maxPagesPerUser || process.env.MAX_PAGES_PER_USER || 20),
      scanOnStart: String((config?.scanOnStart ?? process.env.SCAN_ON_START) || 'false') === 'true',
      databasePath: config?.databasePath || process.env.DATABASE_PATH || './tracker.db',
      autoSchedule: config?.autoSchedule ?? true
    };
    this.scanTimer = null;
    this.currentScanPromise = null;
    this.stopped = true;
    this.nextDelayMs = this.config.pollIntervalMinutes * 60 * 1000;
  }

  get pollIntervalMs() {
    return this.config.pollIntervalMinutes * 60 * 1000;
  }

  start() {
    if (!this.stopped) {
      return;
    }
    this.stopped = false;
    if (this.config.scanOnStart) {
      this.runScan('startup').catch((error) => this.logger.error('Startup scan failed', error.message));
    }
    this.scheduleNextScan(this.pollIntervalMs);
  }

  stop() {
    this.stopped = true;
    if (this.scanTimer) {
      clearTimeout(this.scanTimer);
      this.scanTimer = null;
    }
  }

  scheduleNextScan(delayMs) {
    if (this.stopped || !this.config.autoSchedule) {
      return;
    }
    if (this.scanTimer) {
      clearTimeout(this.scanTimer);
    }
    this.nextDelayMs = delayMs;
    this.scanTimer = setTimeout(() => {
      this.runScan('scheduled').catch((error) => this.logger.error('Scheduled scan failed', error.message));
    }, delayMs);
  }

  async addTrackedUser(username) {
    const normalized = normalizeUsername(username);
    const resolved = await this.provider.resolveUser(normalized);
    const following = await this.provider.getFollowing(resolved.id);

    const trackedUser = this.db.saveTrackedUser({
      id: resolved.id,
      username: resolved.username,
      displayName: resolved.displayName,
      profileUrl: resolved.profileUrl
    }, true);

    this.db.saveBaselineFollowing(trackedUser, following);
    return { trackedUser, baselineCount: following.length };
  }

  removeTrackedUser(username) {
    this.db.markTrackedUserInactive(username);
  }

  listActiveTrackedUsers() {
    return this.db.listTrackedUsers(true);
  }

  buildStatus() {
    return formatStatusMessage({
      providerName: this.config.providerName,
      trackedUsersCount: this.db.countActiveTrackedUsers(),
      lastScanAt: this.db.getLastScanAt(),
      pollIntervalMinutes: this.config.pollIntervalMinutes,
      hotThresholdMin: this.config.hotThresholdMin,
      hotThresholdMax: this.config.hotThresholdMax,
      maxPagesPerUser: this.config.maxPagesPerUser,
      databasePath: this.config.databasePath
    });
  }

  buildProviderStatus() {
    const details = [
      `SOCIALDATA_API_KEY: ${process.env.SOCIALDATA_API_KEY ? 'configured' : 'missing'}`,
      `SOCIALDATA_BASE_URL: ${process.env.SOCIALDATA_BASE_URL || 'not set'}`,
      `PROVIDER: ${this.config.providerName}`
    ].join('\n');
    return formatProviderMessage({
      providerName: this.config.providerName,
      details
    });
  }

  buildHelp() {
    return formatHelpMessage();
  }

  async runScan(reason = 'manual') {
    if (this.currentScanPromise) {
      return this.currentScanPromise;
    }

    this.currentScanPromise = this.performScan(reason)
      .finally(() => {
        this.currentScanPromise = null;
      });

    return this.currentScanPromise;
  }

  async performScan(reason) {
    const summary = {
      ok: true,
      reason,
      processedUsers: 0,
      newEvents: 0,
      hotAlerts: 0,
      rateLimited: false,
      retryAfterMs: null
    };

    try {
      await this.flushPendingFollowEvents();
      const trackedUsers = this.db.listTrackedUsers(true);

      for (const trackedUser of trackedUsers) {
        const result = await this.scanTrackedUser(trackedUser);
        summary.processedUsers += 1;
        summary.newEvents += result.newEvents;
        summary.hotAlerts += result.hotAlerts;
      }

      this.db.setLastScanAt(new Date());
      this.logger.info(`Scan complete (${reason})`, summary);
      return summary;
    } catch (error) {
      if (error instanceof SocialDataRateLimitError) {
        summary.ok = false;
        summary.rateLimited = true;
        summary.retryAfterMs = error.retryAfterMs || this.pollIntervalMs;
        this.logger.warn('Scan paused due to SocialData rate limit.', {
          retryAfterMs: summary.retryAfterMs
        });
        this.scheduleNextScan(summary.retryAfterMs);
        return summary;
      }

      summary.ok = false;
      this.logger.error('Scan failed', error.message || String(error));
      return summary;
    } finally {
      if (!summary.rateLimited && this.config.autoSchedule) {
        this.scheduleNextScan(this.pollIntervalMs);
      }
    }
  }

  async flushPendingFollowEvents() {
    const pending = this.db.getPendingFollowEvents();
    for (const event of pending) {
      const trackedUser = this.db.getTrackedUserById(event.tracked_user_id);
      const account = this.db.getFollowedAccount(event.followed_external_id) || {
        id: event.followed_external_id,
        username: event.followed_username,
        displayName: '',
        bio: '',
        website: '',
        followersCount: 0,
        profileUrl: `https://x.com/${event.followed_username}`
      };
      const sent = await this.sendNormalAlert(trackedUser, account, event.id);
      if (sent) {
        this.db.markFollowEventAlertSent(event.tracked_user_id, event.followed_external_id);
      }
    }
  }

  async scanTrackedUser(trackedUser) {
    const currentFollowing = await this.provider.getFollowing(trackedUser.external_user_id);
    this.logger.info(`Fetched ${currentFollowing.length} followed accounts for @${trackedUser.username}`);

    const existingIds = new Set(this.db.getFollowedExternalIdsForTrackedUser(trackedUser.id));
    const result = { newEvents: 0, hotAlerts: 0 };

    for (const rawAccount of currentFollowing) {
      const account = buildAccountFallback(rawAccount);
      this.db.upsertFollowedAccount(account);

      if (existingIds.has(String(account.id))) {
        continue;
      }

      this.db.addFollowingSnapshot(trackedUser.id, account);
      const event = this.db.recordFollowEvent(trackedUser, account);

      if (event && event.alert_sent === 0) {
        const sent = await this.sendNormalAlert(trackedUser, account, event.id);
        if (sent) {
          this.db.markFollowEventAlertSent(trackedUser.id, account.id);
        }
      }

      result.newEvents += 1;
      existingIds.add(String(account.id));
      const hotAlerted = await this.maybeSendHotAlert(account);
      if (hotAlerted) {
        result.hotAlerts += 1;
      }
    }

    return result;
  }

  async sendNormalAlert(trackedUser, account) {
    try {
      await this.sendTelegramMessage(formatNormalFollowAlert({ trackedUser, account }));
      return true;
    } catch (error) {
      this.logger.error('Failed to send normal follow alert', error.message || String(error));
      return false;
    }
  }

  async maybeSendHotAlert(account) {
    const count = this.db.countTrackedUsersFollowingAccount(account.id);
    if (count < this.config.hotThresholdMin || count > this.config.hotThresholdMax) {
      return false;
    }

    if (this.db.hasHotAlert(account.id, count)) {
      return false;
    }

    const trackedUsers = this.db.getTrackedUsersFollowingAccount(account.id).map((row) => row.username);
    try {
      await this.sendTelegramMessage(formatHotFollowAlert({
        account,
        trackedUsers,
        thresholdCount: count
      }));
      this.db.recordHotAlert(account.id, count);
      return true;
    } catch (error) {
      this.logger.error('Failed to send hot alert', error.message || String(error));
      return false;
    }
  }
}

function createTracker(options) {
  return new Tracker(options);
}

module.exports = {
  Tracker,
  createTracker,
  normalizeUsername
};
