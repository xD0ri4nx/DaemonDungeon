import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { emptyTelemetry, equipProgram, guest, newProfile, streak, type Briefing, type Operator, type Profile, type Report, type RequestBody, type Telemetry, type Ticket } from '../shared/api';
import { MAX_ACTIONS, MAX_HP, PROGRAMS, applyAction, cellKey, dayLabel, describeProgram, facingTrap, generateFloor, intent, multiplier, previewHit, programById, startRun, utcDate, type Action, type Floor, type Move, type Run } from '../shared/game';
import { HEIGHT, WIDTH, cameraOf, drawView, interpolate, type Camera } from './raycaster';
import './style.css';

const local = import.meta.env.DEV;
const motionDuration = 150;
const doors = ['N', 'E', 'S', 'W'];
const arrows = ['^', '>', 'v', '<'];
const padding = (number: number) => String(number).padStart(2, '0');

async function api<T>(path: string, command?: RequestBody): Promise<T> {
  const response = await fetch(`/api/${path}`, command ? {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(command),
  } : undefined);
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || 'Server link unavailable.');
  return result as T;
}

function OperatorTag({ operator }: { operator: Operator }) {
  const [failedUrl, setFailedUrl] = useState<string>();
  const { avatarUrl, username } = operator;
  return <span className="operator">
    <span className="avatar" aria-hidden="true">
      {avatarUrl && failedUrl !== avatarUrl
        ? <img src={avatarUrl} alt="" onError={() => setFailedUrl(avatarUrl)} />
        : <span>[+]</span>}
    </span>
    <span>{username === guest.username ? username : `u/${username}`}</span>
  </span>;
}

function Crowd({ telemetry }: { telemetry: Telemetry }) {
  const rate = telemetry.players ? Math.round(100 * telemetry.clears / telemetry.players) : 0;
  return <section className="crowd" aria-label="Daily leaderboard">
    <div className="panel-title"><span>DAILY LEADERBOARD</span><span className="live">LIVE</span></div>
    <div className="telemetry"><strong>{rate}%</strong><span>CLEAR RATE<br />{telemetry.players} {telemetry.players === 1 ? 'OPERATOR' : 'OPERATORS'}</span></div>
    {telemetry.leaders.length ? <ol className="standings">{telemetry.leaders.map((row, i) =>
      <li key={i}><span>{padding(i + 1)}</span><OperatorTag operator={row} /><span>{row.turns}T / {row.hp}HP</span></li>,
    )}</ol> : <p className="empty">Awaiting first extraction.</p>}
  </section>;
}

type Motion = { from: Camera; at: number };

function Viewport({ floor, run, motion, effects, children }: {
  floor: Floor; run: Run; motion?: Motion; effects: boolean; children?: ReactNode;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const ctx = canvas.current?.getContext('2d');
    if (!ctx) return;
    const target = cameraOf(run);
    let frame = 0;
    function draw(now: number) {
      const elapsed = motion ? Math.min(1, Math.max(0, (now - motion.at) / motionDuration)) : 1;
      drawView(ctx!, floor, run, motion ? interpolate(motion.from, target, elapsed) : target);
      if (elapsed < 1) frame = requestAnimationFrame(draw);
    }
    draw(performance.now());
    return () => cancelAnimationFrame(frame);
  }, [floor, run, motion]);
  useEffect(() => {
    if (!effects || !run.damage || !run.fight || motion) return;
    const shake = canvas.current?.animate([
      { transform: 'translateX(0)' }, { transform: 'translateX(-2px)' },
      { transform: 'translateX(2px)' }, { transform: 'translateX(0)' },
    ], { duration: 130 });
    return () => shake?.cancel();
  }, [effects, run, motion]);

  return <div className={`viewport ${effects ? 'crt' : ''}`}>
    <canvas ref={canvas} width={WIDTH} height={HEIGHT} aria-label="First-person view of the server floor" />
    {effects && Boolean(run.damage) && run.fight && <div key={run.turns} className="hit-flash" aria-hidden="true" />}
    {children}
  </div>;
}

function Radar({ floor, run }: { floor: Floor; run: Run }) {
  const cells = floor.walls.flatMap((row, y) => row.map((wall, x) => {
    const key = cellKey({ x, y });
    const node = floor.nodes.find((item) => cellKey(item.cell) === key && !run.resolved.includes(item.id));
    if (key === cellKey(run.cell)) return <i className="you" key={key}>{arrows[run.direction]}</i>;
    if (node) return <i className={node.kind} key={key}>{node.kind === 'cache' ? '+' : node.kind === 'core' ? 'G' : node.kind === 'trap' ? '!' : 'X'}</i>;
    return <i key={key} className={run.visited.includes(key) ? 'visited' : wall ? 'wall' : undefined} />;
  }));
  return <div className="radar" aria-label={`Mini-radar. Facing ${doors[run.direction]}. X Sentinel. Plus Data Cache. G Extraction Gate. Exclamation mark trap.`}>
    <b>RADAR</b><div style={{ gridTemplateColumns: `repeat(${floor.walls.length}, 1fr)` }} aria-hidden="true">{cells}</div>
  </div>;
}

function Health({ name, hp, max, damage, enemy = false }: { name: string; hp: number; max: number; damage: number; enemy?: boolean }) {
  return <div className={`health ${enemy ? 'hostile' : ''}`}>
    <span>{name}</span>
    <strong>{hp}<small>/{max}</small>{damage > 0 && <em> -{damage}</em>}</strong>
    <progress aria-label={`${name} HP`} max={max} value={hp} />
  </div>;
}

const controls: { move: Move; icon: string; name: string; key: string }[] = [
  { move: 'left', icon: '<', name: 'Turn left', key: 'A' },
  { move: 'forward', icon: '^', name: 'Forward', key: 'W' },
  { move: 'right', icon: '>', name: 'Turn right', key: 'D' },
  { move: 'strafeLeft', icon: '<|', name: 'Strafe left', key: 'Q' },
  { move: 'back', icon: 'v', name: 'Back', key: 'S' },
  { move: 'strafeRight', icon: '|>', name: 'Strafe right', key: 'E' },
  { move: 'reverse', icon: '180', name: 'Quick-turn', key: 'R' },
];
const keyboard = new Map<string, Move | 'disarm'>(controls.map(({ key, move }) => [key.toLowerCase(), move]));
keyboard.set('arrowup', 'forward');
keyboard.set('arrowdown', 'back');
keyboard.set('arrowleft', 'left');
keyboard.set('arrowright', 'right');
keyboard.set('t', 'disarm');

type Session = { ticket?: Ticket; deck: string[]; floor: Floor };
type Outcome = { run: Run; actions: Action[]; session: Session };

function Game({ floor, session, effects, onFinish }: {
  floor: Floor; session: Session; effects: boolean; onFinish: (outcome: Outcome) => void;
}) {
  const [render, setRender] = useState(() => startRun(floor));
  const [motion, setMotion] = useState<Motion>();
  const [locked, setLocked] = useState(false);
  const [speed, setSpeed] = useState(1);
  const [notice, setNotice] = useState('');
  const run = useRef(render);
  const actions = useRef<Action[]>([]);
  const busy = useRef<{ since: number; movement: boolean; queued?: Move | 'disarm' } | undefined>(undefined);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  function act(action: Action) {
    if (run.current.status !== 'active') return;
    const pending = busy.current;
    if (pending && action !== 'disconnect') {
      if (pending.movement && typeof action === 'string' && performance.now() - pending.since >= motionDuration / 2) {
        pending.queued = action;
      }
      return;
    }
    if (actions.current.length === MAX_ACTIONS - 1) action = 'disconnect';
    const before = run.current;
    const next = applyAction(floor, session.deck, before, action);
    if (next === before) {
      if (!before.fight && typeof action === 'string') setNotice(action === 'disarm' ? 'No trap ahead.' : 'Route blocked.');
      return;
    }
    actions.current.push(action);
    run.current = next;
    setNotice('');
    if (next.status !== 'active') {
      clearTimeout(timer.current);
      onFinish({ run: next, actions: actions.current, session });
      return;
    }
    const movement = typeof action === 'string';
    const since = performance.now();
    busy.current = { movement, since };
    setLocked(true);
    setMotion(movement ? { from: cameraOf(before), at: since } : undefined);
    // Keep combat controls out of the dock until the camera arrives at the node.
    setRender(movement && next.fight ? { ...next, fight: null } : next);
    timer.current = setTimeout(() => {
      const queued = busy.current?.queued;
      busy.current = undefined;
      setLocked(false);
      setMotion(undefined);
      setRender(next);
      if (queued) act(queued);
    }, movement ? motionDuration : 440 / speed);
  }

  const keyboardAction = useRef(act);
  keyboardAction.current = act;
  useEffect(() => {
    function keydown(event: KeyboardEvent) {
      if (event.altKey || event.ctrlKey || event.metaKey || event.repeat) return;
      const key = event.key.toLowerCase();
      const action = /^[1-4]$/.test(key) ? (Number(key) - 1) as Action : keyboard.get(key);
      if (action === undefined) return;
      event.preventDefault();
      keyboardAction.current(action);
    }
    window.addEventListener('keydown', keydown);
    return () => {
      window.removeEventListener('keydown', keydown);
      clearTimeout(timer.current);
    };
  }, []);

  const fight = render.fight;
  const node = floor.nodes.find(({ id }) => id === fight?.id);
  const enemy = node && 'enemy' in node ? node.enemy : undefined;
  const hazard = !fight ? facingTrap(floor, render) : undefined;
  const trap = hazard?.kind === 'trap' ? hazard.trap : undefined;
  const next = enemy && fight ? intent(enemy, fight.turn) : undefined;
  return <>
    <div className="statusline"><span>{session.ticket ? 'OFFICIAL' : 'PRACTICE'} / {floor.layout}</span><span>TURN {padding(render.turns)} / FACING {doors[render.direction]}</span></div>
    <div className="combat-hud">
      <Health name="P1 / OPERATOR" hp={render.hp} max={MAX_HP} damage={render.damage} />
      {enemy && fight ? <Health name={`CPU / ${enemy.name.toUpperCase()}`} hp={fight.hp} max={enemy.hp} damage={render.enemyDamage} enemy />
        : <span className="encounters">{render.resolved.filter((id) => id.startsWith('sentinel')).length}/3 SENTINELS CLEARED</span>}
    </div>
    <Viewport floor={floor} run={render} motion={motion} effects={effects}>
      <div className="target-marker" aria-hidden="true">+</div>
      <Radar floor={floor} run={render} />
      {next && enemy && fight && <div className="intent">
        INTENT: {next.name}{next.damage ? ` -${next.damage} HP` : ''}{next.guard ? ` / +${next.guard} GUARD` : ''}{next.heal ? ` / +${next.heal} HP CPU` : ''}
        <span> / {enemy.type}</span>
        {(fight.guard > 0 || fight.burn > 0 || fight.charge > 0) && <div className="conditions">
          {[fight.guard && `CPU GUARD ${fight.guard}`, fight.burn && `CPU BURN ${fight.burn}T`, fight.charge && `P1 CHARGE +${fight.charge}`].filter(Boolean).join(' / ')}
        </div>}
      </div>}
      {trap && <div className="intent hazard">[!] {trap.name.toUpperCase()} / -{trap.damage} HP{trap.reverse ? ' / REVERSES FACING' : ''}</div>}
    </Viewport>
    <div className="feed" aria-live="polite">
      {(notice ? [notice, render.log[0]] : render.log).map((line, i) => <div key={i}>&gt; {line}</div>)}
    </div>
    <div className="dock-header"><span>{fight ? 'PROGRAM COMMANDS' : 'NAVIGATION'}</span>
      <div>{trap && <button className="quiet disarm" onClick={() => act('disarm')}>DISARM [T]</button>}
        {fight && <button className="quiet" onClick={() => setSpeed(speed === 1 ? 2 : 1)}>SPEED: {speed}x</button>}
        <button className="quiet disconnect" onClick={() => act('disconnect')}>DISCONNECT</button></div></div>
    {enemy && fight ? <div className="command-grid">
      {session.deck.map((id, i) => {
        const program = programById(id)!;
        const boost = multiplier(program.type, enemy.type);
        return <button key={id} disabled={locked} onClick={() => act(i as Action)}>
          <span className="command-label"><kbd>{i + 1}</kbd>{program.name}<b className={boost > 1 ? 'strong' : boost < 1 ? 'weak' : ''}>{boost}x</b></span>
          <small>{program.type} / {describeProgram(program, previewHit(program, enemy, fight))}
            {program.effect === 'interrupt' && fight.interrupted ? ' / Used' : ''}</small>
        </button>;
      })}
    </div> : <div className="navigation">
      {controls.map(({ move, name, icon, key }) => <button key={move} className={move === 'reverse' ? 'reverse' : ''} onClick={() => act(move)} aria-label={`${name} (${key})`}>
        <strong aria-hidden="true">{icon}</strong><span>{name}</span><kbd>{key}</kbd>
      </button>)}
    </div>}
  </>;
}

function RigBay({ profile, pending, signedIn, onCommand }: {
  profile: Profile; pending: boolean; signedIn: boolean; onCommand: (command: RequestBody) => void;
}) {
  const [slot, setSlot] = useState(0);
  return <section className="rig">
    <div className="panel-title"><span>ACTIVE RIG</span><span>{profile.cr} CR / {profile.mb} MB</span></div>
    <div className="slots">{profile.deck.map((id, i) => <button key={id} onClick={() => setSlot(i)} aria-pressed={i === slot}>
      <small>SLOT {padding(i + 1)}</small><strong>{programById(id)?.name}</strong>
    </button>)}</div>
    <div className="panel-title"><span>PROGRAM LIBRARY</span><span>{profile.unlocked.length}/{PROGRAMS.length} UNLOCKED</span></div>
    {!signedIn && <p className="empty">Practice loadout. Sign in on Reddit to save your Rig and unlock Programs.</p>}
    <ul className="program-list">{PROGRAMS.map((program) => {
      const equipped = profile.deck.indexOf(program.id);
      const unlocked = profile.unlocked.includes(program.id);
      const canAfford = program.cost && profile.cr >= program.cost.cr && profile.mb >= program.cost.mb;
      const label = unlocked
        ? equipped === slot ? 'EQUIPPED' : `SLOT ${padding(slot + 1)} ${equipped >= 0 ? 'SWAP' : 'EQUIP'}`
        : `${program.cost?.cr} CR / ${program.cost?.mb} MB`;
      return <li key={program.id}>
        <div><strong>{program.name}</strong><small>{program.type} / {describeProgram(program)}</small></div>
        <button disabled={pending || (unlocked ? equipped === slot : !signedIn || !canAfford)} onClick={() => onCommand(unlocked
          ? { kind: 'equip', program: program.id, slot }
          : { kind: 'unlock', program: program.id })}>{label}</button>
      </li>;
    })}</ul>
  </section>;
}

function Dossier({ outcome, floor, briefing, pending, report, onRetry, onReturn }: {
  outcome: Outcome; floor: Floor; briefing: Briefing; pending: boolean; report?: Report;
  onRetry: () => void; onReturn: () => void;
}) {
  const { run, session } = outcome;
  const [copy, setCopy] = useState('');
  const status = run.status === 'extracted' ? 'EXTRACTED' : 'DISCONNECTED';
  const rank = session.ticket && report ? briefing.telemetry.rank : null;
  const trace = [
    `DAEMONDUNGEON // DAY #${dayLabel(floor.day)} [${floor.sector}]`,
    `STATUS: ${status} | TURNS: ${run.turns} | HP: ${run.hp}/${MAX_HP} | RANK: ${rank ? `#${rank}` : '--'}`,
    `PATH: ${run.path.map((part) => `[${part}]`).join('')}`,
  ].join('\n');
  async function copyTrace() {
    try {
      await navigator.clipboard.writeText(trace);
      setCopy('TRACE COPIED');
    } catch {
      const text = document.createElement('textarea');
      text.value = trace;
      text.className = 'copy-buffer';
      document.body.append(text);
      text.select();
      let success = false;
      try { success = document.execCommand('copy'); }
      catch { /* The trace remains selectable. */ }
      finally { text.remove(); }
      setCopy(success ? 'TRACE COPIED' : 'SELECT TRACE TO COPY');
    }
  }

  return <section className="dossier">
    <div className="panel-title"><span>EXTRACTION DOSSIER</span><span>DAY #{dayLabel(floor.day)}</span></div>
    <div className="report-identity"><OperatorTag operator={briefing.operator} /><span>{session.ticket ? 'OFFICIAL RUN' : 'PRACTICE'}</span></div>
    <h2 className={run.status === 'extracted' ? 'strong' : 'weak'}>{status}</h2>
    <dl className="report-stats">
      <div><dt>TURNS TAKEN</dt><dd>{run.turns}</dd></div>
      <div><dt>REMAINING HP</dt><dd>{run.hp}<small>/{MAX_HP}</small></dd></div>
      <div><dt>GLOBAL RANK</dt><dd>{pending ? '...' : rank ? `#${rank}` : '--'}</dd></div>
      <div><dt>DAILY STREAK</dt><dd>{streak(briefing.profile, floor.date)}</dd></div>
    </dl>
    {report && <p className="payout">BANKED +{report.reward.cr} CR / +{report.reward.mb} MB</p>}
    <pre tabIndex={0}>{trace}</pre>
    <div className="actions">
      <button className="primary" disabled={pending} onClick={copyTrace}>{copy || 'COPY TRACE'}</button>
      {session.ticket && !report && <button disabled={pending} onClick={onRetry}>{pending ? 'VERIFYING TRACE...' : 'RETRY VERIFICATION'}</button>}
      <button onClick={onReturn} disabled={pending}>RETURN TO TERMINAL</button>
    </div>
  </section>;
}

function App() {
  const [briefing, setBriefing] = useState<Briefing | null>(() => local
    ? { date: utcDate(), operator: guest, signedIn: false, profile: newProfile(), telemetry: emptyTelemetry }
    : null);
  const [error, setError] = useState('');
  const [page, setPage] = useState<'home' | 'rig'>('home');
  const [effects, setEffects] = useState(() => {
    try { return (localStorage.getItem('daemon-fx') ?? (matchMedia('(prefers-reduced-motion: reduce)').matches ? 'off' : 'on')) === 'on'; }
    catch { return false; }
  });
  const [pending, setPending] = useState(!local);
  const [session, setSession] = useState<Session>();
  const [outcome, setOutcome] = useState<Outcome>();
  const [report, setReport] = useState<Report>();
  const floor = useMemo(() => briefing ? generateFloor(briefing.date) : undefined, [briefing?.date]);
  const standby = useMemo(() => floor ? startRun(floor) : undefined, [floor]);

  async function load() {
    setPending(true);
    setError('');
    try { setBriefing(await api<Briefing>('briefing')); }
    catch (cause) { setError(String(cause instanceof Error ? cause.message : cause)); }
    finally { setPending(false); }
  }
  useEffect(() => { if (!local) void load(); }, []);

  useEffect(() => {
    if (local || !briefing?.date || session) return;
    const timer = setInterval(() => {
      void api<Telemetry>('telemetry').then((telemetry) => {
        setBriefing((current) => current && { ...current, telemetry });
      }).catch(() => undefined);
    }, 20_000);
    return () => clearInterval(timer);
  }, [briefing?.date, session]);

  async function command<T>(body: RequestBody, complete: (result: T) => void) {
    setPending(true);
    setError('');
    try { complete(await api<T>('command', body)); }
    catch (cause) { setError(String(cause instanceof Error ? cause.message : cause)); }
    finally { setPending(false); }
  }

  function begin(official: boolean) {
    if (!briefing) return;
    setReport(undefined);
    setOutcome(undefined);
    setError('');
    if (official) {
      void command<Ticket>({ kind: 'start' }, (ticket) => setSession({
        ticket, deck: ticket.deck, floor: generateFloor(briefing.date, ticket.layoutSeed),
      }));
    } else {
      const entropy = crypto.getRandomValues(new Uint32Array(4)).join('-');
      setSession({ deck: briefing.profile.deck, floor: generateFloor(briefing.date, entropy) });
    }
  }

  function submit(result: Outcome) {
    const ticket = result.session.ticket;
    if (!ticket) return;
    void command<Report>({ kind: 'finish', id: ticket.id, actions: result.actions }, (response) => {
      setReport(response);
      setBriefing((current) => current && { ...current, profile: response.profile, telemetry: response.telemetry });
    });
  }

  function finish(result: Outcome) {
    setSession(undefined);
    setOutcome(result);
    submit(result);
  }

  const cleared = briefing?.profile.clears.includes(briefing.date);
  return <main className={session ? "shell playing" : "shell"}>
    <header className="masthead">
      <div className="brand"><div className="brand-icon" aria-hidden="true"><i /><i /><i /></div><div><h1>DaemonDungeon</h1><p>DAILY SERVER FLOOR / TERMINAL</p></div></div>
      <button className="quiet fx" aria-pressed={effects} onClick={() => {
        setEffects(!effects);
        try { localStorage.setItem('daemon-fx', effects ? 'off' : 'on'); } catch { /* Storage can be restricted in the post. */ }
      }}>FX: {effects ? 'ON' : 'OFF'}</button>
    </header>
    <div className="tabline">
      <nav aria-label="Terminal sections">
        <button className="tab" aria-pressed={page === 'home' || Boolean(outcome)} disabled={Boolean(session) || pending} onClick={() => { setOutcome(undefined); setPage('home'); setError(''); }}>CIRCUIT</button>
        <button className="tab" aria-pressed={page === 'rig' && !outcome} disabled={Boolean(session) || !briefing || pending} onClick={() => { setOutcome(undefined); setPage('rig'); setError(''); }}>RIG BAY</button>
      </nav>
      {floor && <span>DAY #{dayLabel(floor.day)} <span className="sector">/ {floor.sector}</span></span>}
    </div>
    {error && <p className="error" role="alert">{error}</p>}
    {!briefing || !floor || !standby ? <div className="loading">
      {pending ? 'ESTABLISHING SERVER LINK...' : <button className="primary" onClick={load}>RETRY LINK</button>}
    </div>
      : session ? <Game floor={session.floor} session={session} effects={effects} onFinish={finish} />
      : page === 'rig' && !outcome ? <RigBay profile={briefing.profile} pending={pending} signedIn={briefing.signedIn} onCommand={(body) => {
        if (!briefing.signedIn && body.kind === 'equip') {
          setBriefing({ ...briefing, profile: equipProgram(briefing.profile, body.program, body.slot) });
        } else {
          void command<Profile>(body, (profile) => setBriefing((current) => current && { ...current, profile }));
        }
      }} />
      : <div className="front">
        <div>
          {outcome ? <Dossier outcome={outcome} floor={outcome.session.floor} briefing={briefing} pending={pending} report={report}
            onRetry={() => submit(outcome)} onReturn={() => { setOutcome(undefined); setError(''); }} />
          : <>
            <div className="statusline"><span>ENTRY PORT / ONLINE</span><span>{floor.date} UTC</span></div>
            <Viewport floor={floor} run={standby} effects={effects}>
              <div className="viewport-label"><span>SERVER FLOOR</span><strong>{floor.sector}</strong></div>
            </Viewport>
            <div className="launch">
              <p>{cleared ? 'Official extraction recorded for this circuit.' : 'Every run rolls a new floor. Clear three Sentinels to unseal the Core.'}</p>
              <div className="actions">
                {briefing.signedIn && !cleared && <button className="primary" disabled={pending} onClick={() => begin(true)}>JACK IN</button>}
                <button className={!briefing.signedIn || cleared ? 'primary' : undefined} disabled={pending} onClick={() => begin(false)}>PRACTICE MODE</button>
              </div>
              {!briefing.signedIn && <small>{local ? 'Local preview / practice only' : 'Sign in on Reddit to rank and bank rewards.'}</small>}
            </div>
          </>}
        </div>
        <Crowd telemetry={briefing.telemetry} />
      </div>}
  </main>;
}

createRoot(document.getElementById('root')!).render(<App />);
