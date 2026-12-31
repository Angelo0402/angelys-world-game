import { GROUND_Y, type LevelInfo, type LevelMode, type PieceKind, type WeaponId } from "../config";
import { crystalCrownArena } from "./chapter10";

interface Segment {
  x0: number;
  x1: number;
  /** Top (walkable) y of this stretch of ground. */
  y: number;
}

export interface Spot {
  x: number;
  y: number;
}

export interface PlatformDef {
  x: number;
  y: number;
  prop: "plat_float" | "plat_float_small" | "plat_log" | "plat_medium" | "plat_small";
}

/** A column of stone blocks standing on y (or hanging down from y when `hang`), centred on x. */
export interface WallDef {
  x: number;
  y: number;
  blocks: number;
  breakable?: boolean;
  hang?: boolean;
}

/** One-way platform shuttling between two points (top surface coordinates). */
export interface MoverDef {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  period: number;
}

/** A climbable ladder: x is its centre, yTop the upper floor, yBottom the lower floor.
 *  PRUEBA ch11 (2026-11-13): Angelo delivers the climbing sprites later; the
 *  player anim is a placeholder (walk) until then. */
export interface LadderDef {
  x: number;
  yTop: number;
  yBottom: number;
}

/** Spiked urchin bobbing along a line. */
/** F15 crystal switch door (Angelo approved 2026-12-24): hit crystal, stone door rises, stays open. */
export interface CrystalDoorDef { x:number; y:number; doorX:number; }

/** F7 zipline (Angelo approved 2026-12-20): cable from high start to low end. */
export interface ZiplineDef { x0:number; y0:number; x1:number; y1:number; }

/** F21 bubble lift (Angelo approved 2026-12-27): clam vent blows a big
 * bubble; ride it up, steer sideways, JUMP pops it with an impulse.
 * Coral pops it too (fall, no heart loss). Pilot: test chapter 13-1. */
export interface BubbleVentDef { x:number; y:number; topY:number; coralX:number; }

/** F22 twin light doors (Angelo approved 2026-12-28): walk into A, exit B.
 * Same star symbol = pair. 1s cooldown, enemies never follow. */
export interface TwinDoorDef { ax:number; ay:number; bx:number; by:number; symbol:"star"|"moon"|"heart"; }

/** F23 vine bridge (Angelo approved 2026-12-28): hit the big seed on its
 * mound (ACTION melee or projectile, F15 crystal pattern) and a vine deck
 * grows segment by segment (~2s) from x0 to x1 at top y. Stays grown, no
 * timer; cross on foot, walk back any time. Pink flower marks the far end. */
export interface VineBridgeDef { seedX:number; seedY:number; x0:number; x1:number; y:number; }

/** F24 firefly guide (Angelo approved 2026-12-28): dark stretch x0..x1.
 * Overlay darkens, Angely always keeps a light halo, fireflies along
 * `path` mark the safe route. Leaving = normal light, no timer. */
export interface DarkZoneDef { x0:number; x1:number; path:{x:number;y:number}[]; }

/** F26 light mirror (Angelo approved 2026-12-30): sunbeam leaves source
 * crystal heading east, bounces mirror to mirror. ACTION hit turns a
 * mirror one 45-degree step (step 0..3, line angle). Beam reaching the
 * final crystal lights it for good (no timer) and reveals secret heart.
 * Optional: never blocks portal/goal. */
export interface MirrorPuzzleDef {
  srcX:number; srcY:number;
  mirrors:{ x:number; y:number; step:number }[];
  crystalX:number; crystalY:number; heartX:number; heartY:number;
}

/** F27 minecart (Angelo 2026-12-30): rail polyline, walk in and it rolls;
 * slope sets speed (down fast, up slow). gaps = missing rail stretches
 * crossed by JUMP (cart jumps too). Fall = safe ground, cart resets. */
export interface MinecartDef {
  points: { x: number; y: number }[];
  gaps: { x0: number; x1: number }[];
}

/** F28 baby parade (Angelo 2026-12-30, chapter 20 TODO nuevo): babies
 * follow in a line, hedgehogs block, flower door opens when all home. */
export interface ParadeDef {
  babies: { x: number; kind: "duck" | "bunny" | "kitty" }[];
  hedgehogs: { x: number }[];
  homeX: number;
  doorX: number;
}
/** F29 crank bridge (Angelo 2026-12-31, chapter 21 TODO nuevo): deck
 * stands vertical at x0; hit golden crank (ACTION) and it swings down
 * 90 degrees over the pit to x1. Hit again to raise it. No timer.
 * Fall = safe low floor + spring back up, no heart loss. */
export interface CrankBridgeDef { crankX: number; x0: number; x1: number; y: number; }
export interface MineDef {
  x: number;
  y: number;
  dx: number;
  dy: number;
  period: number;
  phase: number;
}

export interface TargetDef {
  x: number;
  y: number;
  bridge: PlatformDef[];
}

export interface LevelDef {
  mode: LevelMode;
  width: number;
  /** Highest world y the camera may show (climb levels go far above 0). */
  top: number;
  /** PRUEBA ch11: extra camera scroll BELOW the screen, for underground floors
   *  (run camera bounds become GAME_H + bottom). 0 everywhere else. */
  bottom: number;
  ground: Segment[];
  platforms: PlatformDef[];
  /** Wide platforms where ground enemies may spawn (climb levels). */
  landings: { x0: number; x1: number; y: number }[];
  /** Climbable ladders (ch11 only for now). */
  ladders: LadderDef[];
  ziplines: ZiplineDef[];
  bubbleVents: BubbleVentDef[];
  twinDoors: TwinDoorDef[];
  vineBridges: VineBridgeDef[];
  darkZones: DarkZoneDef[];
  mirrorPuzzles: MirrorPuzzleDef[];
  minecarts: MinecartDef[];
  parades: ParadeDef[];
  crankBridges: CrankBridgeDef[];
  signs: { x: number; y: number; text: string }[];
  /** F13: cracked floor plugs flush with ground; only ground pound breaks them. */
  poundFloors: Spot[];
  crystalDoors: CrystalDoorDef[];
  /** Hammer-breakable chests (ch11): breaking one drops coins. Future shop currency. */
  chests: Spot[];
  /** Decorative tombstones (ch11): no physics, no hints, no collision. */
  graves: Spot[];
  /** Down-arrow effect marker (ch11 11-1): floats over the breakable floor. */
  downArrow?: Spot;
  hearts: Spot[];
  checkpoints: Spot[];
  spikes: Spot[];
  walls: WallDef[];
  crates: Spot[];
  springs: Spot[];
  movers: MoverDef[];
  crumbles: Spot[];
  targets: TargetDef[];
  mines: MineDef[];
  gems: Spot[];
  /** Star Shield pickups: 15 seconds where nothing can hurt Angely. */
  stars: Spot[];
  portal: Spot;
  weapon?: { x: number; y: number; kind: WeaponId };
  arena?: { x0: number; x1: number };
  flood?: boolean;
}

export const BLOCK_W = 80;
export const BLOCK_H = 70;
export const CRATE_SIZE = 78;
const CLIMB_W = 1280;
const GATE_GAP = 300;

function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function emptyLevel(mode: LevelMode): LevelDef {
  return {
    mode, width: 0, top: 0, bottom: 0, ground: [], platforms: [], landings: [], ladders: [], ziplines: [], chests: [], graves: [], hearts: [], checkpoints: [], spikes: [], walls: [], crates: [],
    springs: [], movers: [], crumbles: [], targets: [], mines: [], gems: [], stars: [], poundFloors: [], crystalDoors: [], bubbleVents: [], twinDoors: [], vineBridges: [], darkZones: [], mirrorPuzzles: [], minecarts: [], parades: [], crankBridges: [], signs: [], portal: { x: 0, y: GROUND_Y },
  };
}

export function buildLevel(info: LevelInfo): LevelDef {
  const r = rng(info.seed);
  const L = info.chapter === 10 && info.boss ? crystalCrownArena(emptyLevel("run"))
    : info.boss && info.chapter === 8 ? duneArena(emptyLevel("run"))
    : info.boss ? bossLevel(emptyLevel("run"), info.chapter)
    : info.chapter === 21 ? buildGoldenCrank(info)
    : info.chapter === 20 ? buildBabyParade(info)
    : info.chapter === 19 ? buildCrystalMinecart(info)
    : info.chapter === 18 ? buildMirrorOfLight(info)
    : info.chapter === 17 ? buildFireflyHollow(info)
    : info.chapter === 16 ? buildBloomingVineBridge(info)
    : info.chapter === 15 ? buildTwinLightDoors(info)
    : info.chapter === 14 ? buildPearlLagoon(info)
    : info.chapter === 13 ? buildTestChapter(info)
    : info.chapter === 12 ? buildPoundingHollow(info)
    : info.chapter === 11 ? buildGraveyard(info, r)
    : info.mode === "climb" ? buildClimb(info, r)
    : buildSide(info, r);
  placeStars(L);
  return L;
}

/** One Star Shield per level, on open ground near the middle and clear of spikes.
 * Angelo (2026-10-27): the 7-2, 9-2, 1-1 and 5-1 stars spawned INSIDE wall
 * columns (dead center in 7-2) and could not be grabbed. A star must sit in
 * open air: clear of spikes, wall columns and crates, with margin. */
function placeStars(L: LevelDef) {
  const grounds = L.ground.filter((g) => g.x1 - g.x0 > 320);
  if (!grounds.length) return;
  const mid = Math.floor(grounds.length / 2);
  const order = grounds.map((_, i) => i).sort((a, b) => Math.abs(a - mid) - Math.abs(b - mid));
  const blocked = (x: number, y: number) => {
    if (L.spikes.some((s) => Math.abs(s.x - x) < 90)) return true;
    for (const w of L.walls) {
      const top = w.hang ? w.y + w.blocks * BLOCK_H : w.y - w.blocks * BLOCK_H;
      const bottom = w.hang ? w.y : w.y;
      const lo = Math.min(top, bottom);
      const hi = Math.max(top, bottom);
      if (Math.abs(w.x - x) < 70 && y > lo && y < hi) return true;
    }
    if (L.crates.some((c) => Math.abs(c.x - x) < 70 && y > c.y - CRATE_SIZE && y < c.y)) return true;
    return false;
  };
  for (const i of order) {
    const g = grounds[i];
    for (const f of [0.5, 0.35, 0.65, 0.25, 0.75, 0.2, 0.8]) {
      const x = Math.round(g.x0 + (g.x1 - g.x0) * f);
      if (blocked(x, g.y - 96)) continue;
      L.stars.push({ x, y: g.y - 96 });
      return;
    }
  }
}

/**
 * Side-scrolling layout assembled from the level's set pieces, separated by pits.
 * Terrain lifts or lowers each stretch of ground (hills: low terraces, cliffs:
 * tall ones), so the skyline changes from level to level. Each piece starts at x
 * on fresh ground at height Y and returns where its last ground run ends.
 */
function buildSide(info: LevelInfo, r: () => number): LevelDef {
  const L = emptyLevel(info.mode);
  const gemSpots: Spot[] = [];
  let Y = GROUND_Y;
  const run = (x0: number, len: number, y = Y) => {
    L.ground.push({ x0, x1: x0 + len, y });
    return x0 + len;
  };
  const chase = info.mode === "chase";
  const swim = info.mode === "swim";

  let x = run(-200, chase ? 1300 : 1500);
  if (info.weapon) L.weapon = { x: 640, y: GROUND_Y - 80, kind: info.weapon };

  const pieces: Record<PieceKind, (x: number, dy?: number) => number> = {
    hops: (x) => {
      const len = 760 + Math.floor(r() * 160);
      L.platforms.push({ x: x + len * 0.35, y: Y - 125, prop: "plat_log" }, { x: x + len * 0.65, y: Y - 240, prop: "plat_float" });
      L.hearts.push({ x: x + len * 0.65, y: Y - 300 });
      gemSpots.push({ x: x + len * 0.35, y: Y - 190 });
      return run(x, len);
    },
    steps: (x) => {
      const len = 820 + Math.floor(r() * 160);
      L.platforms.push(
        { x: x + len * 0.25, y: Y - 120, prop: "plat_float_small" },
        { x: x + len * 0.5, y: Y - 230, prop: "plat_small" },
        { x: x + len * 0.75, y: Y - 130, prop: "plat_float_small" },
      );
      gemSpots.push({ x: x + len * 0.5, y: Y - 300 });
      return run(x, len);
    },
    spikes: (x) => {
      L.spikes.push({ x: x + 280, y: Y }, { x: x + 640, y: Y });
      L.platforms.push({ x: x + 460, y: Y - 135, prop: "plat_medium" });
      gemSpots.push({ x: x + 460, y: Y - 200 });
      return run(x, 950);
    },
    // The wall sits where the spring's arc is already above it (launch ~35 px before the spring).
    spring: (x) => {
      L.springs.push({ x: x + 330, y: Y });
      L.walls.push({ x: x + 480, y: Y, blocks: 4 });
      L.hearts.push({ x: x + 480, y: Y - 4 * BLOCK_H - 50 });
      // Angelo (2026-11-13): gem was Y-4*BLOCK_H-130 — in 9-2 (Y=350) that put it
      // at y=-60, off-screen with the run camera clamped at scrollY 0, so the
      // portal stayed sealed at 5/6 gems. Now at wall-top level like the heart.
      gemSpots.push({ x: x + 420, y: Y - 4 * BLOCK_H - 50 });
      // Return path (Angelo, 2026-10-27): after springing over the wall
      // Angely could not come back for a missed pickup. A platform past the
      // wall reopens the way: ground -> platform (rise 140, within her
      // ~145 px jump) -> wall top (rise 140, 30 px gap) -> drop down the
      // near side. It sits clear of the spring's landing and of the
      // heart/gem above the wall.
      L.platforms.push({ x: x + 600, y: Y - 140, prop: "plat_float_small" });
      return run(x, 1000);
    },
    crateWall: (x) => {
      L.crates.push({ x: x + 260, y: Y });
      L.walls.push({ x: x + 720, y: Y, blocks: 3 });
      gemSpots.push({ x: x + 720, y: Y - 3 * BLOCK_H - 50 });
      return run(x, 1050);
    },
    movingBridge: (x) => {
      const a = run(x, 300);
      const pit = 460;
      L.movers.push({ x0: a + 90, y0: Y - 30, x1: a + pit - 90, y1: Y - 30, period: 3.4 });
      gemSpots.push({ x: a + pit / 2, y: Y - 150 });
      return run(a + pit, 700);
    },
    lift: (x, dy = 0) => {
      // Angelo (2026-11-06): 5-1's final lift wall (index 8) sat 5 blocks high
      // with its top at y=0 — the run-mode camera is bounds-clamped at
      // scrollY 0, so Angely standing on it was cut off entirely (visual
      // top -117). 5-1 only: 4 blocks. Every other lift keeps 5.
      // Angelo (2026-12-04, item 32): 10-1's lift wall (index 18) sat 5
      // blocks high with its top at y=10 — the heart clamped to y=26 sat
      // 16px INSIDE the top block, and Angely standing there showed only
      // 10px of feet. 10-1 joins 5-1 at 4 blocks: wall top y=80, heart
      // floats 50px above it like the other lift hearts, and the mover
      // still tops 4px above the wall (y=76) so the landing holds.
      // Angelo (2026-12-04, item 32 follow-up): 4 blocks still cut 32px of
      // her bow+hair above the canvas. 10-1 only goes to 3 blocks: wall
      // top y=150, head fully on screen. 5-1 stays at 4. Heart math is
      // unchanged (50px above the wall top), mover still tops 4px above it.
      const blocks = info.index === 18 ? 3 : info.index === 8 ? 4 : 5;
      const wx = x + 640;
      L.walls.push({ x: wx, y: Y + dy, blocks });
      const lx = wx - BLOCK_W / 2 - 74;
      L.movers.push({ x0: lx, y0: Y - 24, x1: lx, y1: Y - blocks * BLOCK_H - 4, period: 4.6 });
      // Angelo (2026-11-17): the heart floats 50 above the lift wall top —
      // but on high ground (10-1: wall top y=10) that put it at y=-40,
      // off-screen and uncollectible. Clamp to y=26: the 34px heart bobs
      // ±8, so 26 keeps its top on-screen, and it still overlaps Angely
      // standing on the wall top (needs y < wallTop + 18; wallTop >= 10).
      // Angelo (2026-11-27, item 24): on the dropped 3-2 stack (dy > 0) the
      // heart sat at the same x as the goal gem, hidden behind it (gem 44x44
      // at (wx, 15), heart 36x36 at (wx, 26)). Shift the heart 60px right —
      // clear of the gem (20px gap) and of the wall top (wall spans wx±40),
      // same y so it still overlaps Angely standing on the wall's right edge.
      L.hearts.push({ x: wx + (dy > 0 ? 60 : 0), y: Math.max(Y + dy - blocks * BLOCK_H - 50, 26) });
      // Normally the gem rewards the lift ride at the mover's x. For the
      // dropped 3-2 stack (dy > 0) it sits over the stack top instead: at
      // the mover it floated at y = -80 — off-screen and unreachable, and
      // the level needs all 6 gems (Angelo, 2026-10-23).
      if (dy > 0) gemSpots.push({ x: wx, y: Y + dy - blocks * BLOCK_H - 55 });
      else gemSpots.push({ x: lx, y: Y - blocks * BLOCK_H - 90 });
      return run(x, 1000);
    },
    crumble: (x) => {
      const a = run(x, 280);
      const pit = 580;
      L.crumbles.push({ x: a + 120, y: Y - 70 }, { x: a + 290, y: Y - 125 }, { x: a + 460, y: Y - 70 });
      gemSpots.push({ x: a + 290, y: Y - 195 });
      return run(a + pit, 700);
    },
    target: (x) => {
      const a = run(x, 320);
      const pit = 520;
      const bridge: PlatformDef[] = [64, 192, 320, 448].map((dx) => ({ x: a + dx, y: Y - 18, prop: "plat_medium" }));
      L.targets.push({ x: a + pit / 2, y: Y - 330, bridge });
      gemSpots.push({ x: a + pit / 2 + 60, y: Y - 90 });
      return run(a + pit, 700);
    },
    breakWall: (x) => {
      L.walls.push({ x: x + 500, y: Y, blocks: 4, breakable: true });
      gemSpots.push({ x: x + 620, y: Y - 40 });
      return run(x, 900);
    },
    mines: (x) => {
      const len = 1100;
      for (let i = 0; i < 4; i++) {
        // Angelo (2026-11-17): a mine whose sweep tops above the screen is
        // invisible and unfair — the run/swim camera clamps scrollY at 0.
        // Clamp the bob amplitude so the sweep top stays on-screen (the
        // urchin is 64px tall, so its centre must stay >= 35). Same x,
        // same centre, same period/phase — only the invisible part of the
        // travel is trimmed.
        const my = Y - 150 - (i % 2) * 70;
        const mdy = Math.min(swim ? 150 : 90, my - 35);
        L.mines.push({ x: x + 220 + i * 220, y: my, dx: 0, dy: mdy, period: 2.4 + i * 0.3, phase: i * 0.25 });
      }
      L.platforms.push({ x: x + 550, y: Y - 260, prop: "plat_float" });
      gemSpots.push({ x: x + 550, y: Y - 320 });
      return run(x, len);
    },
    // The hanging wall is sized from this stretch's floor so the opening is always
    // GATE_GAP tall, whatever the terrain height; the urchin sweeps through it.
    gate: (x) => {
      const gx = x + 480;
      L.walls.push({ x: gx, y: Y, blocks: 2 });
      const gapBottom = Y - 2 * BLOCK_H;
      const gapTop = gapBottom - GATE_GAP;
      const hang = Math.floor((gapTop + 20) / BLOCK_H);
      if (hang > 0) L.walls.push({ x: gx, y: -20, blocks: hang, hang: true });
      const top = hang > 0 ? -20 + hang * BLOCK_H : gapTop;
      const gy = (top + gapBottom) / 2;
      // Angelo (2026-11-17): clamp the sweep like the mines piece — the
      // urchin must never top above the screen (7-1 swept to y=-20).
      const gdy = Math.min((gapBottom - top) / 2 - 40, gy - 35);
      L.mines.push({ x: gx, y: gy, dx: 0, dy: gdy, period: 3, phase: 0 });
      gemSpots.push({ x: gx + 200, y: Y - 260 });
      return run(x, 950);
    },
  };

  const lift = info.terrain === "hills" ? [0, -60, -120] : info.terrain === "cliffs" ? [0, -90, -150] : [0];
  for (let pi = 0; pi < info.pieces.length; pi++) {
    const kind = info.pieces[pi];
    const prev = Y;
    let next = GROUND_Y + lift[Math.floor(r() * lift.length)];
    if (next < prev - 140) next = prev - 140;
    let gap = 140 + Math.floor(r() * 30) + Math.min(info.chapter - 1, 4) * 3;
    // Jumping up a tall step needs a shorter pit.
    if (next < prev - 60) gap = 120;
    x += gap;
    Y = next;
    if (info.terrain === "hills" && r() < 0.5 && kind !== "crateWall") {
      // A short staircase of terraces before the piece.
      const step = Y < GROUND_Y - 60 ? 60 : -60;
      x = run(x, 260, Y + step);
      x = run(x, 260, Y + step / 2);
    }
    // Angelo (2026-10-23): the magma block stack of 3-2's first lift sat
    // too high and its gem floated off-screen (y=-80) where the lift
    // cannot reach — drop ONLY that stack by 60 (blocks + their collision,
    // which derives from the same def); its heart and gem ride down with
    // it (see the lift builder). The mover platform stays put.
    const dy = info.index === 5 && pi === 0 ? 60 : 0;
    x = pieces[kind](x, dy);
  }
  Y = GROUND_Y;
  x += 160;
  run(x, 1100);
  L.portal = { x: x + 760, y: GROUND_Y };
  L.width = x + 1000;
  L.ground[L.ground.length - 1].x1 = L.width + 200;

  L.checkpoints = chase ? [] : pickCheckpoints(L);
  L.hearts.push(...L.checkpoints.map((c) => ({ x: c.x + 90, y: c.y - 40 })));
  L.spikes = L.spikes.filter((s) => !L.checkpoints.some((c) => Math.abs(c.x - s.x) < 200));
  if (info.goal === "gems") L.gems = spread(gemSpots, info.need);
  return L;
}

/**
 * PRUEBA ch11 — The Graveyard (Angelo, 2026-11-13). Hand-laid, NOT piece-generated:
 * 11-1: surface with graves -> hammer-breakable floor plug -> UNDERGROUND second
 * half (camera follows Angely down, bottom=500) -> LADDER up -> surface with the
 * portal on top. 11-2: elevation down -> up -> down -> up with ladders and chests.
 * Goal gems need 6 in both is the PLACEHOLDER for the collectible Angelo will name;
 * the portal does NOT open by kills in ch11. Layout constants are explicit so the
 * schematic GIFs and the checker can read them back.
 */
const GY_SURF = GROUND_Y; // 500
const GY_UNDER = GROUND_Y + 500; // 1000
const GY_BOTTOM = 500; // camera scroll below the screen

function buildGraveyard(info: LevelInfo, _r: () => number): LevelDef {
  const L = emptyLevel("run");
  L.bottom = GY_BOTTOM;
  const g = (x0: number, x1: number, y: number) => L.ground.push({ x0, x1, y });
  const grave = (x: number, y: number) => L.graves.push({ x, y });
  if (info.stage === 1) {
    // --- 11-1 "The Graveyard" ---
    // Surface A: graves, a chest, first gems, checkpoint 1.
    g(-200, 5960, GY_SURF);
    // The floor plug: a cracked 2-block wall filling an 80px gap in the
    // surface floor (5960..6040). F2: one hammer hit breaks one block, so
    // the plug opens in 2 hits (was: 3 hits for the whole plug at once).
    // Jumping over it also works (shortcut).
    L.walls.push({ x: 6000, y: GY_SURF, blocks: 2, breakable: true });
    L.downArrow = { x: 6000, y: GY_SURF - 170 };
    // Underground second half: starts under the plug gap so any fall through
    // the hole lands on it. Skeleton/ghost spawns land here via groundAt.
    g(5960, 14300, GY_UNDER);
    // Ladder up: underground floor runs 100px past it; a one-way platform at
    // the top catches Angely, then a short hop right onto surface B.
    L.ladders.push({ x: 14200, yTop: GY_SURF, yBottom: GY_UNDER });
    L.platforms.push({ x: 14200, y: GY_SURF, prop: "plat_float" });
    // v95 (audit cause 4): the ladder-top platform ended 148 px short of
    // surface B, so the hop read as a floating gap. A second plat_float
    // 144 px right puts the two one-way bodies exactly adjacent
    // (14272–14416) with only a 4 px step onto surface B at 14420 — a
    // flat walk at ground height, same y, no jump needed.
    L.platforms.push({ x: 14344, y: GY_SURF, prop: "plat_float" });
    // Surface B: 2-3 enemies, last gem, portal on top.
    g(14420, 17500, GY_SURF);
    L.portal = { x: 17000, y: GY_SURF };
    L.width = 17700;
    // F6 (PRUEBA): no star gems in ch11 — the portal opens by collecting
    // coins from broken chests instead (see config: goal "coins").
    L.chests = [{ x: 4800, y: GY_SURF }, { x: 9000, y: GY_UNDER }, { x: 12500, y: GY_UNDER }];
    L.checkpoints = [{ x: 3000, y: GY_SURF }, { x: 10000, y: GY_UNDER }];
    L.hearts = [
      { x: 3090, y: GY_SURF - 40 }, { x: 10090, y: GY_UNDER - 40 },
      { x: 3500, y: GY_SURF - 50 }, { x: 11500, y: GY_UNDER - 50 }, { x: 16500, y: GY_SURF - 50 },
    ];
    L.platforms.push(
      { x: 1500, y: GY_SURF - 125, prop: "plat_log" },
      { x: 2800, y: GY_SURF - 140, prop: "plat_float" },
      { x: 4200, y: GY_SURF - 125, prop: "plat_float_small" },
      { x: 7500, y: GY_UNDER - 140, prop: "plat_float" },
      { x: 10500, y: GY_UNDER - 140, prop: "plat_log" },
      { x: 13000, y: GY_UNDER - 140, prop: "plat_float_small" },
    );
    L.spikes.push({ x: 9500, y: GY_UNDER }, { x: 13500, y: GY_UNDER });
    L.walls.push({ x: 5200, y: GY_SURF, blocks: 2 }, { x: 15200, y: GY_SURF, blocks: 2 });
    grave(1200, GY_SURF); grave(1800, GY_SURF); grave(2600, GY_SURF); grave(3200, GY_SURF); grave(4200, GY_SURF);
    grave(7000, GY_UNDER); grave(8200, GY_UNDER);
    grave(15500, GY_SURF); grave(16000, GY_SURF);
  } else {
    // --- 11-2 "Graveyard Depths": down -> up -> down -> up ---
    // Each down step is a floor edge the player walks off (lower floor starts
    // exactly where the upper ends, so the fall always lands). Each up step
    // is a ladder with a one-way platform at the top + a 150px hop to the
    // next floor.
    g(-200, 4000, GY_SURF); // S1 high
    g(4000, 9000, GY_UNDER); // S2 low
    L.ladders.push({ x: 8800, yTop: GY_SURF, yBottom: GY_UNDER });
    L.platforms.push({ x: 8800, y: GY_SURF, prop: "plat_float" });
    // v95 (audit cause 4): bridge the 148 px gap to S3 the same way as 11-1
    // (second platform 144 px right; bodies adjacent, 4 px step onto S3).
    L.platforms.push({ x: 8944, y: GY_SURF, prop: "plat_float" });
    g(9020, 13500, GY_SURF); // S3 high
    g(13500, 17500, GY_UNDER); // S4 low
    L.ladders.push({ x: 17300, yTop: GY_SURF, yBottom: GY_UNDER });
    L.platforms.push({ x: 17300, y: GY_SURF, prop: "plat_float" });
    // v95 (audit cause 4): bridge the gap to S5 the same way.
    L.platforms.push({ x: 17444, y: GY_SURF, prop: "plat_float" });
    g(17520, 19500, GY_SURF); // S5 high, portal here
    L.portal = { x: 19000, y: GY_SURF };
    L.width = 19700;
    // F6 (PRUEBA): no star gems in ch11 — the portal opens by collecting
    // coins from broken chests instead (see config: goal "coins").
    L.chests = [
      { x: 3000, y: GY_SURF }, { x: 6500, y: GY_UNDER },
      { x: 11500, y: GY_SURF }, { x: 15500, y: GY_UNDER },
    ];
    L.checkpoints = [{ x: 2500, y: GY_SURF }, { x: 12000, y: GY_SURF }];
    L.hearts = [
      { x: 2590, y: GY_SURF - 40 }, { x: 12090, y: GY_SURF - 40 },
      { x: 7000, y: GY_UNDER - 50 }, { x: 16000, y: GY_UNDER - 50 }, { x: 18500, y: GY_SURF - 50 },
    ];
    L.platforms.push(
      { x: 1800, y: GY_SURF - 125, prop: "plat_float" },
      { x: 5500, y: GY_UNDER - 140, prop: "plat_log" },
      { x: 7800, y: GY_UNDER - 140, prop: "plat_float" },
      { x: 10000, y: GY_SURF - 125, prop: "plat_float_small" },
      { x: 12500, y: GY_SURF - 125, prop: "plat_log" },
      { x: 15000, y: GY_UNDER - 140, prop: "plat_float" },
      { x: 18300, y: GY_SURF - 125, prop: "plat_float_small" },
    );
    L.spikes.push({ x: 6000, y: GY_UNDER }, { x: 14800, y: GY_UNDER });
    grave(1000, GY_SURF); grave(2200, GY_SURF);
    grave(5000, GY_UNDER); grave(7500, GY_UNDER);
    grave(10000, GY_SURF); grave(12500, GY_SURF);
    grave(14500, GY_UNDER); grave(16500, GY_UNDER);
    grave(18000, GY_SURF);
  }
  return L;
}


/** F13 PRUEBA chapter 12 piloto (Angelo 2026-12-23): corto y completo.
 * Inicio -> piso agrietado (pound opcional, cueva con corazon) -> escalera
 * de vuelta -> hops/spikes -> portal abierto. Arte cap.1 reusado. */
function buildPoundingHollow(_info: LevelInfo): LevelDef {
  const L = emptyLevel("run");
  L.bottom = 500;
  const g = (x0: number, x1: number, y: number) => L.ground.push({ x0, x1, y });
  // Surface A, cracked plug gap 2400..2560, surface B, ladder gap, surface C.
  g(-200, 2400, GROUND_Y);
  L.poundFloors.push({ x: 2480, y: GROUND_Y });
  L.downArrow = { x: 2480, y: GROUND_Y - 170 };
  g(2560, 3600, GROUND_Y);
  L.ladders.push({ x: 3680, yTop: GROUND_Y, yBottom: GROUND_Y + 500 });
  L.platforms.push({ x: 3680, y: GROUND_Y, prop: "plat_float" }, { x: 3824, y: GROUND_Y, prop: "plat_float" });
  g(3900, 7600, GROUND_Y);
  // Secret cave under the plug (optional: portal never needs it).
  g(2300, 3900, GROUND_Y + 500);
  L.hearts.push({ x: 3050, y: GROUND_Y + 450 }, { x: 1500, y: GROUND_Y - 300 }, { x: 6600, y: GROUND_Y - 50 });
  L.spikes.push({ x: 3350, y: GROUND_Y + 500 }, { x: 5600, y: GROUND_Y });
  L.platforms.push(
    { x: 1100, y: GROUND_Y - 125, prop: "plat_log" },
    { x: 1500, y: GROUND_Y - 240, prop: "plat_float" },
    { x: 3050, y: GROUND_Y + 360, prop: "plat_float" },
    { x: 4700, y: GROUND_Y - 125, prop: "plat_log" },
    { x: 5150, y: GROUND_Y - 240, prop: "plat_float" },
    { x: 6100, y: GROUND_Y - 135, prop: "plat_medium" },
  );
  L.springs.push({ x: 6400, y: GROUND_Y });
  L.walls.push({ x: 6550, y: GROUND_Y, blocks: 3 });
  L.checkpoints.push({ x: 1200, y: GROUND_Y }, { x: 4400, y: GROUND_Y });
  L.portal = { x: 7200, y: GROUND_Y };
  L.width = 7600;
  return L;
}

/** Pick n spots spread evenly through the level. */
function spread(spots: Spot[], n: number) {
  if (spots.length <= n) return spots;
  const out: Spot[] = [];
  for (let i = 0; i < n; i++) out.push(spots[Math.floor(((i + 0.5) * spots.length) / n)]);
  return out;
}

const HALF_W: Record<PlatformDef["prop"], number> = { plat_log: 95, plat_float: 72, plat_medium: 72, plat_small: 72, plat_float_small: 50 };
const MOVER_HW = 72;
const CRUMBLE_HW = 44;

/**
 * Whether Angely can jump from surface a up (or down) to surface b. Her jump peaks
 * ~165 px high; the higher the target, the less sideways air time is left.
 */
function reachable(a: { x: number; y: number; hw: number }, b: { x: number; y: number; hw: number }) {
  const rise = a.y - b.y;
  const gap = Math.max(0, Math.abs(b.x - a.x) - a.hw - b.hw);
  if (rise > 145) return false;
  if (rise < -40) return gap <= 300;
  return gap <= (rise > 100 ? 65 : rise > 40 ? 140 : 200);
}

/**
 * A one-screen-wide tower. Sections stack upward (zigzag hops, lifts, springs,
 * crumbling rows, ferries, urchin fields), each ending on a wide landing; every
 * second landing has a checkpoint. The portal waits on the last landing.
 *
 * Every surface is chained to the one before it; wherever a hop would be out of
 * Angely's reach, small stepping platforms are inserted between them.
 */
function buildClimb(info: LevelInfo, r: () => number): LevelDef {
  const L = emptyLevel("climb");
  L.width = CLIMB_W;
  L.flood = info.flood;
  L.ground.push({ x0: -50, x1: CLIMB_W + 50, y: GROUND_Y });
  if (info.weapon) L.weapon = { x: 980, y: GROUND_Y - 80, kind: info.weapon };
  let y = GROUND_Y;
  /** Last surface Angely stands on; walking the ground means anywhere along it. */
  let last = { x: 640, y: GROUND_Y, hw: 600 };
  let dir = r() < 0.5 ? -1 : 1;
  const inside = (x: number, hw: number) => clamp(x, 40 + hw, CLIMB_W - 40 - hw);

  const step = (x: number, yy: number) => L.platforms.push({ x, y: yy, prop: "plat_float_small" });
  /** Make `to` reachable from `last`, inserting steps halfway as needed. */
  const bridge = (to: { x: number; y: number; hw: number }, depth = 0) => {
    if (reachable(last, to) || depth > 4) return;
    const mid = { x: (last.x + to.x) / 2, y: Math.round((last.y + to.y) / 2), hw: HALF_W.plat_float_small };
    if (Math.abs(to.x - last.x) < 140) mid.x = inside(last.x + (mid.x < 640 ? 170 : -170), mid.hw);
    bridge(mid, depth + 1);
    step(mid.x, mid.y);
    last = mid;
    bridge(to, depth + 1);
  };
  const reach = (x: number, yy: number, hw: number) => {
    const to = { x: inside(x, hw), y: yy, hw };
    bridge(to);
    last = to;
    return to.x;
  };
  const plat = (x: number, yy: number, prop: PlatformDef["prop"]) => {
    const px = reach(x, yy, HALF_W[prop]);
    L.platforms.push({ x: px, y: yy, prop });
    return px;
  };
  /** Next x for a hop: 140-190 px sideways, bouncing off the tower walls. */
  const walk = (hw: number) => {
    let x = last.x + dir * (140 + r() * 50);
    if (x < 40 + hw + 60 || x > CLIMB_W - 40 - hw - 60) {
      dir = -dir as 1 | -1;
      x = last.x + dir * (140 + r() * 50);
    }
    return inside(x, hw);
  };
  const landing = (yy: number, cx = 640) => {
    reach(cx, yy, 168);
    L.platforms.push({ x: cx - 84, y: yy, prop: "plat_log" }, { x: cx + 84, y: yy, prop: "plat_log" });
    L.landings.push({ x0: cx - 168, x1: cx + 168, y: yy });
  };

  type Section = () => void;
  const sections: Record<string, Section> = {
    zigzag: () => {
      for (let i = 0; i < 4; i++) {
        y -= 115 + Math.floor(r() * 15);
        const prop = i % 2 ? "plat_float" : "plat_float_small";
        const x = plat(walk(HALF_W[prop]), y, prop);
        if (i === 2) L.hearts.push({ x, y: y - 50 });
      }
    },
    lift: () => {
      const left = last.x > 640;
      const lx = left ? 230 : CLIMB_W - 230;
      reach(lx, y - 30, MOVER_HW);
      L.movers.push({ x0: lx, y0: y - 30, x1: lx, y1: y - 460, period: 5 });
      L.platforms.push({ x: left ? 760 : 520, y: y - 230, prop: "plat_float_small" });
      last = { x: lx, y: y - 460, hw: MOVER_HW };
      y -= 470;
      plat(left ? 420 : CLIMB_W - 420, y, "plat_float");
    },
    spring: () => {
      y -= 120;
      const sx = plat(walk(HALF_W.plat_float), y, "plat_float");
      L.springs.push({ x: sx, y });
      // The spring throws Angely ~330 px up, well past a normal jump.
      last = { x: sx, y: y - 200, hw: HALF_W.plat_float };
      y -= 330;
      plat(sx + (sx < 640 ? 160 : -160), y, "plat_float");
    },
    crumble: () => {
      for (let i = 0; i < 3; i++) {
        y -= 120;
        const x = reach(walk(CRUMBLE_HW), y, CRUMBLE_HW);
        L.crumbles.push({ x, y });
      }
    },
    ferry: () => {
      y -= 125;
      const fromLeft = last.x < 640;
      plat(fromLeft ? 180 : CLIMB_W - 180, y, "plat_float_small");
      y -= 120;
      const [a, b] = fromLeft ? [330, 950] : [950, 330];
      reach(a, y, MOVER_HW);
      L.movers.push({ x0: a, y0: y, x1: b, y1: y, period: 4.2 });
      last = { x: b, y, hw: MOVER_HW };
      y -= 120;
      plat(fromLeft ? CLIMB_W - 180 : 180, y, "plat_float_small");
    },
    mines: () => {
      for (let i = 0; i < 4; i++) {
        y -= 120;
        const x = plat(walk(HALF_W.plat_float), y, "plat_float");
        L.mines.push({ x: x < 640 ? x + 260 : x - 260, y: y - 60, dx: 160, dy: 0, period: 2.6 + i * 0.2, phase: i * 0.3 });
      }
    },
  };
  const order = info.flood
    ? ["zigzag", "ferry", "mines", "lift", "crumble", "spring", "mines", "zigzag"]
    : ["zigzag", "spring", "lift", "zigzag", "crumble", "ferry", "zigzag"];
  order.forEach((k, i) => {
    sections[k]();
    y -= 125;
    landing(y);
    if (i % 2 === 1) L.checkpoints.push({ x: 640 - 120, y });
    if (i % 3 === 2) L.hearts.push({ x: 640 + 110, y: y - 40 });
  });
  y -= 130;
  landing(y);
  y -= 130;
  landing(y);
  L.portal = { x: 640, y };
  L.top = y - 330;
  return L;
}

function clamp(v: number, a: number, b: number) {
  return Math.max(a, Math.min(b, v));
}

/** One screen. The camera stays put and the sand worm comes up through the floor. */
function duneArena(L: LevelDef): LevelDef {
  L.width = 1280;
  L.ground.push({ x0: -40, x1: 1400, y: GROUND_Y });
  L.arena = { x0: 20, x1: 1260 };
  L.portal = { x: 640, y: GROUND_Y };
  L.hearts.push({ x: 220, y: GROUND_Y - 40 }, { x: 1060, y: GROUND_Y - 40 });
  L.walls.push({ x: 430, y: GROUND_Y, blocks: 2 }, { x: 860, y: GROUND_Y, blocks: 2 });
  L.platforms.push({ x: 640, y: GROUND_Y - 160, prop: "plat_float" });
  return L;
}

/** A short approach, then a one-screen arena where Queen Umbra waits. */
function bossLevel(L: LevelDef, chapter?: number): LevelDef {
  const x0 = 1700;
  const x1 = x0 + 1280;
  L.ground.push({ x0: -200, x1: x1 + 600, y: GROUND_Y });
  L.platforms.push(
    { x: 700, y: GROUND_Y - 130, prop: "plat_log" },
    { x: 1050, y: GROUND_Y - 230, prop: "plat_float" },
    { x: x0 + 270, y: GROUND_Y - 150, prop: "plat_medium" },
    { x: x1 - 270, y: GROUND_Y - 150, prop: "plat_medium" },
  );
  if (chapter === 10) {
    L.platforms.push({ x: (x0 + x1) / 2, y: GROUND_Y - 268, prop: "plat_float" });
  }
  L.hearts.push({ x: 1050, y: GROUND_Y - 290 }, { x: 1400, y: GROUND_Y - 40 });
  L.arena = { x0, x1 };
  L.portal = { x: (x0 + x1) / 2, y: GROUND_Y };
  L.width = x1 + 200;
  return L;
}

/** Checkpoints at roughly a third and two thirds, on open ground away from puzzles. */
function pickCheckpoints(L: LevelDef): Spot[] {
  const busy = [...L.walls.map((w) => w.x), ...L.crates.map((c) => c.x), ...L.springs.map((s) => s.x), ...L.spikes.map((s) => s.x)];
  const spots = L.ground
    .filter((s) => s.x1 - s.x0 >= 600 && s.x0 > 1000)
    .map((s) => ({ x: s.x0 + 120, y: s.y }))
    .filter((c) => !busy.some((b) => Math.abs(b - c.x) < 220));
  const out: Spot[] = [];
  for (const f of [0.33, 0.66]) {
    const want = L.width * f;
    let best: Spot | undefined;
    for (const s of spots) if (!out.includes(s) && (!best || Math.abs(s.x - want) < Math.abs(best.x - want))) best = s;
    if (best) out.push(best);
  }
  return out.sort((a, b) => a.x - b.x);
}

/** The ground stretch under x (with `margin` px kept clear of its edges). */
export function groundAt(ground: Segment[], x: number, margin = 0) {
  return ground.find((s) => x >= s.x0 + margin && x <= s.x1 - margin);
}

export function groundY(ground: Segment[], x: number, margin = 0): number | null {
  return groundAt(ground, x, margin)?.y ?? null;
}


/** Chapter 14 PRUEBA — The Pearl Lagoon (Angelo 2026-12-27).
 * Chapter nuevo completo que continua el juego (no rebuild). Dos stages
 * hand-laid, arte cap.7 reusado, 0 sprites nuevos, Angely intacta.
 * F21 burbuja es la mecanica central: cada vent sube a plataforma alta
 * opcional (corazon/gema) y el suelo siempre sigue abierto al portal —
 * fallar la burbuja nunca bloquea el level. */
function buildPearlLagoon(info: LevelInfo): LevelDef {
  const L = emptyLevel("run");
  const g = (x0: number, x1: number, y: number) => L.ground.push({ x0, x1, y });
  if (info.stage === 1) {
    // 14-1 Clam Cove: intro burbuja -> hops/spikes -> burbuja alta -> portal.
    g(-200, 8600, GROUND_Y);
    L.signs.push({ x: 500, y: 110, text: "THE PEARL LAGOON" });
    L.platforms.push(
      { x: 1100, y: GROUND_Y - 125, prop: "plat_log" },
      { x: 1500, y: GROUND_Y - 240, prop: "plat_float" },
    );
    L.hearts.push({ x: 1500, y: GROUND_Y - 300 });
    // Burbuja 1 (tutorial): sube, guia derecha, JUMP revienta a plataforma.
    L.bubbleVents.push({ x: 2100, y: GROUND_Y, topY: 185, coralX: 2330 });
    L.platforms.push({ x: 2500, y: GROUND_Y - 300, prop: "plat_float" });
    L.hearts.push({ x: 2500, y: GROUND_Y - 360 });
    L.checkpoints.push({ x: 3000, y: GROUND_Y });
    L.spikes.push({ x: 3600, y: GROUND_Y }, { x: 4300, y: GROUND_Y });
    L.platforms.push(
      { x: 3600, y: GROUND_Y - 135, prop: "plat_medium" },
      { x: 4300, y: GROUND_Y - 135, prop: "plat_medium" },
      { x: 4950, y: GROUND_Y - 125, prop: "plat_log" },
    );
    L.springs.push({ x: 5400, y: GROUND_Y });
    L.walls.push({ x: 5580, y: GROUND_Y, blocks: 3 });
    L.checkpoints.push({ x: 5900, y: GROUND_Y });
    // Burbuja 2: mas alta, corazon arriba.
    L.bubbleVents.push({ x: 6500, y: GROUND_Y, topY: 150, coralX: 6730 });
    L.platforms.push({ x: 6900, y: GROUND_Y - 330, prop: "plat_float" });
    L.hearts.push({ x: 6900, y: GROUND_Y - 390 });
    L.portal = { x: 7900, y: GROUND_Y };
    L.width = 8300;
    return L;
  }
  // 14-2 Pearl Falls: 6 gemas, 3 en suelo/plataformas, 3 via burbuja.
  g(-200, 10200, GROUND_Y);
  L.signs.push({ x: 500, y: 110, text: "PEARL FALLS" });
  L.gems.push({ x: 1200, y: GROUND_Y - 60 });
  L.platforms.push(
    { x: 1800, y: GROUND_Y - 125, prop: "plat_log" },
    { x: 2200, y: GROUND_Y - 240, prop: "plat_float" },
  );
  L.gems.push({ x: 2200, y: GROUND_Y - 300 });
  L.bubbleVents.push({ x: 2900, y: GROUND_Y, topY: 170, coralX: 3130 });
  L.platforms.push({ x: 3300, y: GROUND_Y - 315, prop: "plat_float" });
  L.gems.push({ x: 3300, y: GROUND_Y - 375 });
  L.checkpoints.push({ x: 3800, y: GROUND_Y });
  L.spikes.push({ x: 4400, y: GROUND_Y }, { x: 5100, y: GROUND_Y }, { x: 5800, y: GROUND_Y });
  L.platforms.push(
    { x: 4400, y: GROUND_Y - 135, prop: "plat_medium" },
    { x: 5100, y: GROUND_Y - 135, prop: "plat_medium" },
    { x: 5800, y: GROUND_Y - 135, prop: "plat_medium" },
  );
  L.gems.push({ x: 5100, y: GROUND_Y - 195 });
  L.mines.push({ x: 6400, y: GROUND_Y - 180, dx: 160, dy: 0, period: 2.8, phase: 0 });
  L.checkpoints.push({ x: 6800, y: GROUND_Y });
  L.bubbleVents.push({ x: 7300, y: GROUND_Y, topY: 150, coralX: 7530 });
  L.platforms.push({ x: 7700, y: GROUND_Y - 330, prop: "plat_float" });
  L.gems.push({ x: 7700, y: GROUND_Y - 390 });
  L.springs.push({ x: 8300, y: GROUND_Y });
  L.walls.push({ x: 8480, y: GROUND_Y, blocks: 3 });
  L.bubbleVents.push({ x: 8900, y: GROUND_Y, topY: 170, coralX: 9130 });
  L.platforms.push({ x: 9300, y: GROUND_Y - 315, prop: "plat_float" });
  L.gems.push({ x: 9300, y: GROUND_Y - 375 });
  L.hearts.push({ x: 6800, y: GROUND_Y - 60 });
  L.portal = { x: 9800, y: GROUND_Y };
  L.width = 10100;
  return L;
}


/** Chapter 15 PRUEBA — Twin Light Doors (Angelo 2026-12-28).
 * Dry run on Moonlit Ruins art (ch2): bg2/props _2/enemies ch2, no water,
 * no swim art. F22 doors are optional secrets; ground path to portal
 * always open. */
function buildTwinLightDoors(info: LevelInfo): LevelDef {
  const L = emptyLevel("run");
  const g = (x0: number, x1: number, y: number) => L.ground.push({ x0, x1, y });
  if (info.stage === 1) {
    g(-200, 8600, GROUND_Y);
    L.signs.push({ x: 500, y: 110, text: "TWIN LIGHT DOORS" });
    L.platforms.push({ x: 1200, y: GROUND_Y - 125, prop: "plat_log" }, { x: 1600, y: GROUND_Y - 240, prop: "plat_float" });
    L.hearts.push({ x: 1600, y: GROUND_Y - 300 });
    // Door pair 1 (tutorial): ground A -> high platform B, secret heart.
    L.twinDoors.push({ ax: 2300, ay: GROUND_Y, bx: 2850, by: GROUND_Y - 300 , symbol: "star"});
    L.platforms.push({ x: 2850, y: GROUND_Y - 300, prop: "plat_float" });
    L.hearts.push({ x: 2850, y: GROUND_Y - 360 });
    L.checkpoints.push({ x: 3400, y: GROUND_Y });
    L.spikes.push({ x: 4000, y: GROUND_Y }, { x: 4700, y: GROUND_Y });
    L.platforms.push({ x: 4000, y: GROUND_Y - 135, prop: "plat_medium" }, { x: 4700, y: GROUND_Y - 135, prop: "plat_medium" });
    L.springs.push({ x: 5400, y: GROUND_Y });
    L.walls.push({ x: 5580, y: GROUND_Y, blocks: 3 });
    L.checkpoints.push({ x: 6000, y: GROUND_Y });
    // Door pair 2: ground A -> high B heart, drop back to ground.
    L.twinDoors.push({ ax: 6600, ay: GROUND_Y, bx: 7150, by: GROUND_Y - 330 , symbol: "moon"});
    L.platforms.push({ x: 7150, y: GROUND_Y - 330, prop: "plat_float" });
    L.hearts.push({ x: 7150, y: GROUND_Y - 390 });
    L.portal = { x: 7900, y: GROUND_Y };
    L.width = 8300;
    return L;
  }
  // 15-2: 6 gems, 3 ground/platform, 3 via twin doors (retryable).
  g(-200, 10200, GROUND_Y);
  L.signs.push({ x: 500, y: 110, text: "TWIN STAR VAULT" });
  L.gems.push({ x: 1200, y: GROUND_Y - 60 });
  L.platforms.push({ x: 1800, y: GROUND_Y - 125, prop: "plat_log" }, { x: 2200, y: GROUND_Y - 240, prop: "plat_float" });
  L.gems.push({ x: 2200, y: GROUND_Y - 300 });
  L.twinDoors.push({ ax: 2900, ay: GROUND_Y, bx: 3450, by: GROUND_Y - 315 , symbol: "star"});
  L.platforms.push({ x: 3450, y: GROUND_Y - 315, prop: "plat_float" });
  L.gems.push({ x: 3450, y: GROUND_Y - 375 });
  L.checkpoints.push({ x: 4000, y: GROUND_Y });
  L.spikes.push({ x: 4600, y: GROUND_Y }, { x: 5300, y: GROUND_Y }, { x: 6000, y: GROUND_Y });
  L.platforms.push({ x: 4600, y: GROUND_Y - 135, prop: "plat_medium" }, { x: 5300, y: GROUND_Y - 135, prop: "plat_medium" }, { x: 6000, y: GROUND_Y - 135, prop: "plat_medium" });
  L.gems.push({ x: 5300, y: GROUND_Y - 195 });
  L.checkpoints.push({ x: 6700, y: GROUND_Y });
  L.twinDoors.push({ ax: 7200, ay: GROUND_Y, bx: 7750, by: GROUND_Y - 330 , symbol: "moon"});
  L.platforms.push({ x: 7750, y: GROUND_Y - 330, prop: "plat_float" });
  L.gems.push({ x: 7750, y: GROUND_Y - 390 });
  L.springs.push({ x: 8400, y: GROUND_Y });
  L.walls.push({ x: 8580, y: GROUND_Y, blocks: 3 });
  L.twinDoors.push({ ax: 9000, ay: GROUND_Y, bx: 9400, by: GROUND_Y - 315 , symbol: "heart"});
  L.platforms.push({ x: 9400, y: GROUND_Y - 315, prop: "plat_float" });
  L.gems.push({ x: 9400, y: GROUND_Y - 375 });
  L.hearts.push({ x: 6700, y: GROUND_Y - 60 });
  L.portal = { x: 9800, y: GROUND_Y };
  L.width = 10100;
  return L;
}


/** Chapter 16 PRUEBA — The Blooming Vine Bridge (Angelo 2026-12-28).
 * Dry run on Enchanted Forest art (ch1): bg1/ground_1/plat_*_1/spikes_1/
 * block_1/enemies ch1/music_forest, 0 new sprites, Angely untouched.
 * Medium coherence: surface forest, run on dry ground/deck. Caveat: bg1
 * has a distant background waterfall — scenery only, no water gameplay,
 * no swim art, nothing underwater.
 * F23: real ravines (720px gaps, far past her ~200px jump). Checkpoint
 * before each required bridge. Falling is SAFE: a lower floor catches her
 * (no heart loss) with a secret heart and a ladder back up the start side;
 * the far side is walled by the next ground body, so the bridge stays the
 * only way across. Grown bridges never retract. */
function buildBloomingVineBridge(info: LevelInfo): LevelDef {
  const L = emptyLevel("run");
  L.bottom = 500; // lower safe floors at GROUND_Y+500 (ch11/12 pattern)
  const g = (x0: number, x1: number, y: number) => L.ground.push({ x0, x1, y });
  const LOW = GROUND_Y + 500;
  if (info.stage === 1) {
    // 16-1 Seedling Crossing (reach): intro hops -> ladder gap -> seed ->
    // required bridge over ravine -> spikes/spring -> optional raised
    // bridge over spikes (secret heart) -> portal. Ground path under the
    // optional bridge stays open; it never blocks the portal.
    g(-200, 2400, GROUND_Y);
    L.signs.push({ x: 500, y: 110, text: "THE BLOOMING VINE BRIDGE" });
    L.platforms.push({ x: 1200, y: GROUND_Y - 125, prop: "plat_log" }, { x: 1600, y: GROUND_Y - 240, prop: "plat_float" });
    L.hearts.push({ x: 1600, y: GROUND_Y - 300 });
    // Ladder gap (recovery from the lower floor) + one-way tops.
    L.ladders.push({ x: 2500, yTop: GROUND_Y, yBottom: LOW });
    L.platforms.push({ x: 2500, y: GROUND_Y, prop: "plat_float" }, { x: 2644, y: GROUND_Y, prop: "plat_float" });
    g(2720, 3220, GROUND_Y);
    L.checkpoints.push({ x: 2900, y: GROUND_Y });
    // Required bridge: seed mound on the left edge, pink flower far side.
    L.vineBridges.push({ seedX: 3100, seedY: GROUND_Y, x0: 3220, x1: 3940, y: GROUND_Y });
    g(3940, 8600, GROUND_Y);
    // Safe lower floor under the ravine: secret heart, ladder back up.
    g(2300, 4100, LOW);
    L.hearts.push({ x: 3580, y: LOW - 50 });
    L.checkpoints.push({ x: 4100, y: GROUND_Y });
    L.spikes.push({ x: 4600, y: GROUND_Y }, { x: 5300, y: GROUND_Y });
    L.platforms.push({ x: 4600, y: GROUND_Y - 135, prop: "plat_medium" }, { x: 5300, y: GROUND_Y - 135, prop: "plat_medium" });
    L.springs.push({ x: 5800, y: GROUND_Y });
    L.walls.push({ x: 5980, y: GROUND_Y, blocks: 3 });
    L.checkpoints.push({ x: 6300, y: GROUND_Y });
    // Optional raised bridge over a spike bed: secret heart above deck.
    L.spikes.push({ x: 6850, y: GROUND_Y }, { x: 7150, y: GROUND_Y });
    L.vineBridges.push({ seedX: 6520, seedY: GROUND_Y, x0: 6600, x1: 7400, y: GROUND_Y - 70 });
    L.hearts.push({ x: 7000, y: GROUND_Y - 130 });
    L.portal = { x: 8000, y: GROUND_Y };
    L.width = 8400;
    return L;
  }
  // 16-2 The Great Bloom: 6 gems, all on main/retryable paths (bridges
  // stay grown, so a missed bridge gem can always be re-crossed for).
  // Secrets are hearts (lower floors + optional raised bridge), never a
  // required gem, so the portal goal is never unfairly blocked.
  g(-200, 2400, GROUND_Y);
  L.signs.push({ x: 500, y: 110, text: "THE GREAT BLOOM" });
  L.gems.push({ x: 1200, y: GROUND_Y - 60 });
  L.platforms.push({ x: 1650, y: GROUND_Y - 125, prop: "plat_log" }, { x: 2000, y: GROUND_Y - 240, prop: "plat_float" });
  L.gems.push({ x: 2000, y: GROUND_Y - 300 });
  L.ladders.push({ x: 2500, yTop: GROUND_Y, yBottom: LOW });
  L.platforms.push({ x: 2500, y: GROUND_Y, prop: "plat_float" }, { x: 2644, y: GROUND_Y, prop: "plat_float" });
  g(2720, 3220, GROUND_Y);
  L.checkpoints.push({ x: 2900, y: GROUND_Y });
  L.vineBridges.push({ seedX: 3100, seedY: GROUND_Y, x0: 3220, x1: 3940, y: GROUND_Y });
  L.gems.push({ x: 3580, y: GROUND_Y - 60 }); // over bridge 1, collect crossing
  g(3940, 6100, GROUND_Y);
  g(2300, 4100, LOW);
  L.hearts.push({ x: 3580, y: LOW - 50 }); // secret, safe-fall floor
  L.checkpoints.push({ x: 4100, y: GROUND_Y });
  L.spikes.push({ x: 4600, y: GROUND_Y }, { x: 5200, y: GROUND_Y }, { x: 5800, y: GROUND_Y });
  L.platforms.push({ x: 4600, y: GROUND_Y - 135, prop: "plat_medium" }, { x: 5200, y: GROUND_Y - 135, prop: "plat_medium" }, { x: 5800, y: GROUND_Y - 135, prop: "plat_medium" });
  L.gems.push({ x: 5200, y: GROUND_Y - 195 });
  // Second ravine, same recovery pattern.
  L.ladders.push({ x: 6200, yTop: GROUND_Y, yBottom: LOW });
  L.platforms.push({ x: 6200, y: GROUND_Y, prop: "plat_float" }, { x: 6344, y: GROUND_Y, prop: "plat_float" });
  g(6420, 6920, GROUND_Y);
  L.checkpoints.push({ x: 6600, y: GROUND_Y });
  L.vineBridges.push({ seedX: 6800, seedY: GROUND_Y, x0: 6920, x1: 7640, y: GROUND_Y });
  L.gems.push({ x: 7280, y: GROUND_Y - 60 }); // over bridge 2
  g(7640, 10800, GROUND_Y);
  g(6000, 7800, LOW);
  L.hearts.push({ x: 7280, y: LOW - 50 }); // secret, safe-fall floor
  L.checkpoints.push({ x: 7800, y: GROUND_Y });
  L.springs.push({ x: 8200, y: GROUND_Y });
  L.walls.push({ x: 8380, y: GROUND_Y, blocks: 3 });
  L.platforms.push({ x: 8750, y: GROUND_Y - 125, prop: "plat_log" });
  L.gems.push({ x: 8750, y: GROUND_Y - 185 });
  // Optional raised bridge over spikes: secret heart, ground stays open.
  L.spikes.push({ x: 9450, y: GROUND_Y }, { x: 9750, y: GROUND_Y });
  L.vineBridges.push({ seedX: 9120, seedY: GROUND_Y, x0: 9200, x1: 10000, y: GROUND_Y - 70 });
  L.hearts.push({ x: 9600, y: GROUND_Y - 130 });
  L.portal = { x: 10400, y: GROUND_Y };
  L.width = 10800;
  return L;
}


/** Chapter 17 PRUEBA — The Firefly Hollow (Angelo 2026-12-28).
 * Dry run, Moonlit Ruins art (ch2), 0 new sprites, Angely untouched.
 * F24: dark stretches, halo always on Angely, firefly path = safe route
 * up platforms to secret heart / gems. Ground stays walkable under the
 * path (spikes off-path punish blind running, checkpoint before each
 * dark stretch, secret optional, portal/goal never blocked). */
function buildFireflyHollow(info: LevelInfo): LevelDef {
  const L = emptyLevel("run");
  const g = (x0: number, x1: number, y: number) => L.ground.push({ x0, x1, y });
  if (info.stage === 1) {
    g(-200, 8600, GROUND_Y);
    L.signs.push({ x: 500, y: 110, text: "THE FIREFLY HOLLOW" });
    L.platforms.push({ x: 1200, y: GROUND_Y - 125, prop: "plat_log" }, { x: 1600, y: GROUND_Y - 240, prop: "plat_float" });
    L.hearts.push({ x: 1600, y: GROUND_Y - 300 });
    L.checkpoints.push({ x: 2300, y: GROUND_Y });
    // Dark stretch 1: fireflies climb platforms to secret heart, then down.
    const path1 = [2650, 3050, 3450, 3850, 4250, 4650].map((x, i) => ({ x, y: GROUND_Y - [70, 195, 310, 310, 195, 70][i] }));
    L.darkZones.push({ x0: 2600, x1: 5200, path: path1 });
    L.platforms.push(
      { x: 3050, y: GROUND_Y - 125, prop: "plat_log" },
      { x: 3450, y: GROUND_Y - 240, prop: "plat_float" },
      { x: 3850, y: GROUND_Y - 240, prop: "plat_float" },
      { x: 4250, y: GROUND_Y - 125, prop: "plat_log" },
    );
    L.hearts.push({ x: 3650, y: GROUND_Y - 300 }); // secret, firefly path
    L.spikes.push({ x: 3250, y: GROUND_Y }, { x: 4050, y: GROUND_Y }, { x: 4850, y: GROUND_Y });
    L.checkpoints.push({ x: 5400, y: GROUND_Y });
    L.spikes.push({ x: 6000, y: GROUND_Y });
    L.platforms.push({ x: 6000, y: GROUND_Y - 135, prop: "plat_medium" });
    L.springs.push({ x: 6500, y: GROUND_Y });
    L.walls.push({ x: 6680, y: GROUND_Y, blocks: 3 });
    L.portal = { x: 7600, y: GROUND_Y };
    L.width = 8000;
    return L;
  }
  // 17-2: 6 gems — 2 lit, 2 on firefly paths, 2 lit high. Hearts secret.
  g(-200, 11200, GROUND_Y);
  L.signs.push({ x: 500, y: 110, text: "THE DARK HOLLOW" });
  L.gems.push({ x: 1200, y: GROUND_Y - 60 });
  L.platforms.push({ x: 1650, y: GROUND_Y - 125, prop: "plat_log" }, { x: 2000, y: GROUND_Y - 240, prop: "plat_float" });
  L.gems.push({ x: 2000, y: GROUND_Y - 300 });
  L.checkpoints.push({ x: 2400, y: GROUND_Y });
  const pathA = [2750, 3150, 3550, 3950, 4350].map((x, i) => ({ x, y: GROUND_Y - [70, 195, 310, 195, 70][i] }));
  L.darkZones.push({ x0: 2700, x1: 4800, path: pathA });
  L.platforms.push({ x: 3150, y: GROUND_Y - 125, prop: "plat_log" }, { x: 3550, y: GROUND_Y - 240, prop: "plat_float" }, { x: 3950, y: GROUND_Y - 125, prop: "plat_log" });
  L.gems.push({ x: 3550, y: GROUND_Y - 300 }); // firefly path gem
  L.spikes.push({ x: 3350, y: GROUND_Y }, { x: 4150, y: GROUND_Y });
  L.checkpoints.push({ x: 5000, y: GROUND_Y });
  L.spikes.push({ x: 5600, y: GROUND_Y }, { x: 6200, y: GROUND_Y });
  L.platforms.push({ x: 5600, y: GROUND_Y - 135, prop: "plat_medium" }, { x: 6200, y: GROUND_Y - 135, prop: "plat_medium" });
  L.gems.push({ x: 6200, y: GROUND_Y - 195 });
  L.springs.push({ x: 6700, y: GROUND_Y });
  L.walls.push({ x: 6880, y: GROUND_Y, blocks: 3 });
  L.checkpoints.push({ x: 7200, y: GROUND_Y });
  const pathB = [7550, 7950, 8350, 8750, 9150].map((x, i) => ({ x, y: GROUND_Y - [70, 195, 310, 195, 70][i] }));
  L.darkZones.push({ x0: 7500, x1: 9600, path: pathB });
  L.platforms.push({ x: 7950, y: GROUND_Y - 125, prop: "plat_log" }, { x: 8350, y: GROUND_Y - 240, prop: "plat_float" }, { x: 8750, y: GROUND_Y - 125, prop: "plat_log" });
  L.gems.push({ x: 8350, y: GROUND_Y - 300 }); // firefly path gem
  L.hearts.push({ x: 7950, y: GROUND_Y - 185 }); // secret
  L.spikes.push({ x: 8150, y: GROUND_Y }, { x: 8950, y: GROUND_Y });
  L.checkpoints.push({ x: 9800, y: GROUND_Y });
  L.platforms.push({ x: 10200, y: GROUND_Y - 125, prop: "plat_log" });
  L.gems.push({ x: 10200, y: GROUND_Y - 185 });
  L.portal = { x: 10600, y: GROUND_Y };
  L.width = 11000;
  return L;
}


/** Chapter 18 PRUEBA — The Mirror of Light (Angelo 2026-12-30).
 * Dry run, forest art (ch1), 0 new sprites, Angely untouched.
 * F26: hit mirrors with ACTION, each hit turns one 45-degree step.
 * 18-1 teaches with 2 mirrors (one hit each). 18-2: 3-mirror puzzle,
 * gems lit around it. Secret heart optional, portal never blocked. */
function buildMirrorOfLight(info: LevelInfo): LevelDef {
  const L = emptyLevel("run");
  const g = (x0: number, x1: number, y: number) => L.ground.push({ x0, x1, y });
  if (info.stage === 1) {
    g(-200, 8600, GROUND_Y);
    L.signs.push({ x: 500, y: 110, text: "THE MIRROR OF LIGHT" });
    L.platforms.push({ x: 1200, y: GROUND_Y - 125, prop: "plat_log" }, { x: 1600, y: GROUND_Y - 240, prop: "plat_float" });
    L.hearts.push({ x: 1600, y: GROUND_Y - 300 });
    L.checkpoints.push({ x: 2300, y: GROUND_Y });
    // Puzzle: beam east -> M1 up -> M2 east -> crystal. Both mirrors
    // start one step off; one ACTION hit each solves it.
    L.mirrorPuzzles.push({
      srcX: 2600, srcY: GROUND_Y - 120,
      mirrors: [
        { x: 3400, y: GROUND_Y - 120, step: 2 },
        { x: 3400, y: GROUND_Y - 360, step: 2 },
      ],
      crystalX: 4300, crystalY: GROUND_Y - 360,
      heartX: 4300, heartY: GROUND_Y - 60,
    });
    L.platforms.push(
      { x: 3400, y: GROUND_Y - 245, prop: "plat_float" },
      { x: 3850, y: GROUND_Y - 245, prop: "plat_log" },
      { x: 4300, y: GROUND_Y - 245, prop: "plat_float" },
    );
    L.spikes.push({ x: 4700, y: GROUND_Y });
    L.checkpoints.push({ x: 5100, y: GROUND_Y });
    L.platforms.push({ x: 5600, y: GROUND_Y - 135, prop: "plat_medium" });
    L.spikes.push({ x: 5600, y: GROUND_Y });
    L.springs.push({ x: 6100, y: GROUND_Y });
    L.walls.push({ x: 6280, y: GROUND_Y, blocks: 3 });
    L.portal = { x: 7200, y: GROUND_Y };
    L.width = 7600;
    return L;
  }
  // 18-2: 6 gems lit; 3-mirror puzzle (east -> down -> east -> up).
  g(-200, 11200, GROUND_Y);
  L.signs.push({ x: 500, y: 110, text: "THE SUN CRYSTAL" });
  L.gems.push({ x: 1200, y: GROUND_Y - 60 });
  L.platforms.push({ x: 1650, y: GROUND_Y - 125, prop: "plat_log" }, { x: 2000, y: GROUND_Y - 240, prop: "plat_float" });
  L.gems.push({ x: 2000, y: GROUND_Y - 300 });
  L.checkpoints.push({ x: 2400, y: GROUND_Y });
  L.mirrorPuzzles.push({
    srcX: 2700, srcY: GROUND_Y - 120,
    mirrors: [
      { x: 3500, y: GROUND_Y - 120, step: 2 },
      { x: 3500, y: GROUND_Y - 360, step: 2 },
      { x: 4400, y: GROUND_Y - 360, step: 0 },
    ],
    crystalX: 4400, crystalY: GROUND_Y - 120,
    heartX: 4850, heartY: GROUND_Y - 60,
  });
  L.platforms.push(
    { x: 3500, y: GROUND_Y - 245, prop: "plat_float" },
    { x: 3950, y: GROUND_Y - 245, prop: "plat_log" },
    { x: 4400, y: GROUND_Y - 245, prop: "plat_float" },
  );
  L.gems.push({ x: 3950, y: GROUND_Y - 305 });
  L.checkpoints.push({ x: 5200, y: GROUND_Y });
  L.spikes.push({ x: 5600, y: GROUND_Y }, { x: 6200, y: GROUND_Y });
  L.platforms.push({ x: 5600, y: GROUND_Y - 135, prop: "plat_medium" }, { x: 6200, y: GROUND_Y - 135, prop: "plat_medium" });
  L.gems.push({ x: 6200, y: GROUND_Y - 195 });
  L.springs.push({ x: 6700, y: GROUND_Y });
  L.walls.push({ x: 6880, y: GROUND_Y, blocks: 3 });
  L.checkpoints.push({ x: 7300, y: GROUND_Y });
  L.platforms.push({ x: 7900, y: GROUND_Y - 125, prop: "plat_log" }, { x: 8250, y: GROUND_Y - 240, prop: "plat_float" });
  L.gems.push({ x: 8250, y: GROUND_Y - 300 });
  L.hearts.push({ x: 7900, y: GROUND_Y - 185 });
  L.gems.push({ x: 8750, y: GROUND_Y - 60 });
  L.portal = { x: 9200, y: GROUND_Y };
  L.width = 9600;
  return L;
}


/** Chapter 20 PRUEBA — The Baby Parade (Angelo 2026-12-30).
 * TODO nuevo: festival meadow art, babies + hedgehog new, no reuse.
 * Walk by a baby -> follows in line; bring all home -> they sing,
 * hedgehog rolls aside, flower door opens. No punishment. */

/** Chapter 21 PRUEBA — The Golden Crank (Angelo 2026-12-31).
 * F29 chapter nuevo TODO nuevo: valle engranajes/molinos, arte nuevo,
 * puentes manivela que bajan girando. Caer = piso bajo + resorte. */
function buildGoldenCrank(info: LevelInfo): LevelDef {
  const L = emptyLevel("run");
  const g = (x0: number, x1: number, y: number) => L.ground.push({ x0, x1, y });
  const pit = (x0: number, x1: number) => {
    g(x0, x1, GROUND_Y + 64); // safe low floor
    L.springs.push({ x: (x0 + x1) / 2, y: GROUND_Y + 64 });
    L.crankBridges.push({ crankX: x0 - 150, x0, x1, y: GROUND_Y });
  };
  if (info.stage === 1) {
    L.signs.push({ x: 500, y: 110, text: "THE GOLDEN CRANK" });
    g(-200, 3000, GROUND_Y);
    L.platforms.push({ x: 1400, y: GROUND_Y - 125, prop: "plat_log" }, { x: 1800, y: GROUND_Y - 240, prop: "plat_float" });
    L.hearts.push({ x: 1800, y: GROUND_Y - 300 });
    L.checkpoints.push({ x: 2400, y: GROUND_Y });
    pit(3000, 3460);
    g(3460, 6200, GROUND_Y);
    L.checkpoints.push({ x: 3900, y: GROUND_Y });
    L.platforms.push({ x: 4700, y: GROUND_Y - 125, prop: "plat_log" }, { x: 5100, y: GROUND_Y - 240, prop: "plat_float" });
    L.hearts.push({ x: 5100, y: GROUND_Y - 300 });
    pit(6200, 6660);
    g(6660, 9300, GROUND_Y);
    L.checkpoints.push({ x: 7100, y: GROUND_Y });
    L.portal = { x: 8750, y: GROUND_Y };
    L.width = 9300;
    return L;
  }
  L.signs.push({ x: 500, y: 110, text: "WINDMILL CROSSING" });
  g(-200, 3200, GROUND_Y);
  L.gems.push({ x: 1200, y: GROUND_Y - 60 });
  L.platforms.push({ x: 1650, y: GROUND_Y - 125, prop: "plat_log" }, { x: 2050, y: GROUND_Y - 240, prop: "plat_float" });
  L.gems.push({ x: 2050, y: GROUND_Y - 300 });
  L.checkpoints.push({ x: 2600, y: GROUND_Y });
  pit(3200, 3660);
  g(3660, 6600, GROUND_Y);
  L.gems.push({ x: 4200, y: GROUND_Y - 60 });
  L.checkpoints.push({ x: 4500, y: GROUND_Y });
  L.platforms.push({ x: 5200, y: GROUND_Y - 125, prop: "plat_log" }, { x: 5600, y: GROUND_Y - 240, prop: "plat_float" });
  L.gems.push({ x: 5600, y: GROUND_Y - 300 });
  pit(6600, 7060);
  g(7060, 10200, GROUND_Y);
  L.gems.push({ x: 7600, y: GROUND_Y - 60 });
  L.checkpoints.push({ x: 7900, y: GROUND_Y });
  L.platforms.push({ x: 8700, y: GROUND_Y - 125, prop: "plat_log" }, { x: 9100, y: GROUND_Y - 240, prop: "plat_float" });
  L.gems.push({ x: 9100, y: GROUND_Y - 300 });
  L.hearts.push({ x: 8700, y: GROUND_Y - 185 });
  L.portal = { x: 9700, y: GROUND_Y };
  L.width = 10200;
  return L;
}

function buildBabyParade(info: LevelInfo): LevelDef {
  const L = emptyLevel("run");
  const g = (x0: number, x1: number, y: number) => L.ground.push({ x0, x1, y });
  if (info.stage === 1) {
    g(-200, 8200, GROUND_Y);
    L.signs.push({ x: 500, y: 110, text: "THE BABY PARADE" });
    L.platforms.push({ x: 1500, y: GROUND_Y - 125, prop: "plat_log" }, { x: 1900, y: GROUND_Y - 240, prop: "plat_float" });
    L.hearts.push({ x: 1900, y: GROUND_Y - 300 });
    L.checkpoints.push({ x: 2400, y: GROUND_Y });
    L.parades.push({
      babies: [{ x: 2900, kind: "duck" }, { x: 3700, kind: "bunny" }, { x: 4500, kind: "kitty" }],
      hedgehogs: [{ x: 5400 }],
      homeX: 6200, doorX: 7000,
    });
    L.checkpoints.push({ x: 6400, y: GROUND_Y });
    L.portal = { x: 7700, y: GROUND_Y };
    L.width = 8200;
    return L;
  }
  g(-200, 11800, GROUND_Y);
  L.signs.push({ x: 500, y: 110, text: "FESTIVAL PARADE" });
  L.gems.push({ x: 1200, y: GROUND_Y - 60 });
  L.platforms.push({ x: 1650, y: GROUND_Y - 125, prop: "plat_log" }, { x: 2050, y: GROUND_Y - 240, prop: "plat_float" });
  L.gems.push({ x: 2050, y: GROUND_Y - 300 });
  L.checkpoints.push({ x: 2600, y: GROUND_Y });
  L.parades.push({
    babies: [
      { x: 3100, kind: "duck" }, { x: 3900, kind: "bunny" }, { x: 4700, kind: "kitty" },
      { x: 5600, kind: "duck" }, { x: 6500, kind: "bunny" },
    ],
    hedgehogs: [{ x: 5200 }, { x: 7300 }],
    homeX: 8400, doorX: 9400,
  });
  L.gems.push({ x: 7600, y: GROUND_Y - 60 });
  L.checkpoints.push({ x: 8700, y: GROUND_Y });
  L.platforms.push({ x: 9900, y: GROUND_Y - 125, prop: "plat_log" }, { x: 10300, y: GROUND_Y - 240, prop: "plat_float" });
  L.gems.push({ x: 10300, y: GROUND_Y - 300 }, { x: 10800, y: GROUND_Y - 60 });
  L.hearts.push({ x: 9900, y: GROUND_Y - 185 });
  L.portal = { x: 11200, y: GROUND_Y };
  L.width = 11800;
  return L;
}

/** Chapter 19 PRUEBA — The Crystal Minecart (Angelo 2026-12-30).
 * "Hay q hacer un chapter completamente asi": both stages are cart rides.
 * Cave art (ch3), 0 new sprites, Angely untouched. Walk into cart, slope
 * speed, JUMP = cart jump over missing rail, fall = safe floor below. */
function buildCrystalMinecart(info: LevelInfo): LevelDef {
  const L = emptyLevel("run");
  const g = (x0: number, x1: number, y: number) => L.ground.push({ x0, x1, y });
  const P = (x: number, dy: number) => ({ x, y: GROUND_Y + dy });
  if (info.stage === 1) {
    g(-200, 9200, GROUND_Y);
    L.signs.push({ x: 500, y: 110, text: "THE CRYSTAL MINECART" });
    L.platforms.push({ x: 1200, y: GROUND_Y - 125, prop: "plat_log" }, { x: 1600, y: GROUND_Y - 240, prop: "plat_float" });
    L.hearts.push({ x: 1600, y: GROUND_Y - 300 });
    L.checkpoints.push({ x: 2100, y: GROUND_Y });
    // Ride 1 (teach): down fast, up slow, one missing-rail gap.
    L.minecarts.push({
      points: [P(2500,-90), P(3200,-70), P(3900,-110), P(4600,-110), P(5300,-70), P(5900,-90)],
      gaps: [{ x0: 4100, x1: 4400 }],
    });
    for (const x of [2900, 3550, 4950, 5600]) L.spikes.push({ x, y: GROUND_Y });
    L.hearts.push({ x: 4250, y: GROUND_Y - 230 }); // over the gap
    L.checkpoints.push({ x: 6300, y: GROUND_Y });
    // Ride 2: steeper, two gaps.
    L.minecarts.push({
      points: [P(6700,-140), P(7300,-70), P(7900,-150), P(8500,-80)],
      gaps: [{ x0: 7500, x1: 7800 }],
    });
    for (const x of [7000, 8200]) L.spikes.push({ x, y: GROUND_Y });
    L.portal = { x: 8950, y: GROUND_Y };
    L.width = 9300;
    return L;
  }
  // 19-2: 6 gems, three rides, wider gaps.
  g(-200, 12400, GROUND_Y);
  L.signs.push({ x: 500, y: 110, text: "CRYSTAL RAILS" });
  L.gems.push({ x: 1200, y: GROUND_Y - 60 });
  L.platforms.push({ x: 1650, y: GROUND_Y - 125, prop: "plat_log" }, { x: 2000, y: GROUND_Y - 240, prop: "plat_float" });
  L.gems.push({ x: 2000, y: GROUND_Y - 300 });
  L.checkpoints.push({ x: 2400, y: GROUND_Y });
  L.minecarts.push({
    points: [P(2800,-120), P(3500,-70), P(4200,-140), P(4900,-90), P(5500,-120)],
    gaps: [{ x0: 4400, x1: 4700 }],
  });
  for (const x of [3150, 3850, 5200]) L.spikes.push({ x, y: GROUND_Y });
  L.gems.push({ x: 4550, y: GROUND_Y - 250 });
  L.checkpoints.push({ x: 5900, y: GROUND_Y });
  L.minecarts.push({
    points: [P(6300,-160), P(7000,-70), P(7700,-170), P(8400,-70), P(9000,-90)],
    gaps: [{ x0: 7200, x1: 7500 }, { x0: 8600, x1: 8900 }],
  });
  for (const x of [6650, 8050]) L.spikes.push({ x, y: GROUND_Y });
  L.gems.push({ x: 7350, y: GROUND_Y - 260 }, { x: 8725, y: GROUND_Y - 230 });
  L.checkpoints.push({ x: 9400, y: GROUND_Y });
  L.platforms.push({ x: 9900, y: GROUND_Y - 125, prop: "plat_log" }, { x: 10250, y: GROUND_Y - 240, prop: "plat_float" });
  L.gems.push({ x: 10250, y: GROUND_Y - 300 });
  L.hearts.push({ x: 9900, y: GROUND_Y - 185 });
  L.spikes.push({ x: 11200, y: GROUND_Y });
  L.platforms.push({ x: 11200, y: GROUND_Y - 135, prop: "plat_medium" });
  L.portal = { x: 11800, y: GROUND_Y };
  L.width = 12200;
  return L;
}

/** Chapter de pruebas 13-1 (Angelo 2026-12-24): F15 crystal, wall jump y
 * F7 zipline SOLO aqui, en secciones rotuladas. Levels reales limpios. */
function buildTestChapter(_info: LevelInfo): LevelDef {
  const L = emptyLevel("run");
  L.ground.push({ x0: -200, x1: 7800, y: GROUND_Y });
  L.weapon = { x: 640, y: GROUND_Y - 80, kind: "sword" };
  L.signs.push(
    { x: 500, y: 120, text: "CHAPTER DE PRUEBAS" },
    { x: 1225, y: 120, text: "1 · CRISTAL" },
    { x: 2560, y: 90, text: "2 · WALL JUMP" },
    { x: 4400, y: 110, text: "3 · ZIPLINE" },
    { x: 5900, y: 90, text: "4 · BURBUJA" },
  );
  // 1 crystal door (jumpable, never blocks portal)
  L.crystalDoors.push({ x: 1100, y: GROUND_Y, doorX: 1350 });
  L.hearts.push({ x: 1520, y: GROUND_Y - 40 });
  // 2 wall-jump shaft: two 5-block walls, heart on top
  L.walls.push({ x: 2400, y: GROUND_Y, blocks: 5 }, { x: 2720, y: GROUND_Y, blocks: 5 });
  L.hearts.push({ x: 2720, y: GROUND_Y - 5 * BLOCK_H - 50 });
  L.checkpoints.push({ x: 3100, y: GROUND_Y });
  // 3 zipline with step platforms up to cable start
  L.platforms.push(
    { x: 3450, y: GROUND_Y - 125, prop: "plat_log" },
    { x: 3720, y: GROUND_Y - 240, prop: "plat_float" },
  );
  L.ziplines.push({ x0: 3900, y0: 275, x1: 4900, y1: 365 });
  L.hearts.push({ x: 4750, y: 395 });
  L.checkpoints.push({ x: 5300, y: GROUND_Y });
  // 4 bubble lift: clam vent, ride up, steer right, JUMP pop to platform
  L.bubbleVents.push({ x: 5750, y: GROUND_Y, topY: 185, coralX: 5980 });
  L.platforms.push({ x: 6150, y: GROUND_Y - 300, prop: "plat_float" });
  L.hearts.push({ x: 6150, y: GROUND_Y - 360 });
  L.portal = { x: 6650, y: GROUND_Y };
  L.width = 7050;
  return L;
}
