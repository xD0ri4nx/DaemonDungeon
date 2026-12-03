import { randomUUID } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { context, createServer, getServerPort, reddit, redis } from '@devvit/web/server';
import { equipProgram, guest, newProfile, type Operator, type Profile, type Report, type Standing, type Telemetry, type Ticket } from '../shared/api';
import { FREE_PROGRAMS, MAX_ACTIONS, MAX_HP, MOVES, dayLabel, generateFloor, nodeReward, programById, replay, utcDate, type Action, type Reward } from '../shared/game';

type Day = { claimed: string[]; ticket?: Ticket; receipt?: { id: string; reward: Reward } };
// Devvit transactions operate within a subreddit installation.
const store = redis;
const profileKey = (user: string) => `rig:${user}`;
const dayKey = (date: string, user: string) => `run:${date}:${user}`;
const ranking = (date: string) => `rank:${date}`;
const roster = (date: string) => `operators:${date}`;
const standings = (date: string) => `standings:${date}`;

class RequestError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

async function currentDate() {
  const data = context.postData ?? (context.postId ? await reddit.getPostData(context.postId) : undefined);
  const date = data?.date;
  if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(Date.parse(date)) ||
      new Date(date).toISOString().slice(0, 10) !== date) {
    throw new RequestError(404, 'This post has no pinned circuit.');
  }
  return date;
}

async function identify(): Promise<Operator> {
  try {
    const user = await reddit.getCurrentUser();
    if (user) {
      const avatarUrl = await user.getSnoovatarUrl().catch(() => undefined);
      return { username: user.username, avatarUrl: avatarUrl ?? null };
    }
  } catch {
    return guest;
  }
  return guest;
}

async function readProfile(user: string): Promise<Profile> {
  const value = await store.get(profileKey(user));
  if (!value) return newProfile();
  const profile = JSON.parse(value) as Profile;
  return { ...profile, unlocked: [...new Set([...profile.unlocked, ...FREE_PROGRAMS])] };
}

async function telemetry(date: string, user?: string): Promise<Telemetry> {
  const [players, clears, position, top] = await Promise.all([
    store.zCard(roster(date)),
    store.zCard(ranking(date)),
    user ? store.zRank(ranking(date), user) : undefined,
    store.zRange(ranking(date), 0, 9, { by: 'rank' }),
  ]);
  const rows = top.length ? await store.hMGet(standings(date), top.map(({ member }) => member)) : [];
  return {
    players, clears, rank: position == null ? null : position + 1,
    leaders: rows.flatMap((row) => row ? [JSON.parse(row) as Standing] : []),
  };
}

async function transact<T>(keys: string[], update: (tx: Awaited<ReturnType<typeof store.watch>>) => Promise<T>): Promise<T> {
  for (let attempt = 0; attempt < 4; attempt++) {
    const tx = await store.watch(...keys);
    try {
      await tx.multi();
      const value = await update(tx);
      const result = await tx.exec();
      if (result?.length) return value;
    } catch (error) {
      await tx.discard().catch(() => undefined);
      throw error;
    }
  }
  throw new RequestError(409, 'Rig busy. Retry the request.');
}

async function start(date: string, user: string): Promise<Ticket> {
  const key = dayKey(date, user);
  return transact([key, profileKey(user)], async (tx) => {
    const [profile, raw] = await Promise.all([readProfile(user), store.get(key)]);
    if (profile.clears.includes(date)) throw new RequestError(409, 'Official clear recorded. Practice is available.');
    const day: Day = raw ? JSON.parse(raw) as Day : { claimed: [] };
    const ticket = { id: randomUUID(), deck: profile.deck, layoutSeed: randomUUID() };
    await tx.set(key, JSON.stringify({ ...day, ticket }));
    await tx.zAdd(roster(date), { member: user, score: 0 });
    return ticket;
  });
}

function isAction(action: unknown): action is Action {
  return action === 'disconnect' || action === 'disarm' || MOVES.some((move) => move === action) ||
    (typeof action === 'number' && Number.isInteger(action) && action >= 0 && action <= 3);
}

async function finish(date: string, user: string, id: unknown, actions: unknown): Promise<Report> {
  if (typeof id !== 'string' || !Array.isArray(actions) || actions.length > MAX_ACTIONS || !actions.every(isAction)) {
    throw new RequestError(400, 'Invalid trace.');
  }
  const key = dayKey(date, user);
  const operator = await identify();
  const result = await transact([key, profileKey(user)], async (tx) => {
    const [profile, raw] = await Promise.all([readProfile(user), store.get(key)]);
    const day = raw ? JSON.parse(raw) as Day : undefined;
    if (day?.receipt?.id === id) {
      await tx.set(key, JSON.stringify(day));
      return { profile, reward: day.receipt.reward };
    }
    if (!day?.ticket || day.ticket.id !== id) throw new RequestError(409, 'This run ticket has expired or was replaced.');
    const floor = generateFloor(date, day.ticket.layoutSeed);
    const run = replay(floor, day.ticket.deck, actions);
    if (!run) throw new RequestError(400, 'Run failed trace verification.');

    const reward = { cr: 0, mb: 0 };
    for (const node of floor.nodes) {
      if (node.kind === 'trap' || !run.resolved.includes(node.id) || day.claimed.includes(node.id)) continue;
      const payout = nodeReward(node.kind);
      reward.cr += payout.cr;
      reward.mb += payout.mb;
      day.claimed.push(node.id);
    }
    profile.cr += reward.cr;
    profile.mb += reward.mb;
    if (run.status === 'extracted' && !profile.clears.includes(date)) {
      profile.clears.push(date);
      // Ascending turn count, then descending remaining HP. Redis breaks exact ties by member.
      const score = run.turns * (MAX_HP + 1) + MAX_HP - run.hp;
      await tx.zAdd(ranking(date), { member: user, score });
      const row: Standing = { ...operator, turns: run.turns, hp: run.hp };
      await tx.hSet(standings(date), { [user]: JSON.stringify(row) });
    }
    await tx.set(profileKey(user), JSON.stringify(profile));
    await tx.set(key, JSON.stringify({ claimed: day.claimed, receipt: { id, reward } } satisfies Day));
    return { profile, reward };
  });
  return { ...result, telemetry: await telemetry(date, user) };
}

async function rig(user: string, body: Record<string, unknown>): Promise<Profile> {
  const program = typeof body.program === 'string' ? programById(body.program) : undefined;
  if (!program) throw new RequestError(400, 'Unknown Program.');
  const key = profileKey(user);
  return transact([key], async (tx) => {
    let profile = await readProfile(user);
    if (body.kind === 'unlock' && !profile.unlocked.includes(program.id)) {
      const cost = program.cost;
      if (!cost || profile.cr < cost.cr || profile.mb < cost.mb) throw new RequestError(400, 'Insufficient Credits or Data Shards.');
      profile.cr -= cost.cr;
      profile.mb -= cost.mb;
      profile.unlocked.push(program.id);
    }
    if (body.kind === 'equip') {
      const slot = body.slot;
      if (typeof slot !== 'number' || !Number.isInteger(slot) || slot < 0 || slot > 3 || !profile.unlocked.includes(program.id)) {
        throw new RequestError(400, 'This Program cannot be equipped in the selected slot.');
      }
      profile = equipProgram(profile, program.id, slot);
    }
    await tx.set(key, JSON.stringify(profile));
    return profile;
  });
}

async function readBody(req: IncomingMessage): Promise<Record<string, unknown>> {
  let raw = '';
  for await (const chunk of req) {
    raw += String(chunk);
    if (raw.length > 16_384) throw new RequestError(413, 'Trace is too large.');
  }
  try {
    const body: unknown = JSON.parse(raw);
    if (body && typeof body === 'object' && !Array.isArray(body)) return body as Record<string, unknown>;
  } catch {
    throw new RequestError(400, 'Invalid JSON.');
  }
  throw new RequestError(400, 'Invalid request.');
}

function json(res: ServerResponse, status: number, data: unknown) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(data));
}

const server = createServer(async (req, res) => {
  const path = req.url?.split('?')[0];
  try {
    if (path === '/internal/menu/create-daily' && req.method === 'POST') {
      if (!context.subredditName) throw new RequestError(400, 'Subreddit context is required.');
      const date = utcDate();
      const floor = generateFloor(date);
      const post = await reddit.submitCustomPost({
        subredditName: context.subredditName,
        title: `DaemonDungeon | Day #${dayLabel(floor.day)} | ${floor.sector}`,
        entry: 'default',
        postData: { date },
      });
      return json(res, 200, { navigateTo: `https://www.reddit.com${post.permalink}` });
    }

    const user = context.userId;
    if (path === '/api/briefing' && req.method === 'GET') {
      const date = await currentDate();
      const [operator, profile, crowd] = await Promise.all([
        identify(), user ? readProfile(user) : newProfile(), telemetry(date, user),
      ]);
      return json(res, 200, { date, operator, profile, telemetry: crowd, signedIn: Boolean(user) });
    }
    if (path === '/api/telemetry' && req.method === 'GET') {
      return json(res, 200, await telemetry(await currentDate(), user));
    }
    if (path === '/api/command' && req.method === 'POST') {
      if (!user) throw new RequestError(401, 'Sign in to record an official run.');
      const date = await currentDate();
      const body = await readBody(req);
      if (body.kind === 'start') return json(res, 200, await start(date, user));
      if (body.kind === 'finish') return json(res, 200, await finish(date, user, body.id, body.actions));
      if (body.kind === 'unlock' || body.kind === 'equip') return json(res, 200, await rig(user, body));
      throw new RequestError(400, 'Unknown command.');
    }
    return json(res, 404, { error: 'Endpoint unavailable.' });
  } catch (error) {
    if (error instanceof RequestError) return json(res, error.status, { error: error.message });
    console.error('DaemonDungeon request failed', error);
    return json(res, 503, { error: 'Server link unavailable. Retry the request.' });
  }
});

server.listen(getServerPort());
