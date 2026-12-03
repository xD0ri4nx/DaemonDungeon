import { isWall, type Enemy, type Floor, type Node, type Run } from '../shared/game';

export const WIDTH = 200;
export const HEIGHT = 120;
const HORIZON = 60;
const TEXTURE = 32;
const FOV = 0.76;
export type Camera = { x: number; y: number; angle: number };

export function cameraOf(run: Run): Camera {
  return { x: run.cell.x + 0.5, y: run.cell.y + 0.5, angle: (run.direction - 1) * Math.PI / 2 };
}

export function interpolate(from: Camera, to: Camera, progress: number): Camera {
  const ratio = progress * progress * (3 - 2 * progress);
  const angle = ((to.angle - from.angle + 3 * Math.PI) % (2 * Math.PI)) - Math.PI;
  return { x: from.x + (to.x - from.x) * ratio, y: from.y + (to.y - from.y) * ratio, angle: from.angle + angle * ratio };
}

function bake(size: number, draw: (ctx: CanvasRenderingContext2D) => void) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  draw(ctx);
  return canvas;
}

function texture(kind: 'rack' | 'firewall' | 'circuit') {
  return bake(TEXTURE, (ctx) => {
    const red = kind === 'firewall';
    const fill = (color: string, x: number, y: number, w: number, h: number) => {
      ctx.fillStyle = color;
      ctx.fillRect(x, y, w, h);
    };
    fill(red ? '#35120b' : '#392608', 0, 0, 32, 32);
    fill(red ? '#75301a' : '#795018', 0, 0, 32, 1);
    fill('#110b05', 31, 0, 1, 32);
    fill('#100b05', 0, 30, 32, 2);
    fill(red ? '#4d170d' : '#513408', 2, 3, 28, 26);
    for (let y = 5; y < 28; y += 6) {
      fill('#130d06', 4, y, 24, 5);
      fill(red ? '#b84224' : '#9a6522', 4, y, 24, 1);
      fill(red ? '#fe5934' : '#ec9c2c', 6, y + 2, 2, 1);
      fill(red ? '#8b2115' : '#bc7c22', 10, y + 2, 1, 1);
      if (kind === 'circuit') {
        fill('#bb7820', 13, y + 3, 13, 1);
        fill('#9c5912', 21, y, 1, 5);
      } else {
        for (let x = 16; x < 27; x += 2) fill('#483018', x, y + 2, 1, 2);
      }
    }
    fill(red ? '#8d2a19' : '#b17525', 1, 4, 1, 24);
  });
}

function daemon(enemy: Enemy, core: boolean) {
  return bake(64, (ctx) => {
    const light = enemy.type === 'SPIKE' ? '#fa7748' : enemy.type === 'SHIELD' ? '#ffb058' : '#ff6144';
    const block = (color: string, x: number, y: number, w: number, h: number) => {
      ctx.fillStyle = color;
      ctx.fillRect(x, y, w, h);
    };
    const poly = (color: string, points: [number, number][]) => {
      ctx.fillStyle = color;
      ctx.beginPath();
      points.forEach(([x, y], i) => i ? ctx.lineTo(x, y) : ctx.moveTo(x, y));
      ctx.closePath();
      ctx.fill();
    };
    if (enemy.chassis === 'drone') {
      poly('#462113', [[2, 13], [14, 16], [27, 24], [37, 24], [50, 16], [62, 13], [55, 33], [37, 47], [27, 47], [9, 33]]);
      poly('#a35c2e', [[4, 17], [17, 20], [30, 30], [34, 30], [47, 20], [60, 17], [54, 29], [40, 35], [24, 35], [10, 29]]);
      poly('#2a160c', [[32, 13], [45, 28], [41, 43], [32, 55], [23, 43], [19, 28]]);
      block(light, 27, 29, 10, core ? 8 : 5);
      block('#ffd185', 30, 30, 4, 3);
      block(light, 10, 23, 5, 2);
      block(light, 49, 23, 5, 2);
      return;
    }
    if (enemy.chassis === 'leech') {
      for (let x = 14; x < 56; x += 9) {
        const shift = x % 4;
        poly('#813a21', [[x - 4, 28], [x + 5, 28], [x + 2, 47 + shift], [x - 5, 58], [x - 7, 56], [x - 3, 43]]);
      }
      poly('#78321f', [[11, 24], [19, 11], [39, 8], [53, 19], [55, 34], [39, 43], [21, 40]]);
      poly('#26130e', [[19, 24], [25, 16], [39, 15], [47, 22], [45, 34], [24, 35]]);
      for (let x = 24; x <= 40; x += 8) block(light, x, 22, 5, 4);
      block('#ff9a4f', 24, 32, 20, core ? 5 : 2);
      return;
    }
    if (enemy.chassis === 'brute') {
      poly('#462315', [[2, 21], [13, 12], [51, 12], [62, 21], [59, 45], [45, 54], [19, 54], [5, 45]]);
      block('#8d4827', 7, 22, 13, 24);
      block('#8d4827', 44, 22, 13, 24);
      block('#a86236', 21, 13, 22, 23);
      block('#25130e', 24, 18, 16, 29);
      block(light, 26, 22, 12, 4);
      block(light, 27, 39, 10, 4);
      return;
    }
    poly('#100a08', [[2, 19], [13, 15], [20, 7], [44, 7], [50, 15], [62, 19], [62, 37], [52, 45], [45, 54], [19, 54], [12, 45], [2, 37]]);
    poly('#78321f', [[4, 20], [19, 15], [24, 10], [40, 10], [45, 15], [60, 20], [60, 34], [46, 43], [18, 43], [4, 34]]);
    poly('#492419', [[4, 27], [20, 23], [44, 23], [60, 27], [60, 36], [45, 48], [19, 48], [4, 36]]);
    poly('#b96337', [[17, 18], [23, 12], [41, 12], [47, 18], [42, 25], [22, 25]]);
    poly('#2a1610', [[17, 21], [23, 18], [41, 18], [47, 21], [44, 40], [38, 49], [26, 49], [20, 40]]);
    block(light, 22, 27, 8, 3);
    block(light, 34, 27, 8, 3);
    block('#ffb666', 24, 27, 4, 1);
    block('#ffb666', 36, 27, 4, 1);
    block('#883120', 29, 34, 6, 8);
    block('#f16535', 28, 40, 8, 2);
    block('#a74d29', 5, 23, 10, 2);
    block('#a74d29', 49, 23, 10, 2);
    block(light, 8, 31, 4, 2);
    block(light, 52, 31, 4, 2);
    if (core) {
      poly('#92432b', [[12, 20], [9, 3], [16, 5], [25, 16]]);
      poly('#92432b', [[52, 20], [55, 3], [48, 5], [39, 16]]);
      block(light, 29, 13, 6, 5);
      block('#ffd185', 31, 14, 2, 2);
    }
  });
}

function beacon(kind: Node['kind']) {
  return bake(32, (ctx) => {
    if (kind === 'trap') {
      ctx.fillStyle = '#35180e';
      ctx.fillRect(2, 19, 28, 12);
      ctx.strokeStyle = '#ffcb51';
      ctx.strokeRect(2.5, 19.5, 27, 11);
      ctx.fillStyle = '#ffad30';
      for (let x = 6; x < 27; x += 5) ctx.fillRect(x, 22, 2, 6);
      return;
    }
    const color = kind === 'cache' ? '#00e5ff' : kind === 'core' ? '#39ff14' : '#ff6045';
    ctx.fillStyle = '#150f08';
    ctx.fillRect(6, 9, 20, 17);
    ctx.strokeStyle = color;
    ctx.strokeRect(7.5, 10.5, 17, 14);
    ctx.fillStyle = color;
    ctx.fillRect(12, 16, 8, 2);
    ctx.fillRect(15, 13, 2, 8);
  });
}

let art: { walls: HTMLCanvasElement[]; nodes: Record<Node['kind'], HTMLCanvasElement>; enemies: Map<string, HTMLCanvasElement> } | undefined;

export function drawView(ctx: CanvasRenderingContext2D, floor: Floor, run: Run, camera: Camera) {
  art ??= {
    walls: [texture('rack'), texture('circuit'), texture('firewall')],
    nodes: { cache: beacon('cache'), core: beacon('core'), sentinel: beacon('sentinel'), trap: beacon('trap') },
    enemies: new Map(),
  };
  ctx.imageSmoothingEnabled = false;
  const directionX = Math.cos(camera.angle);
  const directionY = Math.sin(camera.angle);
  const planeX = -directionY * FOV;
  const planeY = directionX * FOV;
  ctx.fillStyle = '#0e0a06';
  ctx.fillRect(0, 0, WIDTH, HEIGHT);
  for (let y = 1; y < HORIZON; y++) {
    const depth = HORIZON / y;
    const glow = Math.round(10 + 16 * y / HORIZON);
    const seam = Math.floor(depth * 16) % 16 === 0;
    ctx.fillStyle = `rgb(${glow + (seam ? 7 : 0)} ${Math.round(glow * 0.65)} 8)`;
    ctx.fillRect(0, HORIZON + y, WIDTH, 1);
    ctx.fillStyle = `rgb(${glow} ${Math.round(glow * 0.68)} 8)`;
    ctx.fillRect(0, HORIZON - y, WIDTH, 1);
    if (seam) continue;
    for (let x = 0; x < WIDTH; x++) {
      const across = (2 * x / WIDTH - 1) * depth;
      const wx = camera.x + depth * directionX + planeX * across;
      const wy = camera.y + depth * directionY + planeY * across;
      const line = Math.min(wx - Math.floor(wx), wy - Math.floor(wy));
      if (line > 0.028) continue;
      ctx.fillStyle = '#4d321330';
      ctx.fillRect(x, HORIZON + y, 1, 1);
      ctx.fillRect(x, HORIZON - y, 1, 1);
    }
  }

  const depths: number[] = [];
  for (let column = 0; column < WIDTH; column++) {
    const planeOffset = 2 * column / WIDTH - 1;
    const dx = directionX + planeX * planeOffset;
    const dy = directionY + planeY * planeOffset;
    let x = Math.floor(camera.x);
    let y = Math.floor(camera.y);
    const stepX = dx < 0 ? -1 : 1;
    const stepY = dy < 0 ? -1 : 1;
    const strideX = Math.abs(1 / dx);
    const strideY = Math.abs(1 / dy);
    let sideX = (dx < 0 ? camera.x - x : x + 1 - camera.x) * strideX;
    let sideY = (dy < 0 ? camera.y - y : y + 1 - camera.y) * strideY;
    let distance = 0;
    let offset = 0;
    let shade = 0;
    do {
      if (sideX < sideY) {
        distance = sideX;
        sideX += strideX;
        x += stepX;
        offset = camera.y + distance * dy;
        shade = 0.12;
      } else {
        distance = sideY;
        sideY += strideY;
        y += stepY;
        offset = camera.x + distance * dx;
        shade = 0;
      }
    } while (!isWall(floor, x, y));
    depths[column] = distance;
    const height = Math.round(HEIGHT / Math.max(distance, 0.08));
    const top = Math.floor(HORIZON - height / 2);
    const tx = Math.floor((offset - Math.floor(offset)) * TEXTURE);
    const hostile = floor.nodes.some((node) =>
      node.kind === 'core' && Math.abs(node.cell.x - x) + Math.abs(node.cell.y - y) === 1,
    );
    const tile = art.walls[hostile ? 2 : (x + y * 4) % 2];
    ctx.drawImage(tile, tx, 0, 1, TEXTURE, column, top, 1, height);
    ctx.fillStyle = `rgba(4, 2, 0, ${Math.min(0.92, shade + distance * 0.15)})`;
    ctx.fillRect(column, top, 1, height);
  }

  const objects = floor.nodes.filter((node) => !run.resolved.includes(node.id)).map((node) => {
    const x = node.cell.x + 0.5 - camera.x;
    const y = node.cell.y + 0.5 - camera.y;
    return { node, depth: x * directionX + y * directionY, side: x * -directionY + y * directionX };
  });
  for (const { node, depth, side } of objects.sort((a, b) => b.depth - a.depth)) {
    if (depth < 0.3 || run.fight?.id === node.id) continue;
    const size = Math.min(42, Math.round(28 / depth));
    const left = Math.round(WIDTH / 2 * (1 + side / (depth * FOV)) - size / 2);
    const top = Math.round(HORIZON + 12 / depth - size / 2);
    for (let sx = 0; sx < size; sx++) {
      const column = left + sx;
      if (column < 0 || column >= WIDTH || depth >= depths[column]) continue;
      ctx.drawImage(art.nodes[node.kind], Math.floor(sx * 32 / size), 0, 1, 32, column, top, 1, size);
    }
  }

  const encounter = run.fight && floor.nodes.find((node) => node.id === run.fight?.id);
  if (encounter && 'enemy' in encounter) {
    const enemy = encounter.enemy;
    const core = encounter.kind === 'core';
    let sprite = art.enemies.get(enemy.name);
    if (!sprite) {
      sprite = daemon(enemy, core);
      art.enemies.set(enemy.name, sprite);
    }
    const size = core ? 114 : 98;
    ctx.fillStyle = '#290d0b38';
    ctx.fillRect(0, 0, WIDTH, HEIGHT);
    ctx.drawImage(sprite, Math.round((WIDTH - size) / 2), 10, size, size);
  }
}
