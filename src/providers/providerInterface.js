/**
 * @typedef {Object} ProviderUser
 * @property {string} id
 * @property {string} username
 * @property {string} [displayName]
 * @property {string} [profileUrl]
 */

/**
 * @typedef {Object} ProviderFollowingAccount
 * @property {string} id
 * @property {string} username
 * @property {string} [displayName]
 * @property {string} [bio]
 * @property {string} [website]
 * @property {number} [followersCount]
 * @property {string} [profileUrl]
 */

/**
 * @typedef {Object} Provider
 * @property {(username: string) => Promise<ProviderUser>} resolveUser
 * @property {(userId: string) => Promise<ProviderFollowingAccount[]>} getFollowing
 */

function assertProviderShape(provider) {
  if (!provider || typeof provider.resolveUser !== 'function' || typeof provider.getFollowing !== 'function') {
    throw new Error('Provider must implement resolveUser(username) and getFollowing(userId).');
  }
  return provider;
}

module.exports = {
  assertProviderShape
};
