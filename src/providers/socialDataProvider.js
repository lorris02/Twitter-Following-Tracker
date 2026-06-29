const { setTimeout: sleep } = require('node:timers/promises');

const ENDPOINTS = {
  userProfile: (username) => `/twitter/user/${encodeURIComponent(String(username).replace(/^@/, ''))}`,
  userFollowing: (userId, cursor) => {
    const path = `/twitter/user/${encodeURIComponent(String(userId))}/following`;
    return cursor ? `${path}?cursor=${encodeURIComponent(cursor)}` : path;
  }
};

function normalizeUsername(username) {
  return String(username || '').trim().replace(/^@/, '');
}

function normalizeProfileUrl(username) {
  return `https://x.com/${normalizeUsername(username)}`;
}

function normalizeUser(user, fallbackUsername) {
  const rawId = user?.id_str || user?.id || user?.user_id || user?.rest_id;
  if (rawId === undefined || rawId === null || rawId === '') {
    throw new Error('SocialData profile response did not include a usable user id.');
  }

  const username = user?.screen_name || user?.username || user?.name || fallbackUsername;
  return {
    id: String(rawId),
    username: String(username || '').replace(/^@/, ''),
    displayName: user?.name || user?.display_name || user?.full_name || normalizeUsername(fallbackUsername),
    profileUrl: normalizeProfileUrl(username || fallbackUsername)
  };
}

function normalizeFollowingItem(item) {
  const screenName = item?.screen_name || item?.username || item?.name || '';
  const rawId = item?.id_str || item?.id || item?.user_id || item?.rest_id;
  if (rawId === undefined || rawId === null || rawId === '') {
    throw new Error('SocialData following response item did not include a usable user id.');
  }

  return {
    id: String(rawId),
    username: String(screenName || '').replace(/^@/, ''),
    displayName: item?.name || item?.display_name || item?.full_name || item?.username || '',
    bio: item?.description || item?.bio || '',
    website: item?.url || item?.website || '',
    followersCount: Number(item?.followers_count || item?.followersCount || 0),
    profileUrl: normalizeProfileUrl(screenName)
  };
}

function extractArray(payload) {
  if (Array.isArray(payload)) {
    return payload;
  }
  if (Array.isArray(payload?.users)) {
    return payload.users;
  }
  if (Array.isArray(payload?.data)) {
    return payload.data;
  }
  return [];
}

function extractCursor(payload) {
  if (!payload) {
    return null;
  }
  if (typeof payload.cursor === 'string') {
    return payload.cursor;
  }
  if (payload.cursor && typeof payload.cursor === 'object') {
    return payload.cursor.next || payload.cursor.next_cursor || payload.cursor.nextCursor || null;
  }
  return payload.next_cursor || payload.nextCursor || null;
}

function parseRetryAfterMs(response) {
  const retryAfter = response.headers.get('retry-after');
  if (retryAfter) {
    const seconds = Number(retryAfter);
    if (Number.isFinite(seconds)) {
      return Math.max(0, seconds * 1000);
    }
  }

  const resetHeader = response.headers.get('x-ratelimit-reset') || response.headers.get('x-rate-limit-reset');
  if (resetHeader) {
    const resetValue = Number(resetHeader);
    if (Number.isFinite(resetValue)) {
      const asMs = resetValue > 1e12 ? resetValue : resetValue * 1000;
      return Math.max(0, asMs - Date.now());
    }
  }

  return null;
}

class SocialDataRateLimitError extends Error {
  constructor(message, retryAfterMs) {
    super(message);
    this.name = 'SocialDataRateLimitError';
    this.retryAfterMs = retryAfterMs;
  }
}

class SocialDataError extends Error {
  constructor(message, statusCode) {
    super(message);
    this.name = 'SocialDataError';
    this.statusCode = statusCode;
  }
}

function createSocialDataProvider(options = {}) {
  const apiKey = options.apiKey || process.env.SOCIALDATA_API_KEY;
  const baseUrl = (options.baseUrl || process.env.SOCIALDATA_BASE_URL || 'https://api.socialdata.tools').replace(/\/$/, '');
  const fetchImpl = options.fetchImpl || global.fetch;
  const logger = options.logger || console;
  const maxPagesPerUser = Number(options.maxPagesPerUser || process.env.MAX_PAGES_PER_USER || 20);
  const retryDelaysMs = Array.isArray(options.retryDelaysMs) ? options.retryDelaysMs : [250, 500, 1000];
  const debugEnabled = String((options.debug ?? process.env.SOCIALDATA_DEBUG) || 'false') === 'true';

  if (!apiKey) {
    throw new Error('SocialData provider selected but SOCIALDATA_API_KEY is missing.');
  }

  if (typeof fetchImpl !== 'function') {
    throw new Error('A fetch implementation is required.');
  }

  function logDebug(message, extra) {
    if (!debugEnabled) {
      return;
    }
    if (typeof logger.debug === 'function') {
      logger.debug(message, extra);
      return;
    }
    if (typeof logger.info === 'function') {
      logger.info(message, extra);
    }
  }

  function buildUrl(path) {
    return `${baseUrl}${path}`;
  }

  async function readBodyText(response) {
    try {
      return await response.text();
    } catch (error) {
      return '';
    }
  }

  async function requestJson(path, {
    profileUsername,
    followingEndpoint = false,
    requestLabel
  } = {}, attempt = 0) {
    const url = buildUrl(path);
    logDebug(`SocialData request ${requestLabel || ''}`.trim(), { path });

    const response = await fetchImpl(url, {
      headers: {
        Authorization: `Bearer ${apiKey}`,
        Accept: 'application/json'
      }
    });

    logDebug('SocialData response status', { path, status: response.status });

    if (!response.ok) {
      const body = await readBodyText(response);
      logDebug('SocialData error body', { path, status: response.status, body: body.slice(0, 500) });
    }

    if (response.status === 429) {
      const retryAfterMs = parseRetryAfterMs(response);
      throw new SocialDataRateLimitError('SocialData rate limit hit. Try again later.', retryAfterMs);
    }

    if (response.status === 401 || response.status === 403) {
      if (followingEndpoint) {
        throw new SocialDataError('SocialData following endpoint access is restricted for this API key.', response.status);
      }
      throw new SocialDataError('SocialData API key invalid or profile endpoint access restricted.', response.status);
    }

    if (response.status >= 500 && response.status < 600) {
      if (attempt < retryDelaysMs.length) {
        await sleep(retryDelaysMs[attempt]);
        return requestJson(path, { profileUsername, followingEndpoint, requestLabel }, attempt + 1);
      }
      throw new SocialDataError(`SocialData request failed with status ${response.status}.`, response.status);
    }

    if (!response.ok) {
      if (response.status === 404) {
        if (profileUsername) {
          throw new SocialDataError(`SocialData could not find @${normalizeUsername(profileUsername)}.`, response.status);
        }
        throw new SocialDataError('SocialData request failed with status 404.', response.status);
      }

      throw new SocialDataError(`SocialData request failed with status ${response.status}.`, response.status);
    }

    const payload = await response.json();
    logDebug('SocialData response keys', {
      path,
      keys: Array.isArray(payload) ? ['<array>'] : Object.keys(payload || {})
    });
    return payload;
  }

  async function fetchFollowingPage(userId, cursor = null) {
    const path = ENDPOINTS.userFollowing(String(userId), cursor);
    const payload = await requestJson(path, {
      followingEndpoint: true,
      requestLabel: 'following page'
    });
    const items = extractArray(payload).map(normalizeFollowingItem);
    return {
      items,
      nextCursor: extractCursor(payload),
      raw: payload
    };
  }

  return {
    async resolveUser(username) {
      const normalized = normalizeUsername(username);
      const path = ENDPOINTS.userProfile(normalized);
      const payload = await requestJson(path, {
        profileUsername: normalized,
        requestLabel: 'profile'
      });
      const data = payload?.data?.user || payload?.user || payload?.data || payload;
      const normalizedUser = normalizeUser(data, normalized);
      return normalizedUser;
    },

    async getFollowing(userId) {
      const allFollowing = [];
      let cursor = null;
      let pageCount = 0;

      while (pageCount < maxPagesPerUser) {
        const page = await fetchFollowingPage(String(userId), cursor);
        allFollowing.push(...page.items);
        pageCount += 1;
        cursor = page.nextCursor;
        if (!cursor) {
          break;
        }
      }

      return allFollowing;
    },

    async getFollowingPage(userId, cursor = null) {
      return fetchFollowingPage(String(userId), cursor);
    }
  };
}

module.exports = {
  ENDPOINTS,
  createSocialDataProvider,
  SocialDataError,
  SocialDataRateLimitError,
  normalizeUsername,
  normalizeFollowingItem,
  normalizeUser,
  parseRetryAfterMs
};
