# X Following Tracker

When big accounts start following a new project, it usually means something. This bot watches the X accounts you pick and pings you on Telegram the moment they follow someone new. If several of them follow the same account, you get a HOT alert.

## Features

- SocialData.tools provider for real tracking
- Manual JSON provider for offline testing
- SQLite persistence
- Telegram command bot
- Normal follow alerts and hot follow alerts
- Baseline snapshots so adding a tracked user does not spam old follows

## Setup On Ubuntu

```bash
npm install
cp .env.example .env
nano .env
npm test
npm start
```

## PM2

```bash
pm2 start src/index.js --name x-following-tracker
pm2 save
pm2 startup
pm2 logs x-following-tracker
pm2 restart x-following-tracker
pm2 stop x-following-tracker
```

## Environment

Copy `.env.example` to `.env` and configure:

- `TELEGRAM_BOT_TOKEN`
- `TELEGRAM_CHAT_ID`
- `PROVIDER` as `socialdata` or `manual`
- `MANUAL_DATA_DIR` when using the manual provider
- `SOCIALDATA_API_KEY` when using SocialData
- `SOCIALDATA_BASE_URL` if SocialData changes the API host
- `DATABASE_PATH`
- `POLL_INTERVAL_MINUTES`
- `HOT_THRESHOLD_MIN`
- `HOT_THRESHOLD_MAX`
- `MAX_PAGES_PER_USER`
- `SCAN_ON_START`

## Manual Provider

Use local JSON files in `data/manual_following/`.

You can point `MANUAL_DATA_DIR` at either:

- `./data/manual_following/state1`
- `./data/manual_following/state2`

Example:

```json
{
  "user": {
    "id": "elonmusk",
    "username": "elonmusk",
    "displayName": "Elon Musk",
    "profileUrl": "https://x.com/elonmusk"
  },
  "following": [
    {
      "id": "example123",
      "username": "example",
      "displayName": "Example Account",
      "bio": "Example bio here",
      "website": "https://example.com",
      "followersCount": 12000,
      "profileUrl": "https://x.com/example"
    }
  ]
}
```

Save it as `data/manual_following/elonmusk.json`.

## Manual Hot Alert Test

Use the built-in sample datasets to simulate a hot follow event without SocialData credits.

1. Set `PROVIDER=manual`
2. Set `MANUAL_DATA_DIR=./data/manual_following/state1`
3. Start the bot
4. In Telegram run:

```text
/add usera
/add userb
/add userc
```

5. Stop the bot
6. Change `MANUAL_DATA_DIR=./data/manual_following/state2`
7. Restart the bot
8. Run:

```text
/check
```

Expected result:

- bot detects new follows
- bot sends normal new follow alerts
- bot sends HOT alert because `@usera`, `@userb`, and `@userc` all followed `@hotproject`

## Commands

- `/start`
- `/help`
- `/add username`
- `/remove username`
- `/list`
- `/check`
- `/status`
- `/provider`

## Cost Warning

SocialData charges per returned followed user. If one tracked account follows 2,000 users and the provider charges $0.0002 per followed user, one full scan may cost about $0.40. Tracking 10 users every 15 minutes can become expensive. Start with `POLL_INTERVAL_MINUTES=120` or higher.

## Notes

- `SCAN_ON_START` defaults to `false`
- `POLL_INTERVAL_MINUTES` defaults to `120`
- `MAX_PAGES_PER_USER` limits provider cost and scan depth
- User IDs are stored as strings so very large X IDs remain safe

## License

MIT, see [LICENSE](LICENSE).

---

[GitHub](https://github.com/lorris02) • [Portfolio](https://jonathanilori.com/) • [Email](mailto:ilorijonathan947@gmail.com)
