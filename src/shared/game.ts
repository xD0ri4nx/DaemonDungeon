const LEGACY_SIZE = 7;
const RUN_SIZE = 9;
const CIRCUIT_DISTANCE = 14;
export const MAX_HP = 100;
export const MAX_ACTIONS = 600;
const DAY_MS = 86_400_000;
const VECTORS = [[0, -1], [1, 0], [0, 1], [-1, 0]] as const;

export type Cell = { x: number; y: number };
export type Class = 'BREACH' | 'SHIELD' | 'SPIKE' | 'UTILITY';
export type Reward = { cr: number; mb: number };
export type Program = {
  id: string;
  name: string;
  type: Class;
  power?: number;
  guard?: number;
  heal?: number;
  cost?: Reward;
  effect?: 'interrupt' | 'charge' | 'pierce' | 'burn' | 'reflect' | 'siphon';
};

const effectText: Record<NonNullable<Program['effect']>, string> = {
  interrupt: 'Cancel an intent once per battle',
  charge: '+8 DMG to your next attack',
  pierce: 'Ignore enemy guard',
  burn: '5 burn DMG for 2 turns',
  reflect: 'Reflect blocked damage',
  siphon: 'Heal for half the hit',
};

export function describeProgram(program: Program, hit = program.power ?? 0): string {
  return [
    `${hit} DMG`, program.guard && `${program.guard} guard`, program.heal && `+${program.heal} HP`,
    program.effect && effectText[program.effect],
  ].filter(Boolean).join(' / ');
}

export const PROGRAMS: Program[] = [
  { id: 'keysplit', name: 'Keysplit', type: 'BREACH', power: 18 },
  { id: 'mirror', name: 'Mirror Stack', type: 'SHIELD', power: 14, guard: 5 },
  { id: 'needle', name: 'Needle Bus', type: 'SPIKE', power: 18 },
  { id: 'restore', name: 'Restore Point', type: 'UTILITY', power: 6, heal: 13 },
  { id: 'cutoff', name: 'Hard Cutoff', type: 'BREACH', power: 24, cost: { cr: 65, mb: 8 } },
  { id: 'buffer', name: 'Static Buffer', type: 'SHIELD', power: 18, guard: 8, cost: { cr: 60, mb: 10 } },
  { id: 'arc', name: 'Arc Driver', type: 'SPIKE', power: 25, cost: { cr: 75, mb: 9 } },
  { id: 'salvage', name: 'Salvage Loop', type: 'UTILITY', power: 10, heal: 17, cost: { cr: 80, mb: 12 } },
  { id: 'fuse', name: 'Fuse Breaker', type: 'BREACH', power: 14, effect: 'interrupt' },
  { id: 'feedback', name: 'Feedback Shell', type: 'SHIELD', power: 11, guard: 10, effect: 'reflect' },
  { id: 'fault', name: 'Fault Seeder', type: 'SPIKE', power: 13, effect: 'burn' },
  { id: 'bank', name: 'Pulse Bank', type: 'UTILITY', power: 10, effect: 'charge' },
  { id: 'saw', name: 'Glass Saw', type: 'BREACH', power: 23, effect: 'pierce', cost: { cr: 60, mb: 9 } },
  { id: 'siphon', name: 'Siphon Tap', type: 'SPIKE', power: 17, effect: 'siphon', cost: { cr: 65, mb: 9 } },
];
export const STARTER = PROGRAMS.slice(0, 4).map(({ id }) => id);
export const FREE_PROGRAMS = PROGRAMS.filter((program) => !program.cost).map(({ id }) => id);
export const MOVES = ['forward', 'back', 'left', 'right', 'strafeLeft', 'strafeRight', 'reverse'] as const;
export type Move = typeof MOVES[number];
export type Action = Move | 0 | 1 | 2 | 3 | 'disconnect' | 'disarm';
type Trap = { name: string; damage: number; reverse?: boolean };
export type Node =
  | { cell: Cell; kind: 'cache'; id: string }
  | { cell: Cell; kind: 'trap'; id: string; trap: Trap }
  | { cell: Cell; kind: 'sentinel' | 'core'; id: string; enemy: Enemy };
type Encounter = Extract<Node, { enemy: Enemy }>;
type Intent = { name: string; damage: number; guard?: number; heal?: number };
export type Enemy = {
  name: string; type: Exclude<Class, 'UTILITY'>; hp: number;
  intents: Intent[];
  chassis?: 'drone' | 'leech' | 'brute';
};
export type Floor = {
  date: string; day: number; sector: string; walls: boolean[][];
  entry: Cell; direction: number; nodes: Node[]; layout: 'CLASSIC' | 'SWITCHBACK' | 'LOOP ARRAY' | 'JUNCTIONS';
};
export type Fight = { id: string; hp: number; turn: number; guard: number; charge: number; burn: number; interrupted: boolean };
export type Run = {
  cell: Cell; direction: number; visited: string[]; resolved: string[];
  status: 'active' | 'extracted' | 'disconnected'; turns: number; hp: number;
  fight: Fight | null;
  reward: Reward; path: string[]; log: string[]; damage: number; enemyDamage: number;
};

const counters: Record<string, Class> = { BREACH: 'SHIELD', SHIELD: 'SPIKE', SPIKE: 'BREACH' };
const sentinels: Enemy[] = [
  { name: 'Latch Warden', type: 'SHIELD', hp: 51, intents: [{ name: 'LOCKDOWN', damage: 14 }, { name: 'FAULT CHECK', damage: 8 }] },
  { name: 'Arc Hound', type: 'SPIKE', hp: 54, intents: [{ name: 'SURGE', damage: 13 }, { name: 'BACKFEED', damage: 18 }] },
  { name: 'Null Sentry', type: 'BREACH', hp: 53, intents: [{ name: 'KEY DRAIN', damage: 11 }, { name: 'ROOT CUT', damage: 17 }] },
];
const cores: Enemy[] = [
  { name: 'Obsidian Core', type: 'BREACH', hp: 107, intents: [{ name: 'BLACKOUT', damage: 22 }, { name: 'MEMORY CUT', damage: 13 }, { name: 'PURGE', damage: 26 }] },
  { name: 'Palisade Core', type: 'SHIELD', hp: 116, intents: [{ name: 'DEADLOCK', damage: 18 }, { name: 'QUARANTINE', damage: 12 }, { name: 'PURGE', damage: 24 }] },
  { name: 'Cinder Core', type: 'SPIKE', hp: 110, intents: [{ name: 'THERMAL RUN', damage: 23 }, { name: 'DISCHARGE', damage: 15 }, { name: 'PURGE', damage: 25 }] },
];

const roamingSentinels: Enemy[] = [
  ...sentinels,
  { name: 'Prism Mite', type: 'SHIELD', hp: 51, chassis: 'drone', intents: [
    { name: 'FACET ARMOR', damage: 5, guard: 15 }, { name: 'REFRACT', damage: 13 },
  ] },
  { name: 'Splice Leech', type: 'BREACH', hp: 46, chassis: 'leech', intents: [
    { name: 'SELF PATCH', damage: 5, heal: 16 }, { name: 'SIPHON BITE', damage: 12 },
  ] },
  { name: 'Relay Brute', type: 'SPIKE', hp: 50, chassis: 'brute', intents: [
    { name: 'CHARGE BANK', damage: 0 }, { name: 'DROP HAMMER', damage: 25 },
  ] },
  { name: 'Scrap Mender', type: 'SPIKE', hp: 43, chassis: 'drone', intents: [
    { name: 'WELD', damage: 7, heal: 9, guard: 5 }, { name: 'CUTTING JET', damage: 16 },
  ] },
];
const roamingCores: Enemy[] = [
  ...cores,
  { name: 'Glasshouse Core', type: 'SHIELD', hp: 105, chassis: 'drone', intents: [
    { name: 'PRISM WALL', damage: 9, guard: 15 }, { name: 'SCATTERSHOT', damage: 21 }, { name: 'RECALIBRATE', damage: 8, heal: 13 },
  ] },
  { name: 'Maw Core', type: 'BREACH', hp: 109, chassis: 'leech', intents: [
    { name: 'RECONSTITUTE', damage: 9, heal: 16 }, { name: 'BUS BITE', damage: 20 }, { name: 'OVERLOAD', damage: 25 },
  ] },
];

const traps: Trap[] = [
  { name: 'Surge Plate', damage: 10 },
  { name: 'Phase Snare', damage: 5, reverse: true },
];

export const utcDate = () => new Date().toISOString().slice(0, 10);
export const cellKey = ({ x, y }: Cell) => `${x},${y}`;
export const isWall = (floor: Floor, x: number, y: number) => floor.walls[y]?.[x] ?? true;
export const programById = (id: string) => PROGRAMS.find((program) => program.id === id);
export const intent = (enemy: Enemy, turn: number) => enemy.intents[turn % enemy.intents.length];

export function multiplier(attack: Class, target: Class): number {
  if (counters[attack] === target) return 2;
  if (counters[target] === attack) return 0.5;
  return 1;
}

function randomFor(seedText: string) {
  let seed = 2166136261;
  for (const char of seedText) seed = Math.imul(seed ^ char.charCodeAt(0), 16777619);
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let value = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    value ^= value + Math.imul(value ^ (value >>> 7), 61 | value);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

function step({ x, y }: Cell, direction: number, distance = 1): Cell {
  const [dx, dy] = VECTORS[direction];
  return { x: x + dx * distance, y: y + dy * distance };
}

function shuffle<T>(values: T[], random: () => number) {
  for (let i = values.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [values[i], values[j]] = [values[j], values[i]];
  }
  return values;
}

function carve(size: number, entry: Cell, random: () => number) {
  const walls = Array.from({ length: size }, () => Array<boolean>(size).fill(true));
  function visit(cell: Cell) {
    walls[cell.y][cell.x] = false;
    for (const direction of shuffle([0, 1, 2, 3], random)) {
      const room = step(cell, direction, 2);
      if (room.x <= 0 || room.x >= size - 1 || room.y <= 0 || room.y >= size - 1) continue;
      if (!walls[room.y][room.x]) continue;
      const passage = step(cell, direction);
      walls[passage.y][passage.x] = false;
      visit(room);
    }
  }
  visit(entry);
  return walls;
}

function explore(walls: boolean[][], entry: Cell, blocked?: Cell) {
  const reachable = [entry];
  const parent = new Map<string, Cell | null>([[cellKey(entry), null]]);
  const distance = new Map([[cellKey(entry), 0]]);
  for (const cell of reachable) {
    for (let direction = 0; direction < 4; direction++) {
      const next = step(cell, direction);
      const key = cellKey(next);
      if (walls[next.y]?.[next.x] !== false || parent.has(key) || (blocked && key === cellKey(blocked))) continue;
      parent.set(key, cell);
      distance.set(key, distance.get(cellKey(cell))! + 1);
      reachable.push(next);
    }
  }
  return { reachable, parent, distance };
}

function routeTo(survey: ReturnType<typeof explore>, target: Cell) {
  const route: Cell[] = [];
  for (let cell: Cell | null = target; cell; cell = survey.parent.get(cellKey(cell)) ?? null) route.unshift(cell);
  return route;
}

function directionFrom(entry: Cell, next: Cell) {
  return VECTORS.findIndex((_, index) => cellKey(step(entry, index)) === cellKey(next));
}

function classicFloor(date: string): Floor {
  const random = randomFor(date);
  const corners = [{ x: 1, y: 1 }, { x: 5, y: 1 }, { x: 1, y: 5 }, { x: 5, y: 5 }];
  const entry = corners[Math.floor(random() * corners.length)];
  let walls: boolean[][];
  let route: Cell[];
  let side: Cell[];
  do {
    walls = carve(LEGACY_SIZE, entry, random);
    const survey = explore(walls, entry);
    route = routeTo(survey, survey.reachable[survey.reachable.length - 1]);
    const routeKeys = new Set(route.map(cellKey));
    side = survey.reachable.filter((cell) => !routeKeys.has(cellKey(cell)));
  } while (route.length < 9 || side.length < 2);

  const distance = route.length - 1;
  const nodes: Node[] = shuffle([...sentinels], random).map((enemy, index) => ({
    cell: route[Math.round(distance * (index + 1) / 4)], kind: 'sentinel', id: `sentinel-${index}`, enemy,
  }));
  const caches = shuffle(side, random).slice(0, 2 + Math.floor(random() * 2));
  nodes.push(...caches.map((cell, index): Node => ({ cell, kind: 'cache', id: `cache-${index}` })));
  nodes.push({ cell: route[distance], kind: 'core', id: 'core', enemy: cores[Math.floor(random() * cores.length)] });
  const day = Math.max(1, Math.round((Date.parse(date) - Date.parse('2026-12-01')) / DAY_MS) + 1);
  const sector = `${['SABLE', 'TESSERA', 'VANTA', 'MORROW'][Math.floor(random() * 4)]}-${String(Math.floor(random() * 100)).padStart(2, '0')}`;
  return { date, day, sector, walls, entry, direction: directionFrom(entry, route[1]), nodes, layout: 'CLASSIC' };
}

function openShortcuts(walls: boolean[][], random: () => number, layout: Floor['layout']) {
  if (layout === 'SWITCHBACK') return;
  const candidates: Cell[] = [];
  for (let y = 2; y < RUN_SIZE - 2; y++) {
    for (let x = 2; x < RUN_SIZE - 2; x++) {
      if (!walls[y][x]) continue;
      const connects = (!walls[y][x - 1] && !walls[y][x + 1]) || (!walls[y - 1][x] && !walls[y + 1][x]);
      const opensRoom = (!walls[y][x - 1] || !walls[y][x + 1]) && (!walls[y - 1][x] || !walls[y + 1][x]);
      if (layout === 'LOOP ARRAY' ? connects : opensRoom) candidates.push({ x, y });
    }
  }
  for (const { x, y } of shuffle(candidates, random).slice(0, layout === 'LOOP ARRAY' ? 3 : 6)) walls[y][x] = false;
}

export function generateFloor(date: string, seed?: string): Floor {
  const daily = classicFloor(date);
  if (!seed) return daily;

  const random = randomFor(`${date}/${seed}`);
  const layouts = ['SWITCHBACK', 'LOOP ARRAY', 'JUNCTIONS'] as const;
  let layout: Floor['layout'] = layouts[Math.floor(random() * layouts.length)];
  let walls: boolean[][] = [];
  let route: Cell[] = [];
  let side: Cell[] = [];
  const corners = [{ x: 1, y: 1 }, { x: 7, y: 1 }, { x: 1, y: 7 }, { x: 7, y: 7 }];
  const entry = corners[Math.floor(random() * corners.length)];
  for (let attempt = 0; ; attempt++) {
    walls = carve(RUN_SIZE, entry, random);
    // Keep a branching maze as a fallback if the extra openings shorten all candidate routes.
    if (attempt === 32) layout = 'SWITCHBACK';
    openShortcuts(walls, random, layout);
    const survey = explore(walls, entry);
    const exits = survey.reachable.filter((cell) => survey.distance.get(cellKey(cell)) === CIRCUIT_DISTANCE);
    const exit = exits[Math.floor(random() * exits.length)];
    if (!exit) continue;
    route = routeTo(survey, exit);
    const routeKeys = new Set(route.map(cellKey));
    side = explore(walls, entry, exit).reachable.filter((cell) => !routeKeys.has(cellKey(cell)));
    if (side.length >= 4) break;
  }

  const enemies = shuffle([...roamingSentinels], random).slice(0, 3);
  const nodePositions = [3, 7, 11];
  const nodes: Node[] = enemies.map((enemy, index) => ({
    cell: route[nodePositions[index]], kind: 'sentinel', id: `sentinel-${index}`, enemy,
  }));
  const options = shuffle(side, random);
  const cacheCount = random() < 0.5 ? 2 : 3;
  nodes.push(...options.slice(0, cacheCount).map((cell, index): Node => ({ cell, kind: 'cache', id: `cache-${index}` })));
  const hazards = shuffle([...traps], random);
  nodes.push(
    { cell: route[[5, 9, 12][Math.floor(random() * 3)]], kind: 'trap', id: 'trap-0', trap: hazards[0] },
    { cell: options[cacheCount], kind: 'trap', id: 'trap-1', trap: hazards[1] },
    { cell: route[CIRCUIT_DISTANCE], kind: 'core', id: 'core', enemy: roamingCores[Math.floor(random() * roamingCores.length)] },
  );
  return { ...daily, layout, walls, entry, direction: directionFrom(entry, route[1]), nodes };
}

export const dayLabel = (day: number) => String(day).padStart(3, '0');

export function startRun(floor: Floor): Run {
  return {
    cell: floor.entry, direction: floor.direction, hp: MAX_HP, turns: 0,
    visited: [cellKey(floor.entry)], resolved: [], status: 'active', fight: null,
    reward: { cr: 0, mb: 0 }, path: ['S'], log: ['Entry port established.', 'Locate the extraction gate.'],
    damage: 0, enemyDamage: 0,
  };
}

export function nodeReward(kind: Node['kind']): Reward {
  if (kind === 'trap') return { cr: 0, mb: 0 };
  if (kind === 'cache') return { cr: 10, mb: 3 };
  if (kind === 'core') return { cr: 35, mb: 6 };
  return { cr: 15, mb: 2 };
}

function resolve(run: Run, node: Node, marker: string) {
  const reward = nodeReward(node.kind);
  return {
    ...run,
    resolved: [...run.resolved, node.id],
    reward: { cr: run.reward.cr + reward.cr, mb: run.reward.mb + reward.mb },
    path: [...run.path, marker],
  };
}

export function facingTrap(floor: Floor, run: Run) {
  const key = cellKey(step(run.cell, run.direction));
  return floor.nodes.find((node) => node.kind === 'trap' && cellKey(node.cell) === key && !run.resolved.includes(node.id));
}

export function previewHit(program: Program, enemy: Enemy, fight: Fight) {
  const damage = Math.floor((program.power ?? 0) * multiplier(program.type, enemy.type)) + fight.charge;
  return Math.max(0, damage - (program.effect === 'pierce' ? 0 : fight.guard));
}

function exchange(run: Run, fight: Fight, node: Encounter, program: Program): Run {
  const enemy = node.enemy;
  const hit = Math.min(fight.hp, previewHit(program, enemy, fight));
  const burn = fight.burn ? Math.min(fight.hp - hit, 5) : 0;
  const heal = (program.heal ?? 0) + (program.effect === 'siphon' ? Math.floor(hit / 2) : 0);
  const healed = Math.min(MAX_HP, run.hp + heal) - run.hp;
  const hp = run.hp + healed;
  const enemyHP = fight.hp - hit - burn;
  const next = intent(enemy, fight.turn);
  const cancelled = enemyHP > 0 && program.effect === 'interrupt' && !fight.interrupted;
  const retaliates = enemyHP > 0 && !cancelled;
  const blocked = retaliates ? Math.min(next.damage, program.guard ?? 0) : 0;
  const damage = retaliates ? Math.min(hp, next.damage - blocked) : 0;
  const reflected = program.effect === 'reflect' ? Math.min(enemyHP, blocked) : 0;
  const repaired = retaliates && enemyHP > reflected ? Math.min(enemy.hp - enemyHP + reflected, next.heal ?? 0) : 0;
  const enemyDamage = hit + burn + reflected;
  const attack = `P1 ${program.name.toUpperCase()} // -${hit} HP${burn ? ` / BURN -${burn}` : ''}${healed ? ` / +${healed} HP P1` : ''}`;
  if (hp > damage && enemyHP === reflected) {
    return {
      ...resolve(run, node, node.kind === 'core' ? 'CORE' : 'X'),
      fight: null, hp: hp - damage, turns: run.turns + 1, damage, enemyDamage,
      status: node.kind === 'core' ? 'extracted' : 'active',
      log: [attack, reflected ? `REFLECT -${reflected} HP // Daemon offline.`
        : node.kind === 'core' ? 'Core offline. Extraction verified.' : 'Sentinel offline. Node secured.'],
    };
  }
  const ended = hp === damage;
  const response = cancelled ? `CPU ${next.name} // INTERRUPTED` : [
    `CPU ${next.name} // -${damage} HP`, reflected ? `REFLECT -${reflected}` : '',
    repaired ? `CPU +${repaired} HP` : '', next.guard ? `CPU +${next.guard} GUARD` : '',
  ].filter(Boolean).join(' / ');
  return {
    ...run, turns: run.turns + 1, hp: hp - damage, damage, enemyDamage,
    fight: ended ? null : {
      ...fight, hp: enemyHP - reflected + repaired, turn: fight.turn + 1,
      guard: retaliates ? next.guard ?? 0 : 0,
      burn: program.effect === 'burn' ? 2 : Math.max(0, fight.burn - 1),
      charge: program.effect === 'charge' ? 8 : 0,
      interrupted: fight.interrupted || cancelled,
    },
    status: ended ? 'disconnected' : 'active',
    log: [attack, response],
  };
}

export function applyAction(floor: Floor, deck: string[], run: Run, action: Action): Run {
  if (run.status !== 'active') return run;
  if (action === 'disconnect') return { ...run, status: 'disconnected', fight: null, log: ['Operator disconnected.'] };
  if (run.fight) {
    if (typeof action !== 'number') return run;
    const program = programById(deck[action]);
    const node = floor.nodes.find(({ id }) => id === run.fight?.id);
    return program && node && 'enemy' in node ? exchange(run, run.fight, node, program) : run;
  }
  if (typeof action === 'number') return run;
  if (action === 'disarm') {
    const node = facingTrap(floor, run);
    return node && node.kind === 'trap' ? {
      ...resolve(run, node, 'D'), turns: run.turns + 1, damage: 0, enemyDamage: 0,
      log: [`${node.trap.name} disarmed.`],
    } : run;
  }
  if (action === 'left' || action === 'right' || action === 'reverse') {
    const angle = action === 'right' ? 1 : action === 'reverse' ? 2 : 3;
    return { ...run, direction: (run.direction + angle) % 4 };
  }
  const offset = { forward: 0, strafeRight: 1, back: 2, strafeLeft: 3 }[action];
  const cell = step(run.cell, (run.direction + offset) % 4);
  if (isWall(floor, cell.x, cell.y)) return run;
  const key = cellKey(cell);
  const next = {
    ...run, cell, turns: run.turns + 1, damage: 0, enemyDamage: 0,
    visited: run.visited.includes(key) ? run.visited : [...run.visited, key],
  };
  const node = floor.nodes.find((item) => cellKey(item.cell) === key && !run.resolved.includes(item.id));
  if (!node) return next;
  if ('enemy' in node) {
    const locked = node.kind === 'core' && floor.nodes.some((item) => item.kind === 'sentinel' && !run.resolved.includes(item.id));
    if (locked) return { ...run, turns: next.turns, log: ['Gate sealed. Clear all three Sentinels.'] };
    return {
      ...next, fight: { id: node.id, hp: node.enemy.hp, turn: 0, guard: 0, burn: 0, charge: 0, interrupted: false },
      log: [`${node.enemy.name} acquired.`],
    };
  }
  if (node.kind === 'trap') {
    const damage = Math.min(run.hp, node.trap.damage);
    const hp = run.hp - damage;
    return {
      ...resolve(next, node, '!'), hp, damage, status: hp ? 'active' : 'disconnected',
      direction: node.trap.reverse ? (run.direction + 2) % 4 : run.direction,
      log: [`${node.trap.name} triggered // -${damage} HP`, ...(node.trap.reverse ? ['Orientation reversed.'] : [])],
    };
  }
  const hp = Math.min(MAX_HP, run.hp + 16);
  return {
    ...resolve(next, node, '+'), hp,
    log: [`Data Cache secured // +10 CR / +3 MB`, `Integrity restored // +${hp - run.hp} HP`],
  };
}

export function replay(floor: Floor, deck: string[], actions: Action[]): Run | null {
  if (actions.length === 0 || actions.length > MAX_ACTIONS) return null;
  let run = startRun(floor);
  for (const action of actions) {
    const next = applyAction(floor, deck, run, action);
    if (next === run) return null;
    run = next;
  }
  return run.status === 'active' ? null : run;
}
