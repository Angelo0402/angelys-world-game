export const GAME_W = 1280;
export const GAME_H = 576;
export const GROUND_Y = 500;
export const MAX_HEARTS = 5;

/** bg11 (ch11 The Graveyard, Option A "Moonlit Graveyard Ruins", approved 2026-11-13).
 * Exact display sizes, derived from the drift math in GameScene.placeScreenLayers:
 * a layer drifts (displayWidth - GAME_W) px across the whole level, so its
 * effective parallax factor is drift / span, span = level.width - GAME_W
 * (11-1: 16,420; 11-2: 18,420). Display width = GAME_W + f * 18,420 (worst
 * case, 11-2) — the same files serve both levels, so the factor is exact in
 * 11-2 and slightly higher in 11-1. ChatGPT's factors (sky 0.05-0.12, mid
 * 0.25-0.40, fg 0.70-0.90) are NOT all reachable: f=0.70 needs a 14,174px
 * image (8.5x upscale, past the 4096px mobile texture cap); f=0.30 needs
 * 6,806px (past the cap too). Envelope used: sky f=0.08 (in ChatGPT's range),
 * mid f=0.12, fg f=0.14 — still clearly separated. Sources were 1672x941,
 * scaled aspect-preserving (never stretched): sky 1.65x, mid 2.09x, fg 2.30x.
 * ty picks the visible 576px band of each image (the engine shows one fixed
 * band, it does not scroll vertically with the camera): sky 0.05 -> moon +
 * cathedral, mid 0.15 -> abbey + twisted trees, fg 0.55 -> crypt arch +
 * candles + cross. Underground dimming (tint 0x565678) applies to all three. */
export const BG11_SKY = { w: 2754, h: 1550, ty: 0.05 };
export const BG11_MID = { w: 3490, h: 1964, ty: 0.15 };
export const BG11_FG = { w: 3840, h: 2161, ty: 0.55 };

/** bg11 UNDERWORLD (v102, approved 2026-11-17): cave backdrop shown below
 * ground instead of the dimmed surface sky. Same source size as the other
 * bg11 layers (1672x941), same display-size envelope: the cave scene is the
 * main underground layer (mid factor 0.12, band ty 0.15 -> stalactites +
 * crystals), the transparent rocks frame the bottom of the screen (fg
 * factor 0.14, band ty 0.65 -> rock tops start ~260px down the screen, above
 * the floor line, sides only — the middle stays open). The cave art is
 * already dark: NO 0x565678 dimming tint on top of it. */
export const BG11_UNDER = { w: 3490, h: 1964, ty: 0.15 };
export const BG11_UNDER_FG = { w: 3840, h: 2161, ty: 0.65 };

export type ChapterId = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12 | 13 | 14 | 15 | 16 | 17 | 18 | 19 | 20 | 21;
export const LAST_CHAPTER: ChapterId = 21;
/** Chapter de pruebas (Angelo 2026-12-24): features nuevos viven aqui, no en levels reales. */
export const TEST_CHAPTER: ChapterId = 13;
export type MusicTrack =
  | "music_title"
  | "music_forest"
  | "music_ruins"
  | "music_volcano"
  | "music_frozen"
  | "music_shadow"
  | "music_boss"
  | "music_sky"
  | "music_sea"
  | "music_clock"
  | "music_squish"
  | "music_game_over"
  | "music_victory";

export type WeaponId = "sword" | "bow" | "hammer" | "wand" | "ray";
export const WEAPON_ORDER: WeaponId[] = ["sword", "bow", "hammer", "wand", "ray"];
export const WEAPON_NAMES: Record<WeaponId, string> = {
  sword: "Crystal Sword",
  bow: "Star Bow",
  hammer: "Ember Hammer",
  wand: "Star Wand",
  ray: "Bubble Ray",
};

export interface ChapterDef {
  id: ChapterId;
  name: string;
  splash: string;
  background: string;
  music: MusicTrack;
  enemies: string[];
  maxAlive: number;
  spawnEvery: number;
  pitKind: "pit" | "lava";
  /** Ground friction multiplier; below 1 the floor is slippery. */
  grip: number;
  ambient: { color: number; count: number };
  /** Tint applied to enemies, so the final chapter's mixed roster looks shadow-touched. */
  enemyTint?: number;
}

export const CHAPTERS: Record<ChapterId, ChapterDef> = {
  1: {
    id: 1,
    name: "The Enchanted Forest",
    splash: "splash1",
    background: "bg1",
    music: "music_forest",
    enemies: ["mushroom", "beetle", "leafimp", "firefly"],
    maxAlive: 4,
    spawnEvery: 1.7,
    pitKind: "pit",
    grip: 1,
    ambient: { color: 0xfff27a, count: 78 },
  },
  2: {
    id: 2,
    name: "Moonlit Ruins",
    splash: "splash2",
    background: "bg2",
    music: "music_ruins",
    enemies: ["golem", "ghost", "lantern", "skeleton"],
    maxAlive: 4,
    spawnEvery: 1.85,
    pitKind: "pit",
    grip: 1,
    ambient: { color: 0xb9a8ff, count: 90 },
  },
  3: {
    id: 3,
    name: "Volcanic Caves",
    splash: "splash3",
    background: "bg3",
    music: "music_volcano",
    enemies: ["firebat", "lavablob", "crab", "magmagolem"],
    maxAlive: 4,
    spawnEvery: 1.75,
    pitKind: "lava",
    grip: 1,
    ambient: { color: 0xff8a3d, count: 120 },
  },
  4: {
    id: 4,
    name: "Frozen Peaks",
    splash: "splash4",
    background: "bg4",
    music: "music_frozen",
    // Yeti share (Angelo 2026-11-06: "sale mucho yeti"): spawnTick picks
    // uniformly from this list, so duplicates ARE the weighting. Yeti was
    // 1/4 (25%) of ch4 spawns; now 1/10 (10%) — ~60% fewer Yetis. Total
    // spawn flow unchanged (same spawnEvery/maxAlive), so the 12-kill
    // goals in 4-1/4-2 stay reachable.
    enemies: ["frostwolf", "frostwolf", "frostwolf", "icewisp", "icewisp", "icewisp", "penguin", "penguin", "penguin", "yeti"],
    maxAlive: 4,
    spawnEvery: 1.7,
    pitKind: "pit",
    grip: 0.22,
    ambient: { color: 0xe6f6ff, count: 138 },
  },
  5: {
    id: 5,
    name: "The Shadow Castle",
    splash: "splash5",
    background: "bg5",
    music: "music_shadow",
    enemies: ["skeleton", "ghost", "frostwolf", "firebat", "magmagolem", "icewisp", "lavablob", "shardknight", "voidwraith"],
    maxAlive: 4,
    spawnEvery: 1.6,
    pitKind: "pit",
    grip: 1,
    ambient: { color: 0xc59bff, count: 120 },
    enemyTint: 0xd8c4ff,
  },
  6: {
    id: 6,
    name: "The Sky Tower",
    splash: "splash6",
    background: "bg6",
    music: "music_sky",
    enemies: ["stormbird", "thunderimp", "stormbird", "golem"],
    maxAlive: 4,
    spawnEvery: 1.6,
    pitKind: "pit",
    grip: 1,
    ambient: { color: 0xffffff, count: 90 },
  },
  7: {
    id: 7,
    name: "The Sunken Temple",
    splash: "splash7",
    background: "bg7",
    music: "music_sea",
    enemies: ["jellyfish", "anglerfish", "crab", "jellyfish"],
    maxAlive: 4,
    spawnEvery: 1.8,
    pitKind: "pit",
    grip: 1,
    ambient: { color: 0x9ff5ff, count: 102 },
  },
  8: {
    id: 8,
    name: "The Clockwork Desert",
    splash: "splash8",
    background: "bg8",
    music: "music_clock",
    enemies: ["cogmoth", "gearcrab", "sandwisp", "gearcrab"],
    maxAlive: 4,
    spawnEvery: 1.7,
    pitKind: "pit",
    grip: 1,
    ambient: { color: 0xffd27a, count: 108 },
  },
  9: {
    id: 9,
    name: "Squishy Valley",
    splash: "splash9",
    background: "bg9",
    music: "music_squish",
    enemies: ["squish", "blob", "toxic", "squish"],
    maxAlive: 4,
    spawnEvery: 1.7,
    pitKind: "pit",
    grip: 1,
    ambient: { color: 0xffb7e8, count: 90 },
  },
  10: {
    id: 10,
    name: "The Crystal Veil",
    splash: "splash10",
    background: "bg10",
    music: "music_shadow",
    enemies: ["shardknight", "voidwraith", "galaxmaw", "stormgolem", "skeleton", "firebat", "lavablob", "magmagolem"],
    maxAlive: 4,
    spawnEvery: 1.9,
    pitKind: "pit",
    grip: 1,
    ambient: { color: 0xb7a6ff, count: 102 },
  },
  11: {
    id: 11,
    name: "The Graveyard",
    // bg11 integrated (Option A, Moonlit Graveyard Ruins, 3 parallax
    // layers — see BG11_* above). splash11 (2026-12-15, Angelo): own
    // Graveyard loading/thumbnail composed from bg11_sky + bg11_fg —
    // no longer the ch10 splash10 duplicate.
    splash: "splash11",
    background: "bg11_sky",
    music: "music_shadow",
    // PLACEHOLDER ch11 — Angelo delivers zombie/skeleton/bat sprites. Skeleton + ghost are existing types reused as stand-ins.
    enemies: ["skeleton", "ghost"],
    maxAlive: 4,
    spawnEvery: 2.0,
    pitKind: "pit",
    grip: 1,
    ambient: { color: 0x9fb8a0, count: 90 },
  },
  // F13 PRUEBA chapter nuevo (Angelo 2026-12-23 "ok chapter nuevo"): piloto
  // 12-1 reutiliza arte/sonido cap.1 (0 sprites nuevos) hasta arte propio.
  12: {
    id: 12,
    name: "The Pounding Hollow",
    splash: "splash1",
    background: "bg1",
    music: "music_forest",
    enemies: ["mushroom", "beetle", "leafimp", "firefly"],
    maxAlive: 4,
    spawnEvery: 1.9,
    pitKind: "pit",
    grip: 1,
    ambient: { color: 0xfff27a, count: 78 },
  },
  // Chapter 14 PRUEBA (Angelo 2026-12-27): chapter nuevo completo, continua
  // el juego. FIX 2026-12-27: superficie laguna, arte nuevo bg14/ground_14/plat_14/clam14,
  // Angely intacta). F21 burbuja vive aqui, no solo en pruebas 13-1.
  14: {
    id: 14,
    name: "The Pearl Lagoon",
    splash: "splash14",
    background: "bg14",
    music: "music_sea",
    enemies: ["crab", "beetle", "crab", "crab"],
    maxAlive: 4,
    spawnEvery: 1.8,
    pitKind: "pit",
    grip: 1,
    ambient: { color: 0xffe9a8, count: 70 },
  },
  // Chapter 15 PRUEBA (Angelo 2026-12-28): F22 puertas gemelas. Arte seco
  // cap.2 Moonlit Ruins reusado (bg2/splash2/props _2/enemigos cap.2),
  // 0 sprites nuevos, Angely intacta 112px. Medium: run seco, sin agua.
  15: {
    id: 15,
    name: "The Twin Light Doors",
    splash: "splash2",
    background: "bg2",
    music: "music_ruins",
    enemies: ["golem", "ghost", "lantern", "skeleton"],
    maxAlive: 4,
    spawnEvery: 1.85,
    pitKind: "pit",
    grip: 1,
    ambient: { color: 0xffd9f2, count: 90 },
  },
  // Chapter 16 PRUEBA (Angelo 2026-12-28): F23 puente de enredadera.
  // Arte seco cap.1 Enchanted Forest reusado (bg1/splash1/props _1/
  // enemigos cap.1, como ch12/13), 0 sprites nuevos, Angely intacta 112px.
  // Medium: run seco en bosque, sin agua ni arte underwater.
  16: {
    id: 16,
    name: "The Blooming Vine Bridge",
    splash: "splash1",
    background: "bg1",
    music: "music_forest",
    enemies: ["mushroom", "beetle", "leafimp", "firefly"],
    maxAlive: 4,
    spawnEvery: 1.85,
    pitKind: "pit",
    grip: 1,
    ambient: { color: 0xb8ff9a, count: 90 },
  },
  // Chapter 17 PRUEBA (Angelo 2026-12-28): F24 luciérnagas guía.
  // Arte seco cap.2 Moonlit Ruins reusado, 0 sprites nuevos, Angely 112px.
  17: {
    id: 17,
    name: "The Firefly Hollow",
    splash: "splash2",
    background: "bg2",
    music: "music_ruins",
    enemies: ["golem", "ghost", "lantern", "skeleton"],
    maxAlive: 4,
    spawnEvery: 1.9,
    pitKind: "pit",
    grip: 1,
    ambient: { color: 0xfff27a, count: 90 },
  },
  // Chapter 18 PRUEBA (Angelo 2026-12-30): F26 espejo de luz.
  // Arte seco cap.1 bosque/sol reusado, 0 sprites nuevos, Angely 112px.
  18: {
    id: 18,
    name: "The Mirror of Light",
    splash: "splash1",
    background: "bg1",
    music: "music_forest",
    enemies: ["mushroom", "beetle", "leafimp", "firefly"],
    maxAlive: 4,
    spawnEvery: 1.85,
    pitKind: "pit",
    grip: 1,
    ambient: { color: 0xfff0b8, count: 90 },
  },
  // Chapter 19 PRUEBA (Angelo 2026-12-30): F27 carrito minero, chapter
  // completo asi. Arte seco cap.3 cuevas reusado, 0 sprites nuevos.
  19: {
    id: 19,
    name: "The Crystal Minecart",
    splash: "splash3",
    background: "bg3",
    music: "music_volcano",
    enemies: ["firebat", "crab", "lavablob", "crab"],
    maxAlive: 3,
    spawnEvery: 2.0,
    pitKind: "pit",
    grip: 1,
    ambient: { color: 0xffc46b, count: 90 },
  },
  // Chapter 20 PRUEBA (Angelo 2026-12-30): F28 Desfile de los Bebes,
  // TODO nuevo: arte festival amanecer nuevo, bebes/erizo nuevos, 0 reuso.
  20: {
    id: 20,
    name: "The Baby Parade",
    splash: "splash20",
    background: "bg20",
    music: "music_forest",
    enemies: [],
    maxAlive: 0,
    spawnEvery: 9,
    pitKind: "pit",
    grip: 1,
    ambient: { color: 0xffb8d8, count: 70 },
  },
  // Chapter 21 PRUEBA (Angelo 2026-12-31): F29 puente manivela, chapter
  // nuevo TODO nuevo: arte valle engranajes/molinos nuevo, mecanica nueva.
  21: {
    id: 21,
    name: "The Golden Crank",
    splash: "splash21",
    background: "bg21",
    music: "music_clock",
    enemies: [],
    maxAlive: 0,
    spawnEvery: 9,
    pitKind: "pit",
    grip: 1,
    ambient: { color: 0xffd98a, count: 80 },
  },
  13: {
    id: 13,
    name: "Chapter de Pruebas",
    splash: "splash1",
    background: "bg1",
    music: "music_forest",
    enemies: ["mushroom"],
    maxAlive: 1,
    spawnEvery: 9,
    pitKind: "pit",
    grip: 1,
    ambient: { color: 0xfff27a, count: 40 },
  },
};

/**
 * Set pieces a side-scrolling level is assembled from (see world/level.ts):
 * hops/steps/spikes   classic jumping
 * spring              tall wall, bounce over it on a spring
 * crateWall           tall wall, push the crate against it and climb
 * movingBridge        wide pit crossed on a sliding platform
 * lift                very tall wall with an elevator platform
 * crumble             wide pit over platforms that collapse after landing
 * target              wide pit; shoot the star target to raise a bridge (bow)
 * breakWall           cracked wall that only the hammer can smash
 * mines               floating spiked urchins bobbing across the path
 * gate                a gap between a wall below and one hanging from above (swim)
 */
export type PieceKind =
  | "hops" | "steps" | "spikes" | "spring" | "crateWall" | "movingBridge" | "lift" | "crumble" | "target" | "breakWall" | "mines" | "gate";

/**
 * run    free side-scrolling
 * chase  the screen scrolls by itself and a collapse/avalanche chases Angely
 * climb  a vertical tower: climb to the portal at the top
 * swim   underwater: JUMP swims upward, gravity is light
 */
export type LevelMode = "run" | "chase" | "climb" | "swim";
/** kills: defeat N enemies; gems: collect N star gems; coins: collect N coins from broken chests (ch11 only, F6 stand-in for the collectible Angelo will name); reach: the portal is open, get there; boss. */
type GoalKind = "kills" | "gems" | "coins" | "reach" | "boss";
/** flat ground, rolling hills (low terraces) or cliffs (tall terraces). */
type Terrain = "flat" | "hills" | "cliffs";

export interface LevelInfo {
  index: number;
  chapter: ChapterId;
  stage: 1 | 2;
  name: string;
  mode: LevelMode;
  goal: GoalKind;
  /** Enemies (kills) or gems (gems) needed. */
  need: number;
  terrain: Terrain;
  seed: number;
  pieces: PieceKind[];
  /** Weapon found on this level (a sword stone / floating pickup near the start). */
  weapon?: WeaponId;
  /** Climb: a storm flood rises from below. */
  flood?: boolean;
  boss?: boolean;
  /** Per-level splash override for the level-begin screen (else the chapter splash). */
  splash?: string;
  tip: string;
}

const L = (l: Omit<LevelInfo, "index">, index: number): LevelInfo => ({ ...l, index });

export const LEVELS: LevelInfo[] = [
  { chapter: 1, stage: 1, name: "Mushroom Meadow", mode: "run", goal: "kills", need: 8, terrain: "flat", seed: 11, pieces: ["hops", "steps", "spring", "hops"], tip: "Jump on enemies to stomp them!" },
  { chapter: 1, stage: 2, name: "Old Oak Hills", mode: "run", goal: "gems", need: 6, terrain: "hills", seed: 17, pieces: ["crateWall", "hops", "movingBridge", "steps", "crateWall", "spring"], tip: "Collect the star gems hidden in the hills" },
  { chapter: 2, stage: 1, name: "Moonlit Gate", mode: "run", goal: "kills", need: 10, terrain: "cliffs", seed: 23, pieces: ["steps", "crateWall", "crumble", "spikes", "spring"], weapon: "sword", tip: "Find the Crystal Sword!" },
  { chapter: 2, stage: 2, name: "Crumbling Halls", mode: "run", goal: "boss", need: 0, terrain: "flat", seed: 29, pieces: [], boss: true, tip: "Defeat the Moonlit Warden!" },
  { chapter: 3, stage: 1, name: "Ember Tunnels", mode: "run", goal: "kills", need: 10, terrain: "flat", seed: 37, pieces: ["hops", "target", "movingBridge", "spikes", "target"], weapon: "bow", tip: "Shoot star targets to raise bridges" },
  { chapter: 3, stage: 2, name: "Magma Lift", mode: "run", goal: "gems", need: 6, terrain: "cliffs", seed: 41, pieces: ["lift", "crateWall", "movingBridge", "target", "lift", "steps"], tip: "Ride the lifts and grab every gem" },
  { chapter: 4, stage: 1, name: "Slippery Slopes", mode: "run", goal: "kills", need: 12, terrain: "hills", seed: 53, pieces: ["breakWall", "crateWall", "crumble", "steps", "breakWall"], weapon: "hammer", tip: "Smash cracked walls with the hammer" },
  { chapter: 4, stage: 2, name: "Avalanche Run", mode: "run", goal: "kills", need: 12, terrain: "hills", seed: 59, pieces: ["hops", "spring", "crumble", "steps", "breakWall", "spikes", "crumble", "hops", "spring"], tip: "Watch for falling snow!" },
  { chapter: 5, stage: 1, name: "Shadow Bridge", mode: "run", goal: "kills", need: 12, terrain: "cliffs", seed: 67, pieces: ["crateWall", "target", "crumble", "breakWall", "movingBridge", "breakWall", "lift"], tip: "Use everything you have learned" },
  { chapter: 5, stage: 2, name: "Umbra's Throne", mode: "run", goal: "boss", need: 0, terrain: "flat", seed: 71, pieces: [], boss: true, splash: "splash_veil52", tip: "Defeat Queen Umbra!" },
  { chapter: 6, stage: 1, name: "Sky Tower", mode: "climb", goal: "reach", need: 0, terrain: "flat", seed: 79, pieces: [], tip: "Springs and lifts help you climb" },
  { chapter: 6, stage: 2, name: "Storm Spire", mode: "climb", goal: "reach", need: 0, terrain: "flat", seed: 83, pieces: [], flood: true, tip: "The storm is rising. Climb fast!" },
  { chapter: 7, stage: 1, name: "Sunken Temple", mode: "swim", goal: "kills", need: 10, terrain: "hills", seed: 89, pieces: ["hops", "mines", "gate", "spikes", "mines", "gate", "target"], weapon: "wand", tip: "Press JUMP to swim. Watch out for urchins!" },
  { chapter: 7, stage: 2, name: "Coral Palace", mode: "swim", goal: "gems", need: 8, terrain: "cliffs", seed: 97, pieces: ["hops", "mines", "gate", "steps", "mines", "gate", "target", "spikes", "gate", "mines"], tip: "Swim through the palace and find all 8 star gems" },
  { chapter: 8, stage: 1, name: "Cog Dunes", mode: "run", goal: "kills", need: 12, terrain: "hills", seed: 101, pieces: ["hops", "breakWall", "movingBridge", "crateWall", "spikes", "lift", "crumble"], tip: "Gear crabs block blades from the front. Hammer them!" },
  { chapter: 8, stage: 2, name: "Dune Worm", mode: "run", goal: "boss", need: 0, terrain: "flat", seed: 109, pieces: [], boss: true, tip: "The sand worm rises from the dune. Hit it while it is up!" },
  { chapter: 9, stage: 1, name: "Gumdrop Trail", mode: "run", goal: "kills", need: 10, terrain: "hills", seed: 113, pieces: ["hops", "spring", "breakWall", "steps", "spikes", "crateWall"], weapon: "ray", tip: "Grab the Bubble Ray and zap the squishies!" },
  { chapter: 9, stage: 2, name: "Bubble Falls", mode: "run", goal: "gems", need: 6, terrain: "cliffs", seed: 127, pieces: ["hops", "movingBridge", "breakWall", "crumble", "spring", "spikes", "steps"], tip: "Bounce the springs and find every star gem" },
  { chapter: 10, stage: 1, name: "Shattered Causeway", mode: "run", goal: "kills", need: 12, terrain: "cliffs", seed: 149, pieces: ["hops", "steps", "breakWall", "crumble", "crateWall", "movingBridge", "spring", "target", "lift", "breakWall"], tip: "Smash the cracked crystal walls with your hammer. Clear twelve guardians to reach the crown." },
  { chapter: 10, stage: 2, name: "The Veil Crown", mode: "run", goal: "boss", need: 0, terrain: "flat", seed: 151, pieces: [], boss: true, splash: "splash_veilcrown", tip: "Watch the pink warnings. Two forms, one crown — strike the core after each attack." },
  // PRUEBA ch11 (2026-11-13): custom-built by buildGraveyard() in world/level.ts — pieces: [] is intentional, the layout is hand-laid. Goal coins (F6, 2026-11-15): the portal opens by collecting coins from broken chests — 3 coins per chest, 3 chests = 9 in 11-1, 4 chests = 12 in 11-2. STAND-IN for the collectible Angelo will name (his example is still pending); the old 6 star gems were the placeholder and are gone from ch11. The portal does NOT open by kills in ch11.
  { chapter: 11, stage: 1, name: "The Graveyard", mode: "run", goal: "coins", need: 9, terrain: "cliffs", seed: 157, pieces: [], tip: "Smash the cracked floor with the HAMMER and go down. Break the chests and grab the coins!" },
  { chapter: 11, stage: 2, name: "Graveyard Depths", mode: "run", goal: "coins", need: 12, terrain: "cliffs", seed: 163, pieces: [], tip: "Down, up, down, up — break the chests and grab the coins!" },
  // F13 PRUEBA: chapter piloto corto completo (inicio -> cueva secreta opcional -> portal abierto).
  { chapter: 12, stage: 1, name: "Pound the Hollow", mode: "run", goal: "reach", need: 0, terrain: "flat", seed: 167, pieces: [], tip: "Hold DOWN in the air: GROUND POUND!" },
  { chapter: 14, stage: 1, name: "Clam Cove", mode: "run", goal: "reach", need: 0, terrain: "flat", seed: 179, pieces: [], tip: "Ride the clam bubbles up. Steer, then JUMP to pop!" },
  { chapter: 14, stage: 2, name: "Pearl Falls", mode: "run", goal: "gems", need: 6, terrain: "cliffs", seed: 181, pieces: [], tip: "Find 6 star gems. Bubbles carry you to the high ones!" },
  { chapter: 15, stage: 1, name: "Star Door Ruins", mode: "run", goal: "reach", need: 0, terrain: "flat", seed: 191, pieces: [], tip: "Walk into a light door. Same star = its twin!" },
  { chapter: 15, stage: 2, name: "Twin Star Vault", mode: "run", goal: "gems", need: 6, terrain: "cliffs", seed: 193, pieces: [], tip: "Find 6 star gems. Light doors reach the high ones!" },
  { chapter: 16, stage: 1, name: "Seedling Crossing", mode: "run", goal: "reach", need: 0, terrain: "flat", seed: 197, pieces: [], tip: "Hit the big seed! A vine bridge will grow" },
  { chapter: 16, stage: 2, name: "The Great Bloom", mode: "run", goal: "gems", need: 6, terrain: "cliffs", seed: 199, pieces: [], tip: "Find 6 star gems. Grow vine bridges to cross!" },
  { chapter: 17, stage: 1, name: "Firefly Path", mode: "run", goal: "reach", need: 0, terrain: "flat", seed: 211, pieces: [], tip: "Follow the fireflies through the dark!" },
  { chapter: 17, stage: 2, name: "The Dark Hollow", mode: "run", goal: "gems", need: 6, terrain: "cliffs", seed: 223, pieces: [], tip: "Find 6 star gems. Fireflies mark the safe way!" },
  { chapter: 18, stage: 1, name: "First Reflection", mode: "run", goal: "reach", need: 0, terrain: "flat", seed: 227, pieces: [], tip: "Hit a mirror to turn it. Guide the sunbeam!" },
  { chapter: 18, stage: 2, name: "The Sun Crystal", mode: "run", goal: "gems", need: 6, terrain: "cliffs", seed: 229, pieces: [], tip: "Find 6 star gems. Mirrors wake the sun crystal!" },
  { chapter: 19, stage: 1, name: "First Ride", mode: "run", goal: "reach", need: 0, terrain: "flat", seed: 233, pieces: [], tip: "Walk into the minecart. JUMP jumps the cart!" },
  { chapter: 19, stage: 2, name: "Crystal Rails", mode: "run", goal: "gems", need: 6, terrain: "cliffs", seed: 239, pieces: [], tip: "Find 6 star gems. Ride the carts, jump the gaps!" },
  { chapter: 20, stage: 1, name: "First Parade", mode: "run", goal: "reach", need: 0, terrain: "flat", seed: 241, pieces: [], tip: "Walk by a baby and it follows you. Take them home!" },
  { chapter: 20, stage: 2, name: "Festival Parade", mode: "run", goal: "gems", need: 6, terrain: "flat", seed: 251, pieces: [], tip: "Find 6 star gems. Sing the hedgehogs aside!" },
  { chapter: 21, stage: 1, name: "Crank Valley", mode: "run", goal: "reach", need: 0, terrain: "flat", seed: 257, pieces: [], tip: "Hit the golden crank! The bridge will swing down" },
  { chapter: 21, stage: 2, name: "Windmill Crossing", mode: "run", goal: "gems", need: 6, terrain: "flat", seed: 263, pieces: [], tip: "Find 6 star gems. Crank every bridge down!" },
  { chapter: 13, stage: 1, name: "Pruebas: Cristal, Wall Jump, Zipline, Burbuja", mode: "run", goal: "reach", need: 0, terrain: "flat", seed: 173, pieces: [], weapon: "sword", tip: "PRUEBA: cristal, wall jump, zipline y burbuja aqui, no en levels reales" },
].map((l, i) => L(l as Omit<LevelInfo, "index">, i));

export const LAST_LEVEL = LEVELS.length - 1;

export const levelLabel = (l: LevelInfo) => `${l.chapter}-${l.stage}`;

export function levelsOf(chapter: ChapterId) {
  return LEVELS.filter((l) => l.chapter === chapter);
}

/** Weapons Angely owns when starting `index` (everything found on earlier levels). */
export function weaponsBefore(index: number): WeaponId[] {
  return LEVELS.filter((l) => l.index < index && l.weapon).map((l) => l.weapon!);
}

export const FONT = '"Trebuchet MS", "Segoe UI", system-ui, sans-serif';
