# DaemonDungeon

DaemonDungeon is an original daily dungeon crawler that runs inside a Reddit post with Devvit Web. Navigate an amber CRT server floor, counter Sentinel types with a four-Program Rig, and defeat the Core to extract.

## Play

- Use **W/S** to advance or back up, **A/D** to turn, **Q/E** to strafe, and **R** to quick-turn. Use **T** to disarm the trap directly ahead. The same controls are available on screen. In battle, use **1–4** or the Program buttons.
- **BREACH** beats **SHIELD**, **SHIELD** beats **SPIKE**, and **SPIKE** beats **BREACH**. Check the multiplier on each Program and the enemy's next intent before acting. Data Caches restore HP and award Credits and Data Shards.
- Each run rolls a new 9×9 layout with three Sentinels, a Core, Data Caches, and two marked traps. Surge Plates deal damage and Phase Snares also reverse your facing. The shortest route through the required encounters is 14 steps on each new layout.
- Try **Fuse Breaker** to interrupt an intent, **Feedback Shell** to reflect blocked damage, **Fault Seeder** to burn a Daemon, and **Pulse Bank** to power up your next attack. These four Programs are available in **Rig Bay** from the start.
- Your first official clear for a UTC date enters the installation's daily leaderboard. Rank is based on fewest turns, then most HP remaining. Official runs bank each node's rewards once per date, including nodes cleared before a disconnect. Spend rewards in **Rig Bay**.
- **Practice Mode** is available any time and uses your active Rig. **Copy Trace** formats an ASCII result for a Reddit comment.

## Develop and playtest

Requires Node.js 22 or newer and npm.

```sh
npm ci
npm run typecheck
npm run build
npm run preview
```

The local Vite preview supports practice runs. To exercise Reddit identity, pinned posts, and Redis progression, authenticate with `npx devvit login` and use `npm run playtest -- r/your-test-subreddit`. As a subreddit moderator, select **Create DaemonDungeon daily** from the subreddit menu. The post stores the creation date in UTC, so its leaderboard and reward window stay pinned when the date changes. Official layout seeds are issued and validated by the server.

## Judging deployment

Build and privately upload with `npm run deploy`. Install the uploaded version with `npx devvit install r/your-demo-subreddit` on a public subreddit you moderate with fewer than 200 members. Create a daily post from the same moderator menu and use its Reddit permalink for the submission. Leave the app private until judging concludes.
