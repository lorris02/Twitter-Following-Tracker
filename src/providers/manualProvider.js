const fs = require('node:fs');
const path = require('node:path');

function normalizeUsername(username) {
  return String(username || '').trim().replace(/^@/, '').toLowerCase();
}

function resolveManualFilePath(baseDir, usernameOrId) {
  return path.join(baseDir, `${normalizeUsername(usernameOrId)}.json`);
}

function readJsonFile(filePath) {
  if (!fs.existsSync(filePath)) {
    throw new Error(`Manual provider file not found: ${filePath}`);
  }

  const raw = fs.readFileSync(filePath, 'utf8');
  try {
    return JSON.parse(raw);
  } catch (error) {
    throw new Error(`Manual provider file is not valid JSON: ${filePath}`);
  }
}

function normalizeProfileUrl(username, profileUrl) {
  if (profileUrl) {
    return profileUrl;
  }
  return `https://x.com/${normalizeUsername(username)}`;
}

function normalizeUser(user) {
  if (!user || !user.username) {
    throw new Error('Manual provider JSON must contain a user object with username.');
  }

  const username = normalizeUsername(user.username);
  return {
    id: String(user.id || username),
    username,
    displayName: user.displayName || user.display_name || '',
    profileUrl: normalizeProfileUrl(username, user.profileUrl || user.profile_url)
  };
}

function normalizeFollowingItem(item) {
  if (!item || !item.username) {
    throw new Error('Manual provider following items must include a username.');
  }

  const username = normalizeUsername(item.username);
  return {
    id: String(item.id || username),
    username,
    displayName: item.displayName || item.display_name || '',
    bio: item.bio || '',
    website: item.website || '',
    followersCount: Number.isFinite(item.followersCount) ? item.followersCount : Number(item.followersCount || 0),
    profileUrl: normalizeProfileUrl(username, item.profileUrl || item.profile_url)
  };
}

function createManualProvider(options = {}) {
  const baseDir = options.baseDir
    || process.env.MANUAL_DATA_DIR
    || path.join(process.cwd(), 'data', 'manual_following', 'state1');

  return {
    async resolveUser(username) {
      const filePath = resolveManualFilePath(baseDir, username);
      const data = readJsonFile(filePath);
      return normalizeUser(data.user || data);
    },

    async getFollowing(userId) {
      const filePath = resolveManualFilePath(baseDir, userId);
      const data = readJsonFile(filePath);
      const following = Array.isArray(data.following) ? data.following : [];
      return following.map(normalizeFollowingItem);
    }
  };
}

module.exports = {
  createManualProvider,
  normalizeUsername,
  resolveManualFilePath,
  normalizeUser,
  normalizeFollowingItem
};
