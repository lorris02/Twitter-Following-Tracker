const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {
  createManualProvider
} = require('../src/providers/manualProvider');
const {
  createSocialDataProvider,
  SocialDataRateLimitError
} = require('../src/providers/socialDataProvider');
const { createProvider } = require('../src/providers');
const { createFetchResponse } = require('./testUtils');

describe('manual provider', () => {
  test('loads JSON correctly', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'manual-provider-'));
    const file = path.join(dir, 'elonmusk.json');
    fs.writeFileSync(file, JSON.stringify({
      user: {
        id: 'elonmusk',
        username: 'elonmusk',
        displayName: 'Elon Musk',
        profileUrl: 'https://x.com/elonmusk'
      },
      following: [
        {
          id: 'example123',
          username: 'example',
          displayName: 'Example Account',
          bio: 'Example bio here',
          website: 'https://example.com',
          followersCount: 12000,
          profileUrl: 'https://x.com/example'
        }
      ]
    }));

    const provider = createManualProvider({ baseDir: dir });
    const user = await provider.resolveUser('elonmusk');
    const following = await provider.getFollowing('elonmusk');

    expect(user).toEqual({
      id: 'elonmusk',
      username: 'elonmusk',
      displayName: 'Elon Musk',
      profileUrl: 'https://x.com/elonmusk'
    });
    expect(following).toHaveLength(1);
    expect(following[0]).toMatchObject({
      id: 'example123',
      username: 'example',
      displayName: 'Example Account',
      bio: 'Example bio here',
      website: 'https://example.com',
      followersCount: 12000,
      profileUrl: 'https://x.com/example'
    });
  });

  test('missing file gives clear error', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'manual-provider-missing-'));
    const provider = createManualProvider({ baseDir: dir });

    await expect(provider.resolveUser('missinguser')).rejects.toThrow(
      /Manual provider file not found/
    );
  });
});

describe('SocialData provider', () => {
  test('resolveUser strips @', async () => {
    const fetchImpl = jest.fn().mockResolvedValue(
      createFetchResponse({
        json: {
          data: {
            id_str: '123',
            screen_name: 'lorris02',
            name: 'Lorris'
          }
        }
      })
    );

    const provider = createSocialDataProvider({
      apiKey: 'test-key',
      baseUrl: 'https://api.socialdata.tools',
      fetchImpl,
      logger: console
    });

    await provider.resolveUser('@lorris02');
    expect(fetchImpl.mock.calls[0][0]).toBe('https://api.socialdata.tools/twitter/user/lorris02');
  });

  test('resolveUser maps id_str correctly', async () => {
    const fetchImpl = jest.fn().mockResolvedValue(
      createFetchResponse({
        json: {
          data: {
            id_str: '123456789012345678',
            screen_name: 'elonmusk',
            name: 'Elon Musk'
          }
        }
      })
    );

    const provider = createSocialDataProvider({
      apiKey: 'test-key',
      baseUrl: 'https://api.socialdata.tools',
      fetchImpl,
      logger: console
    });

    const user = await provider.resolveUser('elonmusk');
    expect(user).toEqual({
      id: '123456789012345678',
      username: 'elonmusk',
      displayName: 'Elon Musk',
      profileUrl: 'https://x.com/elonmusk'
    });
  });

  test('resolveUser throws if no usable id', async () => {
    const fetchImpl = jest.fn().mockResolvedValue(
      createFetchResponse({
        json: {
          data: {
            screen_name: 'elonmusk',
            name: 'Elon Musk'
          }
        }
      })
    );

    const provider = createSocialDataProvider({
      apiKey: 'test-key',
      baseUrl: 'https://api.socialdata.tools',
      fetchImpl,
      logger: console
    });

    await expect(provider.resolveUser('elonmusk')).rejects.toThrow(
      'SocialData profile response did not include a usable user id.'
    );
  });

  test('getFollowing supports users response shape', async () => {
    const fetchImpl = jest.fn()
      .mockResolvedValueOnce(createFetchResponse({
        json: {
          users: [
            { id_str: '1', screen_name: 'one', name: 'One' }
          ],
          next_cursor: null
        }
      }))

    const provider = createSocialDataProvider({
      apiKey: 'test-key',
      baseUrl: 'https://api.socialdata.tools',
      fetchImpl,
      logger: console
    });

    const following = await provider.getFollowing('123');
    expect(following).toHaveLength(1);
    expect(following[0].username).toBe('one');
  });

  test('getFollowing supports data response shape', async () => {
    const fetchImpl = jest.fn()
      .mockResolvedValueOnce(createFetchResponse({
        json: {
          data: [
            { id_str: '1', screen_name: 'one', name: 'One' }
          ],
          nextCursor: null
        }
      }));

    const provider = createSocialDataProvider({
      apiKey: 'test-key',
      baseUrl: 'https://api.socialdata.tools',
      fetchImpl,
      logger: console,
      maxPagesPerUser: 2
    });

    const following = await provider.getFollowing('123');
    expect(following).toHaveLength(1);
    expect(following[0].id).toBe('1');
  });

  test('getFollowing supports raw array response shape', async () => {
    const fetchImpl = jest.fn().mockResolvedValue(
      createFetchResponse({
        json: [
          { id: '1', username: 'one', name: 'One' }
        ]
      })
    );

    const provider = createSocialDataProvider({
      apiKey: 'test-key',
      baseUrl: 'https://api.socialdata.tools',
      fetchImpl,
      logger: console
    });

    const following = await provider.getFollowing('123');
    expect(following).toHaveLength(1);
    expect(following[0].username).toBe('one');
  });

  test('stops at MAX_PAGES_PER_USER', async () => {
    const fetchImpl = jest.fn()
      .mockResolvedValueOnce(createFetchResponse({
        json: {
          users: [
            { id_str: '1', screen_name: 'one' }
          ],
          next_cursor: 'cursor-2'
        }
      }))
      .mockResolvedValueOnce(createFetchResponse({
        json: {
          users: [
            { id_str: '2', screen_name: 'two' }
          ],
          next_cursor: 'cursor-3'
        }
      }));

    const provider = createSocialDataProvider({
      apiKey: 'test-key',
      baseUrl: 'https://api.socialdata.tools',
      fetchImpl,
      logger: console,
      maxPagesPerUser: 2
    });

    const following = await provider.getFollowing('123');
    expect(following).toHaveLength(2);
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  test('handles missing API key with clear error', () => {
    expect(() => createSocialDataProvider({
      apiKey: '',
      baseUrl: 'https://api.socialdata.tools',
      fetchImpl: jest.fn(),
      logger: console
    })).toThrow('SocialData provider selected but SOCIALDATA_API_KEY is missing.');
  });

  test('handles 429 without crashing', async () => {
    const fetchImpl = jest.fn().mockResolvedValue(
      createFetchResponse({
        status: 429,
        json: {
          error: 'rate limited'
        },
        headers: {
          'retry-after': '2'
        }
      })
    );

    const provider = createSocialDataProvider({
      apiKey: 'test-key',
      baseUrl: 'https://api.socialdata.tools',
      fetchImpl,
      logger: { warn: jest.fn() }
    });

    await expect(provider.resolveUser('elonmusk')).rejects.toBeInstanceOf(SocialDataRateLimitError);
  });

  test('403 following endpoint gives restricted access error', async () => {
    const fetchImpl = jest.fn().mockResolvedValue(
      createFetchResponse({
        status: 403,
        json: {
          message: 'restricted'
        }
      })
    );

    const provider = createSocialDataProvider({
      apiKey: 'test-key',
      baseUrl: 'https://api.socialdata.tools',
      fetchImpl,
      logger: console
    });

    await expect(provider.getFollowing('123')).rejects.toThrow(
      'SocialData following endpoint access is restricted for this API key.'
    );
  });
});

describe('provider selection', () => {
  test('works from PROVIDER env', () => {
    const original = process.env.PROVIDER;
    process.env.PROVIDER = 'manual';
    const provider = createProvider({
      provider: process.env.PROVIDER,
      baseDir: path.join(__dirname, 'fixtures')
    });
    expect(provider.resolveUser).toBeInstanceOf(Function);
    process.env.PROVIDER = original;
  });
});
