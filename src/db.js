const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');

function normalizeUsername(username) {
  return String(username || '').trim().replace(/^@/, '').toLowerCase();
}

function toIsoString(date = new Date()) {
  return date instanceof Date ? date.toISOString() : new Date(date).toISOString();
}

class TrackerDatabase {
  constructor(databasePath) {
    this.databasePath = databasePath || ':memory:';
    this.db = new DatabaseSync(this.databasePath);
    this.db.exec('PRAGMA journal_mode = WAL;');
    this.db.exec('PRAGMA foreign_keys = ON;');
    this.initialize();
  }

  initialize() {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS tracked_users (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        external_user_id TEXT NOT NULL UNIQUE,
        username TEXT NOT NULL UNIQUE,
        display_name TEXT NOT NULL DEFAULT '',
        profile_url TEXT NOT NULL DEFAULT '',
        active INTEGER NOT NULL DEFAULT 1,
        added_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS following_snapshots (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        tracked_user_id INTEGER NOT NULL,
        followed_external_id TEXT NOT NULL,
        followed_username TEXT NOT NULL,
        first_seen_at TEXT NOT NULL,
        UNIQUE(tracked_user_id, followed_external_id),
        FOREIGN KEY(tracked_user_id) REFERENCES tracked_users(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS follow_events (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        tracked_user_id INTEGER NOT NULL,
        tracked_username TEXT NOT NULL,
        followed_external_id TEXT NOT NULL,
        followed_username TEXT NOT NULL,
        detected_at TEXT NOT NULL,
        alert_sent INTEGER NOT NULL DEFAULT 0,
        UNIQUE(tracked_user_id, followed_external_id),
        FOREIGN KEY(tracked_user_id) REFERENCES tracked_users(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS followed_accounts (
        external_id TEXT PRIMARY KEY,
        username TEXT NOT NULL,
        display_name TEXT NOT NULL DEFAULT '',
        bio TEXT NOT NULL DEFAULT '',
        website TEXT NOT NULL DEFAULT '',
        followers_count INTEGER NOT NULL DEFAULT 0,
        profile_url TEXT NOT NULL DEFAULT '',
        last_updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS hot_alerts (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        followed_external_id TEXT NOT NULL,
        threshold_count INTEGER NOT NULL,
        sent_at TEXT NOT NULL,
        UNIQUE(followed_external_id, threshold_count)
      );

      CREATE TABLE IF NOT EXISTS app_state (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL
      );
    `);
  }

  close() {
    this.db.close();
  }

  setAppState(key, value) {
    this.db.prepare(`
      INSERT INTO app_state (key, value)
      VALUES (?, ?)
      ON CONFLICT(key) DO UPDATE SET value = excluded.value
    `).run(String(key), String(value));
  }

  getAppState(key) {
    const row = this.db.prepare('SELECT value FROM app_state WHERE key = ?').get(String(key));
    return row ? row.value : null;
  }

  setLastScanAt(date = new Date()) {
    this.setAppState('last_scan_at', toIsoString(date));
  }

  getLastScanAt() {
    return this.getAppState('last_scan_at');
  }

  saveTrackedUser(user, active = true) {
    const normalizedUsername = normalizeUsername(user.username);
    const existing = this.getTrackedUserByUsername(normalizedUsername);
    const addedAt = existing?.added_at || toIsoString();
    this.db.prepare(`
      INSERT INTO tracked_users (external_user_id, username, display_name, profile_url, active, added_at)
      VALUES (?, ?, ?, ?, ?, ?)
      ON CONFLICT(username) DO UPDATE SET
        external_user_id = excluded.external_user_id,
        display_name = excluded.display_name,
        profile_url = excluded.profile_url,
        active = excluded.active
    `).run(
      String(user.id),
      normalizedUsername,
      user.displayName || '',
      user.profileUrl || '',
      active ? 1 : 0,
      addedAt
    );

    return this.getTrackedUserByUsername(normalizedUsername);
  }

  getTrackedUserByUsername(username) {
    return this.db.prepare(`
      SELECT id, external_user_id, username, display_name, profile_url, active, added_at
      FROM tracked_users
      WHERE username = ?
    `).get(normalizeUsername(username)) || null;
  }

  getTrackedUserById(id) {
    return this.db.prepare(`
      SELECT id, external_user_id, username, display_name, profile_url, active, added_at
      FROM tracked_users
      WHERE id = ?
    `).get(id) || null;
  }

  listTrackedUsers(activeOnly = true) {
    const sql = activeOnly
      ? 'SELECT id, external_user_id, username, display_name, profile_url, active, added_at FROM tracked_users WHERE active = 1 ORDER BY username'
      : 'SELECT id, external_user_id, username, display_name, profile_url, active, added_at FROM tracked_users ORDER BY username';
    return this.db.prepare(sql).all();
  }

  countActiveTrackedUsers() {
    return this.db.prepare('SELECT COUNT(*) AS count FROM tracked_users WHERE active = 1').get().count;
  }

  markTrackedUserInactive(username) {
    this.db.prepare('UPDATE tracked_users SET active = 0 WHERE username = ?').run(normalizeUsername(username));
  }

  upsertFollowedAccount(account) {
    this.db.prepare(`
      INSERT INTO followed_accounts (external_id, username, display_name, bio, website, followers_count, profile_url, last_updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(external_id) DO UPDATE SET
        username = excluded.username,
        display_name = excluded.display_name,
        bio = excluded.bio,
        website = excluded.website,
        followers_count = excluded.followers_count,
        profile_url = excluded.profile_url,
        last_updated_at = excluded.last_updated_at
    `).run(
      String(account.id),
      normalizeUsername(account.username),
      account.displayName || '',
      account.bio || '',
      account.website || '',
      Number.isFinite(account.followersCount) ? account.followersCount : Number(account.followersCount || 0),
      account.profileUrl || '',
      toIsoString()
    );
  }

  getFollowedAccount(externalId) {
    return this.db.prepare(`
      SELECT external_id, username, display_name, bio, website, followers_count, profile_url, last_updated_at
      FROM followed_accounts
      WHERE external_id = ?
    `).get(String(externalId)) || null;
  }

  saveBaselineFollowing(trackedUser, followingAccounts, seenAt = new Date()) {
    const userId = trackedUser.id || trackedUser.tracked_user_id || trackedUser;
    const timestamp = toIsoString(seenAt);
    const insertSnapshot = this.db.prepare(`
      INSERT OR IGNORE INTO following_snapshots (tracked_user_id, followed_external_id, followed_username, first_seen_at)
      VALUES (?, ?, ?, ?)
    `);

    this.db.exec('BEGIN');
    try {
      for (const account of followingAccounts) {
        this.upsertFollowedAccount(account);
        insertSnapshot.run(userId, String(account.id), normalizeUsername(account.username), timestamp);
      }
      this.db.exec('COMMIT');
    } catch (error) {
      this.db.exec('ROLLBACK');
      throw error;
    }
  }

  getFollowedExternalIdsForTrackedUser(trackedUserId) {
    return this.db.prepare(`
      SELECT followed_external_id
      FROM following_snapshots
      WHERE tracked_user_id = ?
    `).all(trackedUserId).map((row) => row.followed_external_id);
  }

  hasFollowingSnapshot(trackedUserId, followedExternalId) {
    const row = this.db.prepare(`
      SELECT 1 AS found
      FROM following_snapshots
      WHERE tracked_user_id = ? AND followed_external_id = ?
    `).get(trackedUserId, String(followedExternalId));
    return Boolean(row);
  }

  addFollowingSnapshot(trackedUserId, account, seenAt = new Date()) {
    this.db.prepare(`
      INSERT OR IGNORE INTO following_snapshots (tracked_user_id, followed_external_id, followed_username, first_seen_at)
      VALUES (?, ?, ?, ?)
    `).run(trackedUserId, String(account.id), normalizeUsername(account.username), toIsoString(seenAt));
  }

  recordFollowEvent(trackedUser, account, detectedAt = new Date()) {
    const trackedUserId = trackedUser.id || trackedUser.tracked_user_id || trackedUser;
    const trackedUsername = normalizeUsername(trackedUser.username || trackedUser.tracked_username || '');
    const followedExternalId = String(account.id);
    const followedUsername = normalizeUsername(account.username);
    this.db.prepare(`
      INSERT OR IGNORE INTO follow_events (
        tracked_user_id,
        tracked_username,
        followed_external_id,
        followed_username,
        detected_at,
        alert_sent
      )
      VALUES (?, ?, ?, ?, ?, 0)
    `).run(trackedUserId, trackedUsername, followedExternalId, followedUsername, toIsoString(detectedAt));

    return this.db.prepare(`
      SELECT id, tracked_user_id, tracked_username, followed_external_id, followed_username, detected_at, alert_sent
      FROM follow_events
      WHERE tracked_user_id = ? AND followed_external_id = ?
    `).get(trackedUserId, followedExternalId);
  }

  markFollowEventAlertSent(trackedUserId, followedExternalId) {
    this.db.prepare(`
      UPDATE follow_events
      SET alert_sent = 1
      WHERE tracked_user_id = ? AND followed_external_id = ?
    `).run(trackedUserId, String(followedExternalId));
  }

  getPendingFollowEvents() {
    return this.db.prepare(`
      SELECT id, tracked_user_id, tracked_username, followed_external_id, followed_username, detected_at, alert_sent
      FROM follow_events
      WHERE alert_sent = 0
      ORDER BY detected_at ASC
    `).all();
  }

  countTrackedUsersFollowingAccount(followedExternalId) {
    return this.db.prepare(`
      SELECT COUNT(DISTINCT tracked_user_id) AS count
      FROM following_snapshots
      WHERE followed_external_id = ?
    `).get(String(followedExternalId)).count;
  }

  getTrackedUsersFollowingAccount(followedExternalId) {
    return this.db.prepare(`
      SELECT tu.username, tu.display_name
      FROM following_snapshots fs
      JOIN tracked_users tu ON tu.id = fs.tracked_user_id
      WHERE fs.followed_external_id = ? AND tu.active = 1
      ORDER BY tu.username
    `).all(String(followedExternalId));
  }

  hasHotAlert(followedExternalId, thresholdCount) {
    const row = this.db.prepare(`
      SELECT 1 AS found
      FROM hot_alerts
      WHERE followed_external_id = ? AND threshold_count = ?
    `).get(String(followedExternalId), Number(thresholdCount));
    return Boolean(row);
  }

  recordHotAlert(followedExternalId, thresholdCount, sentAt = new Date()) {
    this.db.prepare(`
      INSERT OR IGNORE INTO hot_alerts (followed_external_id, threshold_count, sent_at)
      VALUES (?, ?, ?)
    `).run(String(followedExternalId), Number(thresholdCount), toIsoString(sentAt));
  }

  getActiveTrackedUsersCount() {
    return this.countActiveTrackedUsers();
  }
}

function createDatabase(databasePath) {
  return new TrackerDatabase(databasePath);
}

module.exports = {
  TrackerDatabase,
  createDatabase,
  normalizeUsername,
  toIsoString
};
