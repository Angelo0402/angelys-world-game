import Phaser from "phaser";
import { applyOrigin, scaleForHeight } from "../assets/manifest";
import { PROPS, SPRITES, type SpriteKey } from "../assets/sprites.gen";
import { Audio } from "../audio/AudioManager";
import type { SfxName } from "../audio/manifest";
import { GraveyardMusic } from "../audio/GraveyardMusic";
import { ChapterAmbience } from "../audio/ChapterAmbience";
import { Barks, ENTRY_BARKS, HURT_BARKS, SIGHT_BARKS, STOMP_BARKS } from "../audio/barks";
import {
  BG11_FG, BG11_MID, BG11_SKY, BG11_UNDER, BG11_UNDER_FG, CHAPTERS, FONT, GAME_H, GAME_W, GROUND_Y, LAST_LEVEL, LEVELS, MAX_HEARTS, WEAPON_NAMES, WEAPON_ORDER, levelLabel, weaponsBefore,
  type ChapterDef, type LevelInfo, type WeaponId,
} from "../config";
import { Boss, BOSS_NAME, HOVER_Y } from "../entities/Boss";
import { RuinSentinel, SENTINEL_NAME } from "../entities/RuinSentinel";
import { Enemy, type DamageKind } from "../entities/Enemy";
import { ENEMY_TYPES, type ProjectileSheet } from "../entities/enemyTypes";
import { Player } from "../entities/Player";
import { KeyboardInput, NO_INPUT, resetTouch, touchState, type FrameInput } from "../input/controls";
import { Gamepad } from "../input/gamepad";
import { addCoins, addWeapon, loadSave, unlockLevel, updateSave } from "../save";
import { CrystalVeilBoss } from "../entities/CrystalVeilBoss";
import { Sandworm } from "../entities/Sandworm";
import { VEIL_NAME, VEIL_PHASE2 } from "../story/crystalveil";
import { VisualFX } from "../effects/VisualFX";
import { SnowFx } from "../effects/SnowFx";
import { AtmosphereManager } from "../effects/AtmosphereManager";
import { WORM_NAME } from "../story/worm";
import { UMBRA_PHASE2, type DialogueLine } from "../story/umbra";
import { useTouchUi } from "../ui/screen";
import { buildLevel, groundAt, groundY, type LevelDef, type PlatformDef, type Spot } from "../world/level";
import { Mechanics } from "../world/Mechanics";
import { backPlatform } from "../world/backing";
import { DioramaLook } from "../world/DioramaLook";
import { Portal } from "../world/Portal";
import { fitCamera } from "../render";
import { Machine } from "../state/machine";
import { createSpecialMachine, type SpecialEvent, type SpecialState } from "../state/specialMachine";

const BG_ZOOM = 1.25;

/** SPECIAL meter tuning: kills to fill, star damage per hit, star hunt radius, boss damage per charge. */
const SPECIAL_MAX = 8;
const SPECIAL_DAMAGE = 5;
const SPECIAL_RADIUS = 340;
const SPECIAL_BOSS_DAMAGE_PER_CHARGE = 10;
/** Homing stars (v60, Angelo 2026-11-06; damage-on-touch since 2026-11-06;
 * wand look since v70, 2026-11-08): stars that fly from the wand tip and
 * hunt nearby enemies. Each star deals SPECIAL_DAMAGE to the first enemy
 * it touches, then bursts into a spark; the burst itself deals NO damage.
 * Tuned so a star crosses the 340px radius in ~0.7s. */
const STAR_SPEED = 540;
const STAR_HOMING = 5;
const STAR_LIFE_MS = 1500;
/** Height of a SPECIAL star — SAME as the stars the Wand shoots
 * (castStars: launch("fx_star", ..., h = 20, ..., tint 0xffe27a)).
 * v70 (Angelo, 2026-11-08): the special's stars must look exactly like
 * the Wand's shot stars — same texture, same gold, same spin.
 * v78: 20 -> 30 — Angelo wants the special stars BIGGER. */
const SPECIAL_STAR_SIZE = 30;
const ARROW_SPEED = 980;
const DESPAWN_X = 1500;
const DESPAWN_Y = 950;

const PLATFORM_ART: Record<PlatformDef["prop"], "plat_l" | "plat_m" | "plat_s"> = {
  plat_log: "plat_l",
  plat_float: "plat_m",
  plat_medium: "plat_m",
  plat_small: "plat_m",
  plat_float_small: "plat_s",
};

interface Pickup {
  sprite: Phaser.GameObjects.Sprite;
  baseY: number;
  taken: boolean;
  /** v93: pulsing gold glow behind a spinning coin (destroyed on collect). */
  glow?: Phaser.GameObjects.Image;
}

interface Goal {
  kind: LevelInfo["goal"];
  have: number;
  need: number;
}

/** A homing star's quarry: one enemy, the boss, or nothing (falls and fades). */
type StarTarget = { kind: "enemy"; e: Enemy } | { kind: "boss" } | null;

interface HomingStar {
  sprite: Phaser.GameObjects.Sprite;
  /** Gold trail following the star (same gold as the wand's stars);
   * destroyed with it (no leaks). */
  trail: Phaser.GameObjects.Particles.ParticleEmitter;
  vx: number;
  vy: number;
  target: StarTarget;
  life: number;
}

export class GameScene extends Phaser.Scene {
  info!: LevelInfo;
  chapter!: ChapterDef;
  level!: LevelDef;
  player!: Player;
  enemies: Enemy[] = [];
  kills = 0;
  /** SPECIAL meter charge (0..SPECIAL_MAX). Resets every level; kills and boss damage feed it. */
  specialCharge = 0;
  private bossDamageAcc = 0;
  /** Stars from the latest SPECIAL burst, still hunting their quarry. */
  private homingStars: HomingStar[] = [];
  /** SPECIAL meter + burst as an explicit state machine (v75, see
   * src/state/specialMachine.ts). Owns the 350 ms star delay and the
   * 1600 ms re-trigger block; total reset() from init() closes the
   * restart-mid-burst hole (v74 and earlier left the burst guard set
   * forever, so SPECIAL could never fire again). Created in create()
   * because it needs this.time. */
  private special?: Machine<SpecialState, SpecialEvent>;
  /** Targets captured at burst trigger time; the stars spawn from them at +350 ms. */
  private specialTargets: StarTarget[] = [];
  boss?: Boss | Sandworm | CrystalVeilBoss | RuinSentinel;
  /** Veil fight summons: Astra's design — capped mixed waves while she fights. */
  nextVeilWave = Infinity;
  private rayVariant = 0;
  veilSummons = new Set<Enemy>();
  veilState: "idle" | "intro" | "fight" | "defeat" | "rescue" | "angelo_exit" | "angely_exit" | "done" | "together" | "portal_exit" = "idle";
  /** Set after the 10-2 entry-drama beat runs (feel package 2026-10-26). */
  public veilEntryDone = false;
  mech!: Mechanics;
  portal!: Portal;
  cutscene = false;
  scriptX: number | null = null;
  private goal!: Goal;
  private keyboard!: KeyboardInput;
  private groundGroup!: Phaser.Physics.Arcade.StaticGroup;
  private platformGroup!: Phaser.Physics.Arcade.StaticGroup;
  private enemyGroup!: Phaser.Physics.Arcade.Group;
  private projectiles!: Phaser.Physics.Arcade.Group;
  private arrows!: Phaser.Physics.Arcade.Group;
  hazards!: Phaser.Physics.Arcade.Group;
  private platformTops: { x0: number; x1: number; y: number }[] = [];
  private far!: Phaser.GameObjects.Image;
  /** bg11 only: midground ruins (depth -80) + foreground branches (depth -40,
   *  BEHIND gameplay — Angelo 2026-11-14: at depth 30 the fg layer covered the blocks). */
  private mid!: Phaser.GameObjects.Image;
  private fore!: Phaser.GameObjects.Image;
  /** bg11 only, v102: underworld cave backdrop (depth -80, same slot as
   * mid) + transparent foreground rocks (depth -40, same slot as fore).
   * Shown ONLY while the camera is underground; the surface layers hide. */
  private under!: Phaser.GameObjects.Image;
  private underFg!: Phaser.GameObjects.Image;
  /** Fluidez (Angelo 2026-12-15): Fase 1 piloto 1-1 aprobado en feel;
   *  ahora TODOS los niveles — parallax detallado (recortes reales del bg
   *  del capítulo, nunca faded) + cámara look-ahead. Ch11 ya trae sus 3
   *  capas propias. Fase 2: dash doble-toque (ver update). */
  private pilotMid?: Phaser.GameObjects.TileSprite;
  private pilotFore?: Phaser.GameObjects.TileSprite;
  private camOffset = { x: 0, y: 60 };
  private prevAxisSign = 0;
  private lastTapSign = 0;
  private lastTapAt = -1000;
  private dashReadyAt = 0;
  private look?: DioramaLook;
  private hearts: Pickup[] = [];
  private seenTypes = new Set<string>();
  private gems: Pickup[] = [];
  private stars: Pickup[] = [];
  /** PRUEBA ch11: coin pickups (spawned by broken chests) + banked total. */
  private coinPickups: Pickup[] = [];
  private coinsTotal = 0;
  /** PRUEBA ch11: hammer-breakable chests. */
  private chests: { x: number; y: number; img: Phaser.GameObjects.Image; body: Phaser.GameObjects.Rectangle; broken: boolean }[] = [];
  private chestGroup!: Phaser.Physics.Arcade.StaticGroup;
  /** PRUEBA ch11: down-arrow over the breakable floor (11-1). */
  private downArrow?: Phaser.GameObjects.Container;
  /** PRUEBA ch11: GraveyardMusic instance — chapter 11 ONLY, replaces Audio.music. */
  private graveyardMusic?: GraveyardMusic;
  /** v89: per-chapter procedural ambience — chapters 1–10 (ch11 uses GraveyardMusic). */
  private ambience?: ChapterAmbience;
  private downArrowX = 0;
  private shieldShown = -1;
  private checkpoints: { spot: Spot; sprite: Phaser.GameObjects.Sprite; active: boolean }[] = [];
  private respawn: Spot = { x: 160, y: GROUND_Y - 80 };
  private portalArrow!: Phaser.GameObjects.Container;
  /** Per-chapter atmosphere (particles, fog/cloud layers, glows). Public so harness QA can read debugCounts(). */
  public atmosphere?: AtmosphereManager;
  public vfx!: VisualFX;
  /** Snow-shed effect for the Yeti's snowball (code only, no sprites). */
  public snowFx!: SnowFx;
  private hitStopActive = false;
  private swordStone?: Phaser.GameObjects.Sprite;
  private weaponPickup?: { sprite: Phaser.GameObjects.Sprite; kind: WeaponId; glow: Phaser.GameObjects.Particles.ParticleEmitter };
  private nextSpawn = 0;
  private nextDespawn = 0;
  private aiFrozen = false;
  private ending = false;
  private bossStarted = false;
  private bossShade?: Phaser.GameObjects.Rectangle;
  private bossDamage = 0;
  private lastPortalHint = 0;
  private pauseBlockedUntil = 0;
  private lastLowHealth = 0;
  private lowHealthActive = false;
  private lowHealthVignette?: Phaser.GameObjects.Image;
  private jumpHeld = false;
  // chase
  private chaseOn = false;
  private chaseX = 0;
  private chaseWall?: Phaser.GameObjects.Container;
  private chaseDust?: Phaser.GameObjects.Particles.ParticleEmitter;
  private chaseStartAt = 0;
  // climb flood
  private floodY = 0;
  // Flood grace: ms of PLAYABLE updates left before the flood rises (6-2).
  // Counted from per-update delta (capped), NOT from the scene clock: the
  // clock jumps on restart (measured 2026-11-03: first post-restart update
  // ran with a stale clock, then the clock caught up ~2.5s), so a clock-armed
  // timer loses most of the grace on retry. Delta counting survives clock
  // jumps, loop stalls (no updates = no counting) and pauses (paused scenes
  // don't update). Reset to 4000 in init() on every start.
  private floodGrace = 4000;
  private flood?: Phaser.GameObjects.Container;
  // swim
  private water?: Phaser.GameObjects.Rectangle;

  constructor() {
    super("Game");
  }

  init(data: { level?: number }) {
    this.info = LEVELS[Phaser.Math.Clamp(data.level ?? 0, 0, LAST_LEVEL)];
    this.chapter = CHAPTERS[this.info.chapter];
    this.enemies = [];
    this.kills = 0;
    this.specialCharge = 0;
    this.bossDamageAcc = 0;
    this.registry.set("special", 0);
    // SPECIAL machine (v75): total reset — cancels the burst's owned timers,
    // destroys any live stars, drains the meter. This is the fix for the
    // restart-mid-burst hole (v74 init() never cleared the burst guard).
    // No-op on the first run: the machine is created in create().
    this.special?.send("RESET");
    this.hearts = [];
    this.gems = [];
    this.stars = [];
    this.coinPickups = [];
    this.coinsTotal = 0;
    this.chests = [];
    this.downArrow = undefined;
    this.downArrowX = 0;
    this.shieldShown = -1;
    this.checkpoints = [];
    this.platformTops = [];
    this.look = undefined;
    this.pilotMid = undefined;
    this.pilotFore = undefined;
    this.camOffset = { x: 0, y: 60 };
    this.prevAxisSign = 0;
    this.lastTapSign = 0;
    this.lastTapAt = -1000;
    this.dashReadyAt = 0;
    this.swordStone = undefined;
    this.weaponPickup = undefined;
    this.boss = undefined;
    this.veilState = "idle";
    this.aiFrozen = false;
    this.ending = false;
    this.cutscene = false;
    this.scriptX = null;
    this.bossStarted = false;
    this.bossShade = undefined;
    this.bossDamage = 0;
    this.lastLowHealth = 0;
    this.lowHealthActive = false;
    this.lowHealthVignette = undefined;
    this.nextSpawn = 0;
    this.nextDespawn = 0;
    this.chaseOn = false;
    this.chaseWall = undefined;
    this.chaseDust = undefined;
    this.flood = undefined;
    this.floodGrace = 4000;
    this.water = undefined;
    this.atmosphere = undefined;
  }

  create() {
    fitCamera(this, true);
    // SPECIAL explicit machine (v75): created once here — it needs
    // this.time, which is why it is not built in init(). init() total-
    // resets it on every restart via RESET.
    if (!this.special) {
      this.special = createSpecialMachine(
        {
          maxCharge: SPECIAL_MAX,
          getCharge: () => this.specialCharge,
          canTrigger: () => !this.ending && !this.cutscene && this.player.alive,
          addCharge: (n) => this.addSpecialCharge(n),
          startBurst: () => this.startSpecialBurst(),
          spawnStars: () => this.spawnSpecialStars(),
          clearBurst: () => this.clearSpecialBurst(),
        },
        this.time,
      );
    }
    this.vfx = new VisualFX(this);
    this.snowFx = new SnowFx(this);
    const info = this.info;
    const L = (this.level = buildLevel(info));
    const W = L.width;
    const climb = L.mode === "climb";
    const swim = L.mode === "swim";
    if (climb) {
      this.physics.world.setBounds(0, L.top - 600, W, GAME_H + 600 - (L.top - 600));
      this.cameras.main.setBounds(0, L.top, W, GAME_H - L.top);
    } else if (swim) {
      this.physics.world.setBounds(0, -20, W, GAME_H + 620);
      this.cameras.main.setBounds(0, 0, W, GAME_H);
    } else {
      this.physics.world.setBounds(0, -600, W, GAME_H + 1200);
      // PRUEBA ch11: underground floors need the camera to scroll DOWN.
      // L.bottom is 0 everywhere else, so this changes nothing there.
      this.cameras.main.setBounds(0, 0, W, GAME_H + L.bottom);
    }
    this.physics.world.setBoundsCollision(true, true, swim, false);
    this.cameras.main.setBackgroundColor(0x120d1f);

    this.buildBackground();
    // Chapter atmosphere (replaces the old generic mote emitter and the swim
    // bubble emitter — both now live inside the per-chapter presets).
    this.atmosphere = new AtmosphereManager(this, this.info.chapter);
    this.groundGroup = this.physics.add.staticGroup();
    this.platformGroup = this.physics.add.staticGroup();
    this.enemyGroup = this.physics.add.group();
    this.projectiles = this.physics.add.group({ allowGravity: false });
    this.arrows = this.physics.add.group({ allowGravity: false });
    this.hazards = this.physics.add.group({ allowGravity: false, immovable: true });
    this.buildGround();
    this.buildPlatforms();
    this.mech = new Mechanics(this, L, this.chapter);
    this.buildProps();

    const startX = climb ? 300 : 160;
    const startY = (groundY(L.ground, startX) ?? GROUND_Y) - 60;
    this.respawn = { x: startX, y: startY - 20 };
    this.player = new Player(this, startX, startY);
    this.player.grip = this.chapter.grip;
    this.player.swim = swim;
    this.lowHealthVignette = this.add.image(0, 0, "vignette")
      .setDisplaySize(GAME_W + 32, GAME_H + 32)
      .setTint(0xff1f2d).setTintMode(Phaser.TintModes.FILL)
      .setAlpha(0)
      .setDepth(9997);
    this.setupWeapons();
    if (this.info.chapter === 13) this.player.weapon = "sword"; // pruebas: cristal se golpea con espada
    Barks.reset();
    this.seenTypes.clear();
    this.time.delayedCall(900, () => {
      if (!this.cutscene && this.player?.alive) Barks.play(this, [ENTRY_BARKS[this.info.chapter] ?? "angely_bark_01"], 1, true);
    });

    this.physics.add.collider(this.player.rect, this.groundGroup);
    // PRUEBA ch11 fix (2026-11-14, ladder-down): the one-way platform at a
    // ladder top blocked the climb back down — its up-face separation
    // cancelled the downward climb velocity every step, so she climbed in
    // place at the top forever (harness: vy=+150, bottom stuck at 500).
    // While she is on a ladder, skip platform collision entirely (the
    // ladder owns her Y; she passes through the top platform both ways).
    // Off the ladder the collider behaves exactly as before.
    this.physics.add.collider(this.player.rect, this.platformGroup, undefined, () => !this.player.climbing && !this.player.ziplining && !this.player.bubbling && !this.player.carting);
    this.physics.add.collider(this.enemyGroup, this.groundGroup);
    this.physics.add.collider(this.enemyGroup, this.platformGroup);
    this.mech.colliders(this.player, this.enemyGroup, this.groundGroup);
    // PRUEBA ch11: chests are solid for Angely and the enemies; ladders ride on the player.
    if (this.chestGroup) {
      this.physics.add.collider(this.player.rect, this.chestGroup);
      this.physics.add.collider(this.enemyGroup, this.chestGroup);
    }
    this.player.ladders = L.ladders;
    this.player.ziplines = L.ziplines;
    this.player.bubbleVents = L.bubbleVents;
    this.player.minecarts = L.minecarts;
    this.physics.add.overlap(this.player.rect, this.enemyGroup, (_p, e) => this.onPlayerTouchEnemy(e as Phaser.GameObjects.Rectangle));
    this.physics.add.overlap(this.player.rect, this.projectiles, (_p, pr) => this.onProjectileHitPlayer(pr as Phaser.Physics.Arcade.Sprite));
    this.physics.add.overlap(this.projectiles, this.groundGroup, (pr) => this.impactProjectile(pr as Phaser.Physics.Arcade.Sprite));
    this.physics.add.overlap(this.projectiles, this.mech.wallGroup, (pr) => this.impactProjectile(pr as Phaser.Physics.Arcade.Sprite));
    this.physics.add.overlap(this.arrows, this.groundGroup, (a) => this.breakArrow(a as Phaser.Physics.Arcade.Sprite));
    this.physics.add.overlap(this.arrows, this.mech.wallGroup, (a) => this.breakArrow(a as Phaser.Physics.Arcade.Sprite));
    this.physics.add.overlap(this.arrows, this.mech.crateGroup, (a) => this.breakArrow(a as Phaser.Physics.Arcade.Sprite));
    // F15: projectiles/arrows can also trigger the crystal switch.
    this.physics.add.overlap(this.projectiles, this.mech.crystalGroup, (pr) => { const s = pr as Phaser.Physics.Arcade.Sprite; if (this.mech.crystalAt(s.getBounds()) || this.mech.vineAt(s.getBounds()) || this.mech.crankAt(s.getBounds()) || this.mech.mirrorAt(s.getBounds())) this.impactProjectile(s); });
    this.physics.add.overlap(this.arrows, this.mech.crystalGroup, (a) => { const s = a as Phaser.Physics.Arcade.Sprite; if (this.mech.crystalAt(s.getBounds()) || this.mech.vineAt(s.getBounds()) || this.mech.crankAt(s.getBounds()) || this.mech.mirrorAt(s.getBounds())) this.breakArrow(s); });
    this.physics.add.overlap(this.player.rect, this.hazards, (_p, h) => {
      if (!this.cutscene) this.player.hurt((h as Phaser.GameObjects.Rectangle).x);
    });

    const cam = this.cameras.main;
    if (L.mode === "chase") {
      cam.setScroll(0, 0);
      this.buildChaseWall();
    } else if (climb) {
      cam.startFollow(this.player.rect, true, 0.12, 0.12, 0, 40);
      cam.setDeadzone(260, 120);
    } else if (this.info.boss && this.info.chapter === 8) {
      cam.setScroll(0, 0);
    } else {
      cam.startFollow(this.player.rect, true, 0.12, 0.1, 0, 60);
      cam.setDeadzone(140, 160);
    }
    cam.fadeIn(450, 0, 0, 0);
    if (L.flood) this.buildFlood();
    if (swim) this.buildWater();

    this.keyboard = new KeyboardInput(this);
    resetTouch();
    this.goal = { kind: info.goal, have: 0, need: info.goal === "gems" ? this.gems.length : info.need };
    this.registry.set("level", info.index);
    this.registry.set("hearts", MAX_HEARTS);
    this.registry.set("goal", { ...this.goal });
    // PRUEBA ch11: banked coins from the save, shown in the HUD counter.
    this.coinsTotal = loadSave().coins;
    this.registry.set("coins", this.coinsTotal);
    this.registry.set("portalOpen", this.portal.isOpen);
    this.registry.set("boss", null);
    this.publishWeapons();

    // PRUEBA ch11 (2026-11-13): GraveyardMusic (procedural dark-night
    // music, ChatGPT-authored, reviewed) replaces music_shadow in
    // chapter 11 ONLY. All other chapters keep Audio.music unchanged.
    // GraveyardMusic starts on first pointerdown (browser audio unlock)
    // and destroys itself on scene shutdown/destroy.
    // FIX (Angelo 2026-11-14): entering ch11 NEVER stopped the previous
    // Audio track — music_shadow (or the title track) kept playing UNDER
    // GraveyardMusic. Stop it first so ch11 plays ONE music only.
    if (this.chapter.id === 11) {
      Audio.stopMusic();
      this.graveyardMusic = new GraveyardMusic(this);
      Audio.setAmbienceOutput(this.graveyardMusic);
    } else {
      Audio.music(this.chapter.music);
      // v89: per-chapter ambient (music 0.05 underneath, ambient 0.75).
      this.ambience = new ChapterAmbience(this, this.chapter.id);
      Audio.setAmbienceOutput(this.ambience);
    }
    Audio.duck(false);

    this.scene.launch("Hud");
    this.scene.bringToTop("Hud");
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      this.tweens.killAll();
      this.time.removeAllEvents();
    });
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => this.atmosphere?.destroy());
    this.game.events.on("pause-request", this.pauseGame, this);
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => this.game.events.off("pause-request", this.pauseGame, this));

    if (this.weaponPickup || this.swordStone) {
      const name = WEAPON_NAMES[this.level.weapon!.kind];
      this.time.delayedCall(900, () => this.toast(`The ${name} glows nearby. Go grab it!`));
      this.time.delayedCall(4200, () => this.toast(info.tip));
    } else {
      this.time.delayedCall(900, () => this.toast(info.tip));
    }
    this.chaseStartAt = this.time.now + 2600;
    // Flood grace is NOT armed here: it is counted in updateFlood from
    // per-update delta (see the floodGrace field). A create()-armed clock
    // timer expired before the player could act (boot ate the grace), and a
    // first-update-armed clock timer still loses most of it on restart
    // (measured 2026-11-03: stale clock + ~2.5s first-frame stall).

    // The opening story video plays from SplashScene BEFORE this scene
    // starts (Angelo, 2026-10-22: the intro is an opening cutscene, never
    // an interruption after gameplay has begun).

    if (new URLSearchParams(location.search).has("debug")) this.physics.world.createDebugGraphic();
  }

  /**
   * Fade to a full-screen story video (CutsceneScene) and wait for it.
   * Game pauses itself while the video runs; the promise resolves when the
   * CutsceneScene emits "cutscene:done". Music stays at FULL level under
   * the video (Angelo, 2026-10-22: the cutscenes could not be heard —
   * the clips are silent files and ducking buried the music).
   */
  private playCutscene(clips: string[]): Promise<void> {
    if (!clips.length) return Promise.resolve();
    Audio.duck(false);
    return new Promise<void>((resolve) => {
      this.game.events.once("cutscene:done", () => {
        Audio.duck(false);
        resolve();
      });
      this.scene.launch("Cutscene", { clips });
      this.scene.bringToTop("Cutscene");
      this.scene.pause();
    });
  }

  // ------------------------------------------------------------------ build

  private buildBackground() {
    // One zoomed image instead of a mirrored tile: no seams. It drifts slowly across the
    // whole level for parallax and is re-placed in world space every frame (see update).
    const key = this.chapter.background;
    // Solid backdrop behind the image so no black bars ever show through
    const bgColor = this.chapter.id === 5 ? 0x1a0f2e : this.chapter.id === 6 ? 0x2b6cd2 : 0x0d0a1a;
    this.add.rectangle(0, 0, GAME_W + 400, GAME_H + 400, bgColor).setOrigin(0).setDepth(-101).setScrollFactor(0);
    if (this.chapter.id === 11) {
      // bg11 — three parallax layers (Option A, Moonlit Graveyard Ruins).
      // Explicit display sizes from config (BG11_*): in this engine a layer's
      // drift is (displayWidth - GAME_W), so each layer's size IS its parallax
      // factor — no BG_ZOOM here, the sizes already are the display sizes.
      this.far = this.add.image(0, 0, "bg11_sky").setOrigin(0).setDepth(-100);
      this.far.setDisplaySize(BG11_SKY.w, BG11_SKY.h);
      this.mid = this.add.image(0, 0, "bg11_mid").setOrigin(0).setDepth(-80);
      this.mid.setDisplaySize(BG11_MID.w, BG11_MID.h);
      // Angelo 2026-11-14: the fg layer was depth 30 (IN FRONT of gameplay)
      // and covered the blocks — it now sits BEHIND the tiles (depth 9-10)
      // and the player/enemies, in front of mid (-80). Moon, tree and vines
      // still show through the empty areas; blocks are always visible.
      this.fore = this.add.image(0, 0, "bg11_fg").setOrigin(0).setDepth(-40);
      this.fore.setDisplaySize(BG11_FG.w, BG11_FG.h);
      // v102: underworld cave layers — created here, placed + shown only
      // while underground (see placeScreenLayers). Same depths/slots as
      // mid (-80) and fore (-40) so the draw order is unchanged.
      this.under = this.add.image(0, 0, "bg11_underworld").setOrigin(0).setDepth(-80);
      this.under.setDisplaySize(BG11_UNDER.w, BG11_UNDER.h);
      this.underFg = this.add.image(0, 0, "bg11_underworld_fg").setOrigin(0).setDepth(-40);
      this.underFg.setDisplaySize(BG11_UNDER_FG.w, BG11_UNDER_FG.h);
      this.under.setVisible(false);
      this.underFg.setVisible(false);
      return;
    }
    this.far = this.add.image(0, 0, key).setOrigin(0).setDepth(-100);
    const zoom = Math.max(GAME_W / this.far.width, GAME_H / this.far.height) * BG_ZOOM;
    this.far.setScale(zoom);
    // ch6 tint RESTORED 2026-11-07 (Angelo playtest: Sky Tower sky too strong,
    // can't see the game well — lower intensity, slight fade). Tint multiplies
    // the bg image ONLY; the cloud platforms are separate sprites and are NOT
    // tinted, so they keep full brightness against the dimmed sky.
    if (this.chapter.id === 6) this.far.setTint(0xaebbe0);
        // DioramaLook disabled: it was causing a black horizontal bar across the screen.
    // this.look = new DioramaLook(this, this.far, this.chapter);
    this.buildPilotParallax();
  }

  /** Fluidez parallax (capítulos 1-10; ch11 trae las suyas): mid 0.35 /
   *  fore 0.65 BEHIND gameplay, depths -80/-40 like bg11, so blocks and
   *  Angely are never covered. */
  private buildPilotParallax() {
    // Angelo 2026-12-15: faded code silhouettes REJECTED. Layers are real
    // crops of the chapter bg itself (full detail, full opacity; only the
    // top edge feathered so the band blends into the far layer). Each crop
    // is mirrored once so the tile seam is invisible. Crop bands are
    // proportional, so every chapter bg (1280x720) gets the same treatment
    // the 1-1 pilot had: mid = distant scenery band, fore = ground strip.
    const key = this.chapter.background;
    const src = this.textures.get(key).getSourceImage() as HTMLImageElement;
    const W = src.width, H = src.height;
    const make = (k: string, sx: number, sy: number, sw: number, sh: number, feather: number) => {
      if (this.textures.exists(k)) return;
      const tex = this.textures.createCanvas(k, sw * 2, sh);
      if (!tex) return;
      const ctx = tex.getContext();
      ctx.drawImage(src, sx, sy, sw, sh, 0, 0, sw, sh);
      ctx.save(); ctx.translate(sw * 2, 0); ctx.scale(-1, 1);
      ctx.drawImage(src, sx, sy, sw, sh, 0, 0, sw, sh); ctx.restore();
      const grad = ctx.createLinearGradient(0, 0, 0, feather);
      grad.addColorStop(0, "rgba(0,0,0,0)"); grad.addColorStop(1, "rgba(0,0,0,1)");
      ctx.globalCompositeOperation = "destination-in";
      ctx.fillStyle = grad; ctx.fillRect(0, 0, sw * 2, feather);
      ctx.fillStyle = "#000"; ctx.fillRect(0, feather, sw * 2, sh - feather);
      ctx.globalCompositeOperation = "source-over";
      tex.refresh();
    };
    make(`par_mid_${key}`, Math.round(W * 0.11), Math.round(H * 0.44), Math.round(W * 0.78), Math.round(H * 0.36), 70);
    make(`par_fore_${key}`, 0, Math.round(H * 0.72), W, Math.round(H * 0.28), 55);
    this.pilotMid = this.add.tileSprite(0, 0, GAME_W, 300, `par_mid_${key}`).setOrigin(0).setDepth(-80);
    this.pilotFore = this.add.tileSprite(0, 0, GAME_W, 170, `par_fore_${key}`).setOrigin(0).setDepth(-40);
    if (this.chapter.id === 6) { this.pilotMid.setTint(0xaebbe0); this.pilotFore.setTint(0xaebbe0); }
  }

  /** Fluidez cámara (todos los niveles): looks where Angely goes —
   *  horizontal look-ahead from velocity, vertical anticipation on falls
   *  (slight lift on jumps; climb looks up/down the tower). Offset eases,
   *  never snaps. Physics/Angely untouched. */
  private updatePilotCamera(delta: number) {
    if (!this.player || this.level.mode === "chase") return;
    if (this.info.boss && this.info.chapter === 8) return; // fixed arena cam
    const v = this.player.body.velocity;
    const climb = this.level.mode === "climb";
    const baseY = climb ? 40 : 60;
    const maxX = this.info.boss ? 70 : 150;
    const tx = Phaser.Math.Clamp(v.x * 0.38, -maxX, maxX);
    const ty = climb
      ? baseY + Phaser.Math.Clamp(v.y * 0.08, -45, 70)
      : v.y > 320 ? baseY + Math.min(95, (v.y - 320) * 0.11) : v.y < -320 ? 18 : baseY;
    const k = 1 - Math.exp(-delta / 220);
    this.camOffset.x += (tx - this.camOffset.x) * k;
    this.camOffset.y += (ty - this.camOffset.y) * k;
    this.cameras.main.setFollowOffset(this.camOffset.x, this.camOffset.y);
  }

  /** Keeps screen-fixed layers in world space so they follow the zoomed camera exactly. */
  private placeScreenLayers() {
    const view = this.cameras.main.worldView;
    const climb = this.level.mode === "climb";
    const span = Math.max(1, this.level.width - GAME_W);
    const t = Phaser.Math.Clamp(view.x / span, 0, 1);
    const extra = this.far.displayHeight - GAME_H;
    // Climbing: the sky drifts down slowly as Angely rises.
    const ty = climb ? Phaser.Math.Clamp((view.y - this.level.top) / Math.max(1, GAME_H - this.level.top), 0, 1) : 0.6;
    if (this.chapter.id === 11) {
      // bg11: place all three layers, each with its own vertical band (ty)
      // and drift (from its displayWidth). Underground the surface layers
      // hide and the cave backdrop shows instead (v102) — the old
      // 0x565678 dimming tint is GONE: the cave art is already dark and
      // the tint would crush it to black. Surface is untouched.
      const underground = view.centerY > GROUND_Y + 60;
      this.far.setVisible(!underground);
      this.mid.setVisible(!underground);
      this.fore.setVisible(!underground);
      this.under.setVisible(underground);
      this.underFg.setVisible(underground);
      if (underground) {
        this.placeBgLayer(this.under, BG11_UNDER.ty, t, view, 0xffffff);
        this.placeBgLayer(this.underFg, BG11_UNDER_FG.ty, t, view, 0xffffff);
      } else {
        this.placeBgLayer(this.far, BG11_SKY.ty, t, view, 0xffffff);
        this.placeBgLayer(this.mid, BG11_MID.ty, t, view, 0xffffff);
        this.placeBgLayer(this.fore, BG11_FG.ty, t, view, 0xffffff);
      }
    } else {
      this.far.setPosition(view.x - (this.far.displayWidth - GAME_W) * t, view.y - extra * ty);
      // Fluidez parallax: mid/fore pinned to the view, texture
      // offset at 0.35/0.65 of camera travel = the parallax depth cue.
      if (this.pilotMid && this.pilotFore) {
        this.pilotMid.setPosition(view.x, view.y + GAME_H - 300);
        this.pilotMid.tilePositionX = view.x * 0.35;
        this.pilotFore.setPosition(view.x, view.y + GAME_H - 170);
        this.pilotFore.tilePositionX = view.x * 0.65;
      }
    }
    this.atmosphere?.place(view);
    this.water?.setPosition(view.x, view.y);
    this.lowHealthVignette?.setPosition(view.centerX, view.centerY);
    this.look?.place(view, this.far, span, t, ty);
  }

  /** One bg11 parallax layer: same drift formula as the single-image path
   * (drift = displayWidth - GAME_W, so the size IS the parallax factor),
   * with its own vertical band (ty) and dim tint. */
  private placeBgLayer(img: Phaser.GameObjects.Image, ty: number, t: number, view: Phaser.Geom.Rectangle, tint: number) {
    const extra = img.displayHeight - GAME_H;
    img.setPosition(view.x - (img.displayWidth - GAME_W) * t, view.y - extra * ty);
    img.setTint(tint);
  }

  private buildGround() {
    const c = this.chapter.id;
    // v95 ch11: ground_11 exists now (grass strip from the clean Graveyard
    // photo) — stop falling back to ch10's grey blocks for ch11.
    const art = c === 12 || c === 13 || c === 16 || c === 18 ? 1 : c === 19 ? 3 : c === 15 || c === 17 ? 2 : c; // ch15/17 ground_2; ch16/18 ground_1
    const key = `ground_${art}`;
    const meta = PROPS[key as keyof typeof PROPS];
    const fill = ({
      1: 0x3b2414, 2: 0x2a2d3c, 3: 0x1d1418, 4: 0x2c3a52, 5: 0x1c1230, 6: 0xd8dcef, 7: 0x1d4a5a,
      8: 0x3a2a14, 9: 0x6a1878, 10: 0x0d0724, 11: 0x110e3b, 12: 0x1d1418, 13: 0x0d3048, 14: 0x8a5a2a, 15: 0x2a2d3c, 16: 0x3b2414, 17: 0x2a2d3c, 18: 0x3b2414, 19: 0x1d1418, 20: 0x6e4b32, 21: 0x4a3220,
    } as Record<number, number>)[c] ?? 0x1b0f2e;
    const ground = this.level.ground;
    for (const seg of ground) {
      // The art's walkable edge (top of the grass / stone) sits exactly on the segment's y.
      const top = seg.y - meta.height * meta.surface;
      const len = seg.x1 - seg.x0;
      const body = this.add.rectangle(seg.x0 + len / 2, seg.y + 400, len, 800).setVisible(false);
      this.groundGroup.add(body);
      this.add.rectangle(seg.x0 + len / 2, top + meta.height * 0.5, len - 6, c === 12 || c === 16 || c === 18 || c === 20 || c === 21 ? 120 : GAME_H + 200, fill).setOrigin(0.5, 0).setDepth(9); // Angelo 2026-12-31: comentario se tragaba origin/depth -> losa plana tapaba bg/underground/fireflies
      // v60 (Angelo, 2026-11-05 playtest): ch4's terrace faces were flat
      // untextured navy slabs. Tile the ground's own ice texture down the
      // face; the flat fill stays behind it as the solid backing. The face
      // starts at the SAME y as the top strip (depth 9, behind the strip's
      // depth 10) so the tile phase continues the strip's pattern with no
      // seam. Tint is a mid slate blue -- the old fill navy (0x2c3a52)
      // crushed the texture to flat (verified in harness probe 2026-11-06).
      if (c === 4) {
        const face = this.add
          .tileSprite(seg.x0 + len / 2, top, len - 6, GAME_H + 200, key)
          .setOrigin(0.5, 0)
          .setDepth(9)
          .setTint(0x6f87b0);
        // HD cap2-10 (2026-12-16): ground_4 is now 4096x384, so scale by the
        // texture's real size (same formula as the strip below), not the old
        // 1280x120 hardcode -- on-screen size/phase unchanged, only density.
        const faceSrc4 = this.textures.get(key).getSourceImage() as HTMLImageElement | null;
        face.tileScaleX = meta.width / (faceSrc4?.width ?? 1280);
        face.tileScaleY = meta.height / (faceSrc4?.height ?? 120);
      }
      // v95 ch11: the underground "ceiling void" was a flat dark fill mass.
      // Tile the dirt/stone face below the grass strip (depth 9, behind the
      // strip's depth 10) so the cave roof reads as stone, same pattern as
      // the ch4 terrace face above. Starts at the same `top` as the strip;
      // the top 219 px hide behind the strip, the rest textures the fill.
      if (c === 11) {
        const faceMeta = PROPS["ground_11_face" as keyof typeof PROPS];
        const faceSrc = this.textures.get("ground_11_face").getSourceImage() as HTMLImageElement | null;
        const faceH = faceSrc?.height ?? faceMeta.height;
        const face = this.add
          .tileSprite(seg.x0 + len / 2, top, len - 6, GAME_H + 200, "ground_11_face")
          .setOrigin(0.5, 0)
          .setDepth(9);
        // NOTE HD cap2-10: /1280 here is intentional zoom, NOT a stale
        // hardcode -- ground_11_face is 1846 wide and meta.width is 1846,
        // so /srcImg.width would change tileScaleX 1.442 -> 1.0 and shrink
        // the rock pattern. Left as-is (cap11 already HD, untouched).
        face.tileScaleX = faceMeta.width / 1280;
        face.tileScaleY = faceMeta.height / faceH;
      }
      // v64 (Angelo, 2026-11-06 playtest): the 4-2 blurry block. The old
      // strip squeezed ONE full 1280px texture into every segment -- a
      // 260px terrace squashed it 4.9x and smeared the ice detail into a
      // blurry band. Render the strip as a tileSprite cropped to the
      // segment (same pattern as the ch4 terrace face above): a 260px
      // segment shows a 260px CROP of the texture, sharp, and long
      // segments tile seamlessly. tileScaleY reads the texture's real
      // frame height so every chapter shows its full strip height once.
      const srcImg = this.textures.get(key).getSourceImage() as HTMLImageElement | null;
      const frameH = srcImg?.height ?? 120;
      const strip = this.add
        .tileSprite(seg.x0 + len / 2, top, len, meta.height, key)
        .setOrigin(0.5, 0)
        .setDepth(10 + (seg.y < GROUND_Y ? 0.02 : 0));
      strip.tileScaleX = meta.width / (srcImg?.width ?? 1280);
      strip.tileScaleY = meta.height / frameH;
    }
    this.groundGroup.refresh();
    if (c === 12) {
      // F13 cave shade (code only, no new art): darkens reused forest bg underground.
      this.add.rectangle(3100, 800, 1800, 620, 0x140b08, 0.88).setDepth(-35);
    }
    if (c === 16) {
      // F23 ravine shade: darkens reused forest bg under the deck line so
      // the lower safe floors read as a hollow, not a second surface.
      this.add.rectangle(this.level.width / 2, 880, this.level.width + 400, 560, 0x0d1a0c, 0.82).setDepth(-35);
    }
    if (this.chapter.pitKind === "lava") {
      for (let i = 0; i < ground.length - 1; i++) {
        const x0 = ground[i].x1;
        const x1 = ground[i + 1].x0;
        if (x1 - x0 < 8) continue;
        const lava = this.add.rectangle((x0 + x1) / 2, GAME_H - 18, x1 - x0 + 30, 36, 0xff5a1a).setDepth(8);
        this.tweens.add({ targets: lava, alpha: 0.75, duration: 600 + i * 37, yoyo: true, repeat: -1 });
        this.add.rectangle((x0 + x1) / 2, GAME_H - 46, x1 - x0 + 30, 30, 0xffb347, 0.25).setDepth(8).setBlendMode(Phaser.BlendModes.ADD);
        this.time.addEvent({
          delay: 1800 + i * 211,
          loop: true,
          callback: () => {
            if (Math.abs(this.cameras.main.midPoint.x - (x0 + x1) / 2) < GAME_W) {
              this.fx("fx_lava", "burst", Phaser.Math.Between(x0 + 20, x1 - 20), GAME_H - 6, 0.35);
            }
          },
        });
      }
    }
  }

  private buildPlatforms() {
    const c = this.chapter.id;
    // PRUEBA ch11: no plat_*_11 textures exist — use ch10's (Angelo delivers art).
    const art = c === 11 ? 10 : c === 12 || c === 13 || c === 16 || c === 18 ? 1 : c === 19 ? 3 : c === 15 || c === 17 ? 2 : c; // ch15/17 plat_*_2; ch16/18 plat_*_1
    for (const p of this.level.platforms) {
      const key = `${PLATFORM_ART[p.prop]}_${art}`;
      const meta = PROPS[key as keyof typeof PROPS];
      this.add
        .image(p.x, p.y - meta.height * meta.surface, key)
        .setOrigin(0.5, 0)
        .setDisplaySize(meta.width, meta.height)
        .setDepth(12);
      if (this.chapter.id === 6) backPlatform(this, p.x, p.y, meta.width);
      const bw = meta.width * 0.88;
      const body = this.add.rectangle(p.x, p.y + 14, bw, 28).setVisible(false);
      this.platformGroup.add(body);
      const b = body.body as Phaser.Physics.Arcade.StaticBody;
      b.checkCollision.down = false;
      b.checkCollision.left = false;
      b.checkCollision.right = false;
      this.platformTops.push({ x0: p.x - bw / 2, x1: p.x + bw / 2, y: p.y });
    }
    this.platformGroup.refresh();
  }

  private buildProps() {
    const L = this.level;
    // PRUEBA ch11: no spikes_11 texture exists — use ch10's (Angelo delivers art).
    const spikesKey = `spikes_${this.chapter.id === 11 ? 10 : this.chapter.id === 12 || this.chapter.id === 13 ? 1 : this.chapter.id === 14 ? 7 : this.chapter.id === 15 || this.chapter.id === 17 ? 2 : this.chapter.id === 16 || this.chapter.id === 18 ? 1 : this.chapter.id === 19 ? 3 : this.chapter.id}`;
    const spikes = PROPS[spikesKey as keyof typeof PROPS];
    for (const s of L.spikes) {
      const w = spikes.width * 0.8;
      const h = spikes.height * 0.8;
      // v95 ch11: spikes_10's visible art ends at source row 299/406, so at
      // 0.8 scale the visible base floated ~3 px above the ground. Lower the
      // image 7 px (ch11 only — other chapters keep their own tuning) so the
      // visible base tucks ~4 px into the grass. Hazard zone unchanged.
      const imgY = this.chapter.id === 11 ? s.y + 11 : s.y + 4;
      this.add.image(s.x, imgY, spikesKey).setOrigin(0.5, 1).setDisplaySize(w, h).setDepth(14);
      const zone = this.add.rectangle(s.x, s.y - Math.min(h, 50) / 2, w * 0.75, Math.min(h, 50)).setVisible(false);
      this.hazards.add(zone);
    }

    for (const spot of L.checkpoints) {
      const flagKey = "flag";
      const spr = this.add.sprite(spot.x, spot.y + 4, flagKey).setDepth(15);
      spr.setScale(scaleForHeight(flagKey, 92));
      applyOrigin(spr, flagKey);
      spr.play(`${flagKey}:down`).setTint(0x9a94b0);
      this.checkpoints.push({ spot, sprite: spr, active: false });
    }

    for (const h of L.hearts) this.addHeart(h.x, h.y);
    for (const g of L.gems) this.gems.push(this.addBobber("stargem", g.x, g.y, 46));
    for (const s of L.stars) this.stars.push(this.addBobber("starshield", s.x, s.y, 52));
    this.buildLadders();
    this.buildChests();
    this.buildGraves();
    this.buildDownArrow();

    this.portal = new Portal(this, L.portal.x, !this.info.boss, L.portal.y);
    if (this.info.goal === "reach") this.portal.open(true);
    else {
      const word = this.info.goal === "gems" ? "gems" : this.info.goal === "coins" ? "coins" : "left";
      this.portal.setRemaining(this.info.goal === "gems" ? L.gems.length : this.info.need, word);
    }
    this.buildPortalArrow();
  }

  /** PRUEBA ch11: code-drawn ladders (two rails + rungs, no art yet — Angelo
   *  delivers the old/mouldy ladder look later). */
  private buildLadders() {
    for (const lad of this.level.ladders) {
      const g = this.add.graphics().setDepth(12);
      g.lineStyle(5, 0x6b4a2a, 1);
      g.beginPath().moveTo(lad.x - 22, lad.yTop).lineTo(lad.x - 22, lad.yBottom).strokePath();
      g.beginPath().moveTo(lad.x + 22, lad.yTop).lineTo(lad.x + 22, lad.yBottom).strokePath();
      g.lineStyle(4, 0x8a6238, 1);
      for (let y = lad.yTop + 24; y < lad.yBottom - 8; y += 44) {
        g.beginPath().moveTo(lad.x - 22, y).lineTo(lad.x + 22, y).strokePath();
      }
    }
  }

  /** PRUEBA ch11: hammer-breakable chests (v93 real art: chest_11.png,
   *  156x120 shown at 78x60 — same size/position/collision as before).
   *  Breaking one drops 3 coins — future shop currency. */
  private buildChests() {
    ensureChestTexture(this);
    ensureCoinTexture(this);
    this.chestGroup = this.physics.add.staticGroup();
    for (const c of this.level.chests) {
      // v95: chest_11.png's visible art ends at source row 104/120, so at
      // 78x60 display the visible base sat 16 px ABOVE seg.y (measured
      // from the texture alpha + confirmed 17 px in the 2026-11-15 audit
      // screenshot). Lower image + body 20 px so the visible base tucks
      // 4 px into the grass band (base at seg.y + 4). The body is also
      // shortened to the VISIBLE chest (72x42, top at seg.y - 39): the old
      // 76-tall body stuck 17 px above the visible lid, so Angely floated
      // above the chest when standing on it. Sides still fully blocked.
      const body = this.add.rectangle(c.x, c.y - 18, 72, 42).setVisible(false);
      this.chestGroup.add(body);
      const img = this.add.image(c.x, c.y - 18, "chest").setDisplaySize(78, 60).setDepth(14);
      this.chests.push({ x: c.x, y: c.y, img, body, broken: false });
    }
    this.chestGroup.refresh();
  }

  /** PRUEBA ch11: decorative tombstones (ch10 block texture, grey tint).
   *  No physics — they never block Angely or the enemies.
   *  v95: block_10's visible art ends at source row 279/375, so at 64x76
   *  display the visible base floated ~15 px above the ground. Lower 19 px
   *  so the visible base tucks ~4 px into the grass band (base at seg.y+4).
   *  Still a dark cube — a real tombstone shape needs new art (flagged). */
  private buildGraves() {
    for (const gr of this.level.graves) {
      this.add.image(gr.x, gr.y - 15, "block_10").setDisplaySize(64, 76).setDepth(11).setTint(0x9aa0b8);
    }
  }

  /** PRUEBA ch11 (11-1): gold down-arrow bobbing over the breakable floor,
   *  telling Angely to go down. Hides once the plug breaks or she is below. */
  private buildDownArrow() {
    const spot = this.level.downArrow;
    if (!spot) return;
    this.downArrowX = spot.x;
    const g = this.add.graphics();
    g.fillStyle(0xffd75a, 1).fillTriangle(0, 26, -22, -8, 22, -8);
    g.lineStyle(3, 0x2a1640, 1).strokeTriangle(0, 26, -22, -8, 22, -8);
    const t = this.add.text(0, 44, "DOWN!", { fontFamily: FONT, fontSize: "18px", fontStyle: "bold", color: "#ffd75a", stroke: "#2a1640", strokeThickness: 5 }).setOrigin(0.5, 0);
    this.downArrow = this.add.container(spot.x, spot.y, [g, t]).setDepth(50);
    this.tweens.add({ targets: this.downArrow, y: spot.y + 14, duration: 700, yoyo: true, repeat: -1, ease: "Sine.inOut" });
  }

  /** Points at the open portal while it's off screen. */
  private buildPortalArrow() {
    const g = this.add.graphics();
    g.fillStyle(0x9ff5ff, 1).fillTriangle(18, 0, -12, -18, -12, 18);
    g.lineStyle(3, 0x1b0f2e, 1).strokeTriangle(18, 0, -12, -18, -12, 18);
    const t = this.add
      .text(-22, 0, "PORTAL", { fontFamily: "Trebuchet MS", fontSize: "18px", fontStyle: "bold", color: "#9ff5ff", stroke: "#1b0f2e", strokeThickness: 5 })
      .setOrigin(1, 0.5);
    this.portalArrow = this.add.container(0, 0, [g, t]).setDepth(96).setVisible(false);
  }

  private setupWeapons() {
    const save = loadSave();
    const owned = new Set<WeaponId>([...save.weapons, ...weaponsBefore(this.info.index)]);
    if (owned.size !== save.weapons.length) updateSave({ weapons: WEAPON_ORDER.filter((w) => owned.has(w)) });
    const list = WEAPON_ORDER.filter((w) => owned.has(w));
    for (const w of list) this.player.giveWeapon(w, false);
    if (list.length) this.player.weapon = list[list.length - 1];

    const wp = this.level.weapon;
    if (!wp || owned.has(wp.kind)) return;
    if (wp.kind === "sword") {
      this.swordStone = this.add.sprite(wp.x, wp.y + 84, "sword_stone").setDepth(15);
      this.swordStone.setScale(scaleForHeight("sword_stone", 92));
      applyOrigin(this.swordStone, "sword_stone");
      this.add
        .particles(wp.x, wp.y + 30, "dot", {
          speed: { min: 10, max: 40 },
          scale: { start: 0.35, end: 0 },
          lifespan: 1000,
          tint: 0x9ff5ff,
          blendMode: Phaser.BlendModes.ADD,
          frequency: 90,
        })
        .setDepth(16)
        .setName("swordGlow");
      return;
    }
    const key = `weapon_${wp.kind}` as SpriteKey;
    const sprite = this.add.sprite(wp.x, wp.y, key).setDepth(50);
    sprite.setScale(scaleForHeight(key, 84));
    applyOrigin(sprite, key);
    this.tweens.add({ targets: sprite, y: wp.y - 12, angle: 6, duration: 900, yoyo: true, repeat: -1, ease: "Sine.inOut" });
    const tints: Record<string, number[]> = { bow: [0x9ff5ff, 0xff8fd8], hammer: [0xffc35a, 0xffe7a3], wand: [0xffe27a, 0xff8fd8], ray: [0xff7ad9, 0x9ef6ff] };
    const glow = this.add
      .particles(wp.x, wp.y, "dot", {
        speed: { min: 10, max: 50 },
        scale: { start: 0.4, end: 0 },
        lifespan: 1100,
        tint: tints[wp.kind],
        blendMode: Phaser.BlendModes.ADD,
        frequency: 70,
      })
      .setDepth(49);
    this.weaponPickup = { sprite, kind: wp.kind, glow };
  }

  private publishWeapons() {
    this.registry.set("weapons", [...this.player.weapons]);
    this.registry.set("weapon", this.player.weapon);
  }

  private addHeart(x: number, y: number, ttlMs = 0) {
    const key = "heart";
    const spr = this.add.sprite(x, y, key).setDepth(50);
    spr.setScale(scaleForHeight(key, 34));
    applyOrigin(spr, key);
    spr.play(`${key}:glow`);
    const p: Pickup = { sprite: spr, baseY: y, taken: false };
    this.tweens.add({ targets: spr, y: y - 8, duration: 700, yoyo: true, repeat: -1, ease: "Sine.inOut" });
    this.hearts.push(p);
    // Combat-dropped hearts expire: an uncollected drop fades out instead
    // of littering the arena floor for the whole fight.
    if (ttlMs > 0) {
      this.time.delayedCall(ttlMs, () => {
        if (p.taken || !p.sprite.active) return;
        p.taken = true;
        this.tweens.killTweensOf(p.sprite);
        this.tweens.add({ targets: p.sprite, alpha: 0, duration: 400, onComplete: () => p.sprite.destroy() });
      });
    }
    return p;
  }

  /** F26: secret heart revealed by the lit sun crystal. */
  spawnSecretHeart(x: number, y: number) { return this.addHeart(x, y); }

  addHazard(zone: Phaser.GameObjects.Rectangle) {
    this.hazards.add(zone);
  }

  // ----------------------------------------------------------- level modes

  /** The collapse (ruins) or avalanche (ice) that chases Angely in chase levels. */
  private buildChaseWall() {
    const ice = this.chapter.id === 4;
    const color = ice ? 0xf2f8ff : 0x3a3048;
    const body = this.add.rectangle(-40, -100, 120, GAME_H + 300, color).setOrigin(0, 0);
    const edge = this.add.image(80, GAME_H / 2, "glow").setTint(ice ? 0xffffff : 0x8a7fa8).setDisplaySize(220, GAME_H * 1.6).setAlpha(0.8);
    this.chaseWall = this.add.container(0, 0, [body, edge]).setDepth(70);
    this.chaseDust = this.add
      .particles(0, 0, "dot", {
        x: { min: -20, max: 110 },
        y: { min: -40, max: GAME_H },
        speedX: { min: 40, max: 160 },
        speedY: ice ? { min: 40, max: 160 } : { min: 120, max: 320 },
        scale: { start: ice ? 1.1 : 0.9, end: 0.2 },
        alpha: { start: 0.9, end: 0 },
        lifespan: 900,
        tint: ice ? [0xffffff, 0xe6f6ff, 0xcfe8ff] : [0x6a5f80, 0x8a7a9a, 0x4a4060],
        frequency: 16,
      })
      .setDepth(71);
  }

  private updateChase(time: number, delta: number) {
    const cam = this.cameras.main;
    const p = this.player;
    const maxX = this.level.width - GAME_W;
    if (!this.chaseOn && (time > this.chaseStartAt || p.x > 700) && p.alive && !this.cutscene) {
      this.chaseOn = true;
      Audio.sfx("boss_roar");
      cam.shake(600, 0.006);
      const rush = this.chapter.id === 4 ? "AVALANCHE!" : this.chapter.id === 8 ? "SANDSTORM!" : "RUN!";
      this.game.events.emit("hud:banner", rush);
    }
    if (this.chaseOn && !this.ending && p.alive) {
      const k = Phaser.Math.Clamp(this.chaseX / maxX, 0, 1);
      const speed = 96 + 36 * k;
      this.chaseX = Math.min(maxX, this.chaseX + (speed * delta) / 1000);
      if (Math.floor(time / 900) !== Math.floor((time - delta) / 900)) cam.shake(200, 0.0025);
    }
    const target = Phaser.Math.Clamp(Math.max(this.chaseX, p.x - 820), 0, maxX);
    cam.setScroll(target, 0);
    if (!this.chaseOn) this.chaseX = Math.max(0, Math.min(target, p.x - 500));
    const left = this.chaseOn ? this.chaseX : -400;
    this.chaseWall?.setPosition(left, 0);
    this.chaseDust?.setPosition(left, 0);
    if (this.chaseOn && p.alive && !this.ending && p.x < this.chaseX + 90) {
      this.toast("Caught! Keep running!");
      p.fall(...this.safeSpotAhead());
    }
  }

  /** Solid ground a little ahead of the chase wall, for respawning. */
  private safeSpotAhead(): [number, number] {
    for (let x = this.chaseX + 380; x < this.chaseX + 1100; x += 20) {
      const seg = groundAt(this.level.ground, x, 50);
      if (seg && !this.mech.blocked(x)) return [x, seg.y - 80];
    }
    return [this.respawn.x, this.respawn.y];
  }

  /** Climb levels: the storm flood rising from below. */
  private buildFlood() {
    this.floodY = GROUND_Y + 220;
    const body = this.add.rectangle(0, 0, GAME_W + 200, 1600, 0x22073d, 0.9).setOrigin(0, 0);
    const top = this.add.image(GAME_W / 2, 0, "glow").setTint(0xb57cff).setDisplaySize(GAME_W * 2.2, 120).setAlpha(0.9).setBlendMode(Phaser.BlendModes.ADD);
    const sparks = this.add.particles(0, 0, "dot", {
      x: { min: 0, max: GAME_W },
      y: { min: -10, max: 20 },
      speedY: { min: -90, max: -20 },
      lifespan: 700,
      scale: { start: 0.5, end: 0 },
      tint: [0xd2a4ff, 0xfff27a],
      blendMode: Phaser.BlendModes.ADD,
      frequency: 30,
    });
    this.flood = this.add.container(-100, this.floodY, [body, top, sparks]).setDepth(75);
  }

  private updateFlood(time: number, delta: number) {
    if (!this.flood) return;
    const p = this.player;
    // Grace countdown: only playable updates count (not ending, not cutscene,
    // player alive). Delta is capped so a loop stall cannot eat the grace in
    // one step. Toast fires once, on the crossing update, same as before.
    if (this.floodGrace > 0 && !this.ending && !this.cutscene && p.alive) {
      this.floodGrace -= Math.min(delta, 100);
      if (this.floodGrace <= 0) this.toast("The storm is rising! CLIMB!");
    }
    if (this.floodGrace <= 0 && !this.ending && !this.cutscene && p.alive) {
      const climbed = Phaser.Math.Clamp((GROUND_Y - this.floodY) / (GROUND_Y - this.level.top), 0, 1);
      // Never fall too far behind Angely, never rush her.
      const lag = this.floodY - p.body.bottom;
      const speed = (34 + 22 * climbed) * (lag > 700 ? 3 : 1);
      this.floodY -= (speed * delta) / 1000;
      if (Math.floor(time / 2600) !== Math.floor((time - delta) / 2600)) {
        this.cameras.main.flash(120, 140, 90, 200);
        Audio.sfx("boss_swoop");
      }
    }
    this.flood.setY(this.floodY);
    for (const e of this.enemies) if (e.alive && e.body.top > this.floodY + 20) e.remove();
    if (p.alive && !this.ending && p.body.bottom > this.floodY + 24) {
      this.toast("Swept by the storm!");
      p.fall(this.respawn.x, this.respawn.y);
      this.floodY = Math.max(this.floodY, this.respawn.y + 560);
    }
  }

  private buildWater() {
    this.water = this.add.rectangle(0, 0, GAME_W, GAME_H, 0x1e6fb8, 0.16).setOrigin(0).setDepth(94);
    // Bubbles now come from the AtmosphereManager chapter-7 preset.
  }

  // ----------------------------------------------------------------- update

  update(time: number, delta: number) {
    let input = this.keyboard.read();
    this.jumpHeld = input.jumpHeld;
    if (input.pausePressed && !this.cutscene) this.pauseGame();

    if (this.level.mode === "chase") this.updateChase(time, delta);
    this.placeScreenLayers();
    this.updateLowHealthFeedback(time);
    this.portal.update(time, delta);

    if (this.ending) {
      this.player.update(time, delta, NO_INPUT);
      return;
    }
    if (this.cutscene) input = this.scriptedInput();
    if (input.swapPressed) this.swapWeapon();
    if (input.specialPressed) this.special?.send("TRIGGER");

    // Fase 2 dash: double-tap a direction (joystick/keyboard/gamepad axis
    // edge) = short burst, 900ms cooldown. Not in swim/boss/cutscene.
    const axisSign = Math.abs(input.axis) > 0.6 ? Math.sign(input.axis) : 0;
    if (axisSign !== 0 && this.prevAxisSign === 0) {
      if (axisSign === this.lastTapSign && time - this.lastTapAt < 450 && time > this.dashReadyAt
        && !this.player.ziplining && !this.player.carting && !this.cutscene && !this.info.boss && this.level.mode !== "swim" && this.player.alive) {
        this.dashReadyAt = time + 900;
        this.player.startDash(axisSign as 1 | -1, time);
        this.fx("fx_dust", "puff", this.player.x - axisSign * 30, this.player.body.bottom - 10, 0.22);
        this.lastTapAt = -1000;
        this.lastTapSign = 0;
      } else {
        this.lastTapAt = time;
        this.lastTapSign = axisSign;
      }
    }
    this.prevAxisSign = axisSign;
    this.player.pushing = this.mech.pushCheck(this.player, input.axis);
    this.player.update(time, delta, input);
    this.updatePilotCamera(delta);
    const shield = this.player.shieldLeft() > 0 ? Math.ceil(this.player.shieldLeft() / 1000) : 0;
    if (shield !== this.shieldShown) {
      this.shieldShown = shield;
      this.registry.set("shield", shield);
    }
    const frozen = this.aiFrozen || this.cutscene;
    for (const e of this.enemies) e.update(time, frozen);
    // First-sight barks: Angely reacts the first time each enemy type gets close.
    if (!frozen && this.player.alive) {
      for (const e of this.enemies) {
        const key = e.type.key;
        if (this.seenTypes.has(key)) continue;
        if (Math.abs(e.x - this.player.x) < 460 && Math.abs(e.body.center.y - this.player.body.center.y) < 300) {
          this.seenTypes.add(key);
          const sight = SIGHT_BARKS[key];
          if (sight) Barks.play(this, [sight], 0.85);
          else Barks.play(this, ["bark_rx_enemies"], 0.3);
        }
      }
    }
    this.enemies = this.enemies.filter((e) => e.alive);
    if (this.boss && !this.cutscene) this.boss.update(time, delta);
    else this.boss?.update(time, 0);
    if (this.veilState === "fight" && this.boss instanceof CrystalVeilBoss && this.boss.alive && time >= this.nextVeilWave) this.spawnVeilWave();
    this.mech.update(time, delta);
    this.updateFlood(time, delta);

    this.checkFall();
    this.checkPickups(time);
    // PRUEBA ch11: the down-arrow goes away once the floor plug is smashed
    // or Angely is already below ground.
    if (this.downArrow && (this.mech.wallBrokenAt(this.downArrowX) || this.player.body.center.y > GROUND_Y + 200)) {
      this.tweens.killTweensOf(this.downArrow);
      this.downArrow.destroy();
      this.downArrow = undefined;
    }
    this.updateProjectiles();
    this.updateHomingStars(delta);
    this.updateArrows();
    this.checkBoss();
    if (time > this.nextDespawn) this.despawnFar(time);
    if (!frozen && !this.info.boss) this.spawnTick(time);
    this.updatePortalArrow(time);

  }

  private updateLowHealthFeedback(time: number) {
    const vignette = this.lowHealthVignette;
    if (!vignette) return;
    const low = this.player.hearts === 1 && this.player.alive && !this.ending;
    if (!low) {
      if (this.lowHealthActive) {
        this.lowHealthActive = false;
        this.tweens.killTweensOf(vignette);
        vignette.setAlpha(0);
      }
      return;
    }
    if (!this.lowHealthActive) {
      this.lowHealthActive = true;
      this.lastLowHealth = time - 1100;
    }
    // Feel package 2026-10-26: vignette pulse 0.20 -> 0.32 -> 0.20, heartbeat
    // every ~1100ms. With MAX_HEARTS = 5, hearts === 1 is both the <=30%
    // vignette tier and the <=20% heartbeat tier; a <=10% faster tier cannot
    // exist (0 hearts is death), so it is deliberately not added.
    if (time - this.lastLowHealth < 1100) return;
    this.lastLowHealth = time;
    Audio.sfx("low_health");
    this.tweens.killTweensOf(vignette);
    vignette.setAlpha(0.32);
    this.tweens.add({ targets: vignette, alpha: 0.20, duration: 900, ease: "Sine.out" });
  }

  private scriptedInput(): FrameInput {
    let axis = 0;
    if (this.scriptX !== null) {
      const dx = this.scriptX - this.player.x;
      if (Math.abs(dx) > 10) axis = Math.sign(dx) * 0.55;
      else this.scriptX = null;
    }
    return { ...NO_INPUT, axis };
  }

  private swapWeapon() {
    const w = this.player.swapWeapon();
    if (!w) return;
    Audio.sfx("weapon_swap");
    this.publishWeapons();
  }

  private updatePortalArrow(time: number) {
    const view = this.cameras.main.worldView;
    const climb = this.level.mode === "climb";
    const off = climb ? this.portal.cy < view.y + 10 : this.portal.cx > view.right - 20 || this.portal.cx < view.x + 20;
    const show = this.portal.isOpen && !this.ending && !this.cutscene && off && this.portal.visible;
    this.portalArrow.setVisible(show);
    if (!show) return;
    const bob = Math.sin(time / 160) * 8;
    const label = this.portalArrow.list[1] as Phaser.GameObjects.Text;
    if (climb) {
      this.portalArrow.setPosition(view.centerX + 260, view.y + 130 - bob).setAngle(-90).setScale(1);
      label.setAngle(90).setOrigin(0.5, -0.6).setScale(1);
      return;
    }
    const right = this.portal.cx > view.right;
    this.portalArrow.setAngle(0).setPosition(right ? view.right - 40 + bob : view.x + 40 - bob, view.y + 190);
    this.portalArrow.setScale(right ? 1 : -1, 1);
    label.setAngle(0).setScale(right ? 1 : -1, 1).setOrigin(right ? 1 : 0, 0.5);
  }

  private checkFall() {
    const p = this.player;
    if (!p.alive) return;
    // PRUEBA ch11: the fall floor follows the LOWEST ground, not the screen —
    // underground floors sit at y=1000, below the old GAME_H + 80 line.
    // Math.max keeps every other level exactly as before.
    const maxGround = Math.max(...this.level.ground.map((g) => g.y));
    const limit = this.chapter.pitKind === "lava" ? GAME_H - 24 : Math.max(GAME_H + 80, maxGround + 80);
    if (p.body.bottom > limit) {
      if (this.chapter.pitKind === "lava") this.fx("fx_lava", "burst", p.x, GAME_H - 4, 0.45);
      if (this.level.mode === "chase" && this.chaseOn) p.fall(...this.safeSpotAhead());
      else p.fall(this.respawn.x, this.respawn.y);
    }
  }

  private setGoal(have: number) {
    this.goal.have = have;
    this.registry.set("goal", { ...this.goal });
    const left = this.goal.need - have;
    const word = this.goal.kind === "gems" ? "gems" : this.goal.kind === "coins" ? "coins" : "left";
    this.portal.setRemaining(left, word);
    if (left <= 0 && !this.portal.isOpen) {
      if (this.goal.need > 0) Barks.play(this, ["bark_rx_gems"], 1, true);
      this.openPortal();
    }
  }

  private checkPickups(time: number) {
    const pb = this.player.bounds();
    for (const h of this.hearts) {
      if (h.taken) continue;
      const hb = new Phaser.Geom.Rectangle(h.sprite.x - 18, h.sprite.y - 18, 36, 36);
      if (!Phaser.Geom.Rectangle.Overlaps(pb, hb)) continue;
      if (this.player.heal()) {
        h.taken = true;
        // v80: real heal only (heal() is false at full life, so the heart
        // stays and nothing plays — Angelo's rule 2026-11-12). New soft
        // sound (B2 Arpegio bajo) + small mint pluses from her body.
        Audio.sfx("heal");
        this.vfx.healBurst(() => this.player.x, () => this.player.body.center.y - 10);
        Barks.play(this, ["angely_bark_03"], 0.4);
        this.tweens.killTweensOf(h.sprite);
        this.tweens.add({ targets: h.sprite, scale: h.sprite.scale * 2, alpha: 0, y: h.sprite.y - 30, duration: 350, onComplete: () => h.sprite.destroy() });
        this.fx("fx_spark", "hit", h.sprite.x, h.sprite.y, 0.25, 0xff8fb0);
      }
    }
    this.hearts = this.hearts.filter((h) => !h.taken);

    for (const g of this.gems) {
      if (g.taken) continue;
      const gb = new Phaser.Geom.Rectangle(g.sprite.x - 22, g.sprite.y - 22, 44, 44);
      if (!Phaser.Geom.Rectangle.Overlaps(pb, gb)) continue;
      g.taken = true;
      Audio.sfx("gem");
      Barks.play(this, ["angely_bark_03"], 0.4);
      this.tweens.killTweensOf(g.sprite);
      this.tweens.add({ targets: g.sprite, scale: 1.6, alpha: 0, y: g.sprite.y - 40, duration: 400, onComplete: () => g.sprite.destroy() });
      this.fx("fx_spark", "hit", g.sprite.x, g.sprite.y, 0.35, 0x9ff5ff);
      this.vfx.collectBurst(g.sprite.x, g.sprite.y);
      const have = this.goal.have + 1;
      this.setGoal(have);
      if (have < this.goal.need) this.toast(`Star gem ${have} / ${this.goal.need}`);
    }

    for (const s of this.stars) {
      if (s.taken) continue;
      const sb = new Phaser.Geom.Rectangle(s.sprite.x - 24, s.sprite.y - 24, 48, 48);
      if (!Phaser.Geom.Rectangle.Overlaps(pb, sb)) continue;
      s.taken = true;
      Audio.sfx("heart_pickup");
      this.player.grantShield();
      Barks.play(this, ["angely_bark_07"], 1, true);
      this.tweens.killTweensOf(s.sprite);
      this.tweens.add({ targets: s.sprite, scale: s.sprite.scale * 1.8, alpha: 0, y: s.sprite.y - 36, duration: 380, onComplete: () => s.sprite.destroy() });
      this.fx("fx_spark", "hit", s.sprite.x, s.sprite.y, 0.45, 0xfff27a);
      this.vfx.collectBurst(s.sprite.x, s.sprite.y);
      this.toast("Star Shield! Nothing can touch you for 15 seconds.");
    }
    this.stars = this.stars.filter((s) => !s.taken);

    // PRUEBA ch11: coins from broken chests — banked into the save (future shop currency).
    for (const c of this.coinPickups) {
      if (c.taken) continue;
      // v93: the glow rides the coin while it bobs/spins.
      if (c.glow) c.glow.setPosition(c.sprite.x, c.sprite.y);
      const cb = new Phaser.Geom.Rectangle(c.sprite.x - 18, c.sprite.y - 18, 36, 36);
      if (!Phaser.Geom.Rectangle.Overlaps(pb, cb)) continue;
      c.taken = true;
      this.coinsTotal += 1;
      addCoins(1);
      this.registry.set("coins", this.coinsTotal);
      // F6 (PRUEBA): in ch11 the portal opens by collecting coins from
      // broken chests. Only coins picked up THIS level count — the banked
      // save total never feeds the goal.
      if (this.goal.kind === "coins") {
        const have = this.goal.have + 1;
        this.setGoal(have);
        if (have < this.goal.need) this.toast(`Coin ${have} / ${this.goal.need}`);
      }
      Audio.sfx("coin");
      this.tweens.killTweensOf(c.sprite);
      if (c.glow) {
        this.tweens.killTweensOf(c.glow);
        c.glow.destroy();
        c.glow = undefined;
      }
      this.tweens.add({ targets: c.sprite, scale: 1.2, alpha: 0, y: c.sprite.y - 30, duration: 300, onComplete: () => c.sprite.destroy() });
      this.fx("fx_spark", "hit", c.sprite.x, c.sprite.y, 0.3, 0xffd75a);
    }
    this.coinPickups = this.coinPickups.filter((c) => !c.taken);

    for (const c of this.checkpoints) {
      if (!c.active && Math.abs(this.player.x - c.spot.x) < 40 && Math.abs(this.player.body.bottom - c.spot.y) < 30 && this.player.alive) {
        c.active = true;
        this.respawn = { x: c.spot.x, y: c.spot.y - 80 };
        // v61 (Angelo, 2026-11-06): reaching a checkpoint restores all hearts.
        while (this.player.heal()) { /* heal() returns false at MAX_HEARTS */ }
        c.sprite.clearTint().play(`${c.sprite.texture.key}:up`);
        Audio.sfx("checkpoint");
        Barks.play(this, ["bark_rx_checkpoint"], 0.7);
        this.toast("Checkpoint! Hearts restored!");
        this.fx("fx_spark", "hit", c.spot.x, c.spot.y - 70, 0.3, 0xffe27a);
        this.vfx.checkpointSparkle(c.spot.x, c.spot.y - 70);
        // v80: the same small heal burst from her body on checkpoint touch.
        this.vfx.healBurst(() => this.player.x, () => this.player.body.center.y - 10);
      }
    }

    if (this.swordStone && Math.abs(this.player.x - this.swordStone.x) < 50 && this.player.grounded && this.player.alive) {
      this.collectSword();
    }
    const wp = this.weaponPickup;
    if (wp && Math.abs(this.player.x - wp.sprite.x) < 50 && Math.abs(this.player.body.center.y - wp.sprite.y) < 110 && this.player.alive) {
      this.collectWeapon();
    }

    const nearPortal = Math.abs(this.player.x - this.portal.cx) < 40 && Math.abs(this.player.body.bottom - this.portal.baseY) < 60;
    if (nearPortal && this.player.alive && !this.cutscene && this.portal.visible) {
      if (this.portal.isOpen) this.enterPortal();
      else if (time - this.lastPortalHint > 3000) {
        this.lastPortalHint = time;
        const left = this.goal.need - this.goal.have;
        this.toast(
          this.goal.kind === "gems"
            ? `The portal is sealed. Find ${left} more star gem${left === 1 ? "" : "s"}!`
            : this.goal.kind === "coins"
              ? `The portal is sealed. Find ${left} more coin${left === 1 ? "" : "s"} in the chests!`
              : `The portal is sealed. Defeat ${left} more enemies!`,
        );
      }
    }
  }

  private weaponToast(w: WeaponId) {
    const pad = Gamepad.connected;
    const touch = useTouchUi(this) && !pad;
    const attack = touch ? `tap ${w.toUpperCase()}` : pad ? "press X" : "press J";
    const swap = this.player.weapons.length > 1 ? (touch ? " • TAP the weapon icon to change" : pad ? " • Y to swap" : " • Q to swap") : "";
    const what: Record<WeaponId, string> = { sword: "attack", bow: "shoot arrows", hammer: "smash", wand: "cast homing stars", ray: "zap a pink bolt" };
    this.toast(`${WEAPON_NAMES[w]} found! ${attack[0].toUpperCase()}${attack.slice(1)} to ${what[w]}${swap}`);
  }

  private collectSword() {
    const stone = this.swordStone!;
    this.swordStone = undefined;
    this.player.facing = stone.x > this.player.x ? 1 : -1;
    this.player.playPickup(() => {
      this.player.giveWeapon("sword");
      this.publishWeapons();
      this.weaponToast("sword");
    });
    addWeapon("sword");
    Audio.sfx("sword_pickup");
    Barks.play(this, ["bark_rx_weapon"], 0.8);
    this.cameras.main.flash(300, 200, 240, 255);
    // v79: the stone MUST go away when the sword is taken. It used to only
    // get greyed out (setTint) and stay in the scene forever — after a
    // reset the pedestal was still standing even though the sword was
    // already owned. Fade it out like every other weapon pickup, destroy
    // the stone and its glow emitter, so nothing is left to reappear.
    this.tweens.killTweensOf(stone);
    this.tweens.add({ targets: stone, alpha: 0, duration: 300, onComplete: () => stone.destroy() });
    const glow = this.children.getByName("swordGlow") as Phaser.GameObjects.Particles.ParticleEmitter | null;
    glow?.stop();
    glow?.destroy();
    this.fx("fx_spark", "hit", stone.x, stone.y - 60, 0.45, 0x9ff5ff);
  }

  private collectWeapon() {
    const wp = this.weaponPickup!;
    this.weaponPickup = undefined;
    addWeapon(wp.kind);
    wp.glow.stop();
    this.tweens.killTweensOf(wp.sprite);
    Audio.sfx("weapon_pickup");
    Barks.play(this, ["bark_rx_weapon"], 0.8);
    this.cameras.main.flash(300, 255, 230, 180);
    this.fx("fx_spark", "hit", wp.sprite.x, wp.sprite.y, 0.5, 0xffe27a);
    this.tweens.add({ targets: wp.sprite, x: this.player.x, y: this.player.body.top - 60, scale: wp.sprite.scale * 1.3, angle: 0, duration: 400, ease: "Back.out" });
    this.tweens.add({ targets: wp.sprite, alpha: 0, delay: 900, duration: 300, onComplete: () => wp.sprite.destroy() });
    this.player.playPickup(() => {
      this.player.giveWeapon(wp.kind);
      this.publishWeapons();
      this.weaponToast(wp.kind);
    }, false, wp.kind);
  }

  // ----------------------------------------------------------------- combat

  private onPlayerTouchEnemy(rect: Phaser.GameObjects.Rectangle) {
    const e = rect.getData("enemy") as Enemy | undefined;
    const p = this.player;
    if (!e || !e.alive || !p.alive || this.ending || this.cutscene) return;
    const stomping = p.body.velocity.y > 40 && p.prevBottom <= e.body.top + 18 + p.body.velocity.y * 0.02;
    if (stomping) {
      p.stompBounce(this.keyboardJumpHeld());
      Audio.sfx("stomp");
      if (e.type.key === "squish") Barks.play(this, ["bark_sq_stomp"], 0.75);
      else {
        const fam = STOMP_BARKS[e.type.key];
        const pool: SfxName[] = fam ? [fam, "angely_bark_03", "angely_bark_10"] : ["angely_bark_03", "angely_bark_10"];
        Barks.play(this, pool, 0.65);
      }
      this.fx("fx_dust", "puff", e.x, e.body.top + 10, 0.28);
      e.takeDamage(1, "stomp", p.x);
      return;
    }
    // Star Shield (Angelo 2026-11-14): while the star is active, touching a
    // small enemy defeats it. Bosses never reach this handler (separate
    // this.boss path) and are untouched by the shield either way: hurt()
    // already no-ops while shielded, and touch never damages a boss.
    if (p.shielded) {
      e.takeDamage(99, "shield", p.x);
      return;
    }
    if (e.harmful) p.hurt(e.x, HURT_BARKS[e.type.key] ? [HURT_BARKS[e.type.key]] : undefined);
  }

  private keyboardJumpHeld() {
    return this.jumpHeld || touchState.jumpHeld;
  }

  private enemyBounds(e: Enemy) {
    return new Phaser.Geom.Rectangle(e.body.x, e.body.y, e.body.width, e.body.height);
  }

  /** Damage everything overlapping r once (tracked in hits). Returns true if anything was hit. */
  private hitArea(r: Phaser.Geom.Rectangle, hits: Set<unknown>, dmg: number, kind: DamageKind, fromX: number, tint?: number) {
    let any = false;
    for (const e of this.enemies) {
      if (!e.alive || hits.has(e) || !Phaser.Geom.Rectangle.Overlaps(r, this.enemyBounds(e))) continue;
      hits.add(e);
      if (e.takeDamage(dmg, kind, fromX)) this.fx("fx_spark", "hit", e.x, e.body.center.y, 0.28, tint);
      any = true;
    }
    if (this.boss?.vulnerable && !hits.has(this.boss) && Phaser.Geom.Rectangle.Overlaps(r, this.boss.hitbox())) {
      hits.add(this.boss);
      this.boss.takeDamage(dmg, kind, fromX);
      this.chargeBossDamage(dmg);
      any = true;
    }
    return any;
  }

  /**
   * Central camera presets: the single place for combat camera feedback.
   * Existing scattered shakes migrate here opportunistically; new code
   * must use a preset, not a raw shake call.
   */
  cameraKick(preset: "light" | "heavy" | "hammer" | "slam" | "parry" | "explosion" | "landing"): void {
    const table: Record<string, [number, number]> = {
      light: [90, 0.006],
      heavy: [160, 0.008],
      hammer: [160, 0.01],
      slam: [180, 0.006],
      parry: [120, 0.007],
      explosion: [300, 0.008],
      landing: [140, 0.005],
    };
    const [ms, amp] = table[preset];
    this.cameras.main.shake(ms, amp);
  }

  /** Hit-stop: freeze the world for a few frames on impact (game feel). */
  hitStop(ms = 70): void {
    if (this.hitStopActive || this.physics.world.isPaused) return;
    this.hitStopActive = true;
    this.physics.pause();
    this.time.delayedCall(ms, () => {
      this.physics.resume();
      this.hitStopActive = false;
    });
  }

  /**
   * Impact frame: the whole screen flashes white then black for 2 frames on
   * strong hits (game feel, reels 2-3). Phaser 4 removed camera post
   * pipelines, so the former true-grayscale pipeline is gone; this uses
   * the white/black flash (white 0.85 rect 33ms -> black 0.6 rect
   * 33ms -> destroy) PLUS a Phaser 4 camera ColorMatrix grayscale held
   * ~34ms (time-based, not frame-counted — a 120 Hz device would otherwise
   * shorten it), then removed. The effect always removes itself.
   */
  impactFrame(): void {
    const flash = this.add.rectangle(0, 0, this.scale.width, this.scale.height, 0xffffff, 0.85)
      .setOrigin(0).setScrollFactor(0).setDepth(9999);
    this.time.delayedCall(33, () => flash.setFillStyle(0x000000, 0.6));
    this.time.delayedCall(66, () => flash.destroy());
    // Phaser 4 grayscale restore (cameras need no enableFilters step):
    // external ColorMatrix so the whole screen desaturates with the flash.
    const cm = this.cameras.main.filters.external.addColorMatrix();
    cm.colorMatrix.grayscale(1);
    this.time.delayedCall(34, () => this.cameras.main.filters.external.remove(cm));
  }

  /** Slow-mo: dramatic slowdown on boss kill (game feel). */
  bossKillSlowMo(onDone?: () => void): void {
    const previousClockScale = this.time.timeScale;
    const previousTweenScale = this.tweens.timeScale;
    this.time.timeScale = 0.3;
    this.tweens.timeScale = 0.3;
    let done = false;
    const restore = (fromShutdown = false) => {
      if (done) return;
      done = true;
      this.time.timeScale = previousClockScale;
      this.tweens.timeScale = previousTweenScale;
      this.events.off(Phaser.Scenes.Events.SHUTDOWN, onShutdown);
      if (!fromShutdown) onDone?.();
    };
    const onShutdown = () => restore(true);
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, onShutdown);
    // The scene clock is slowed too, so 120 game-ms lasts about 400 real-ms.
    this.time.delayedCall(120, () => restore(false));
  }

  /**
   * Boss kill sequence (game feel, reel 5 #10): slow-mo -> freeze -> flash,
   * then onDone (the outro). Damage numbers are deliberately NOT part of
   * this (Angelo, 2026-10-25: rejected).
   */
  bossKillSequence(onDone: () => void): void {
    this.bossKillSlowMo(() => {
      this.physics.pause();
      this.time.delayedCall(150, () => {
        this.physics.resume();
        this.cameras.main.flash(150, 255, 255, 255);
        this.time.delayedCall(150, onDone);
      });
    });
  }

  /** F13 ground pound impact: dust ring + slam shake/sound, breaks only
   * marked cracked floors, stuns nearby ground enemies (no damage). */
  groundPoundImpact(x: number, floorY: number) {
    Audio.sfx("ground_slam");
    this.cameraKick("slam");
    this.hitStop(70);
    this.vfx.landDust(x, floorY);
    this.fx("fx_dust", "puff", x - 55, floorY, 0.45);
    this.fx("fx_dust", "puff", x + 55, floorY, 0.45);
    this.fx("fx_spark", "hit", x, floorY - 16, 0.4, 0xffd75a);
    const broke = this.mech.poundAt(x, floorY);
    if (broke) this.toast("The cracked floor broke open!");
    for (const e of this.enemies) {
      if (!e.alive || e.type.flying) continue;
      if (Math.abs(e.x - x) < 260 && Math.abs(e.body.bottom - floorY) < 40) e.stun(900);
    }
  }

  swordHit(r: Phaser.Geom.Rectangle, hits: Set<unknown>) {
    const before = hits.size;
    this.hitArea(r, hits, 1, "sword", this.player.x);
    if (hits.size > before) {
      Audio.sfx("sword_hit");
      this.cameraKick("light");
      this.hitStop(60);
      this.player.applyRecoil(this.player.facing);
    }
    if (!hits.has(this.mech) && this.mech.swordAt(r)) hits.add(this.mech);
    this.projectiles.getChildren().forEach((obj) => {
      const pr = obj as Phaser.Physics.Arcade.Sprite;
      if (pr.active && Phaser.Geom.Rectangle.Overlaps(r, pr.getBounds())) this.impactProjectile(pr, true);
    });
  }

  hammerHit(r: Phaser.Geom.Rectangle, hits: Set<unknown>, impactX: number, floorY: number, grounded: boolean) {
    Audio.sfx("hammer_smash");
    if (grounded) this.cameraKick("hammer");
    else this.cameras.main.shake(160, 0.005);
    this.hitStop(90);
    this.impactFrame();
    if (grounded) {
      this.fx("fx_dust", "puff", impactX - 30, floorY, 0.4);
      this.fx("fx_dust", "puff", impactX + 30, floorY, 0.4);
      this.fx("fx_spark", "hit", impactX, floorY - 20, 0.4, 0xffc35a);
    }
    for (const e of this.enemies) {
      if (!e.alive || hits.has(e)) continue;
      const eb = this.enemyBounds(e);
      const shock = grounded && !e.type.flying && Math.abs(e.x - impactX) < 200 && Math.abs(e.body.bottom - floorY) < 30;
      if (!Phaser.Geom.Rectangle.Overlaps(r, eb) && !shock) continue;
      hits.add(e);
      if (e.takeDamage(Phaser.Geom.Rectangle.Overlaps(r, eb) ? 2 : 1, "hammer", this.player.x)) this.fx("fx_spark", "hit", e.x, e.body.center.y, 0.32, 0xffc35a);
    }
    if (this.boss && !hits.has(this.boss) && Phaser.Geom.Rectangle.Overlaps(r, this.boss.hitbox())) {
      hits.add(this.boss);
      this.boss.takeDamage(2, "hammer", this.player.x);
      this.chargeBossDamage(2);
    }
    this.mech.hammerAt(r);
    // PRUEBA ch11: hammer also smashes chests.
    this.hammerChests(r);
  }

  /** PRUEBA ch11: a hammer swing overlapping an unbroken chest breaks it open
   *  and spills 3 coins. Future shop currency — the coins are picked up, not
   *  auto-banked, so the player sees them land. */
  private hammerChests(r: Phaser.Geom.Rectangle) {
    for (const c of this.chests) {
      if (c.broken) continue;
      const cr = new Phaser.Geom.Rectangle(c.x - 40, c.y - 80, 80, 80);
      if (!Phaser.Geom.Rectangle.Overlaps(r, cr)) continue;
      c.broken = true;
      c.body.destroy();
      Audio.sfx("wall_break");
      this.cameras.main.shake(140, 0.006);
      this.fx("fx_spark", "hit", c.x, c.y - 40, 0.5, 0xffd75a);
      this.fx("fx_dust", "puff", c.x, c.y, 0.4);
      this.tweens.add({ targets: c.img, scale: c.img.scaleX * 1.3, alpha: 0, y: c.y - 70, duration: 350, onComplete: () => c.img.destroy() });
      this.addCoin(c.x - 34, c.y - 70);
      this.addCoin(c.x, c.y - 92);
      this.addCoin(c.x + 34, c.y - 70);
      this.toast("A chest! Grab the coins!");
    }
  }

  /** PRUEBA ch11: one spinning coin pickup (v93 real art: coin_11.png,
   *  96x96 shown at ~30px). Spins 360 in the air — scaleX narrows to an
   *  edge and back (cos), one full turn per ~1.7s — with a gentle bob and
   *  a pulsing gold glow behind it, like the preview GIF. */
  private addCoin(x: number, y: number): Pickup {
    const glow = this.add.image(x, y, "glow").setTint(0xffd75a).setBlendMode(Phaser.BlendModes.ADD).setDisplaySize(64, 64).setDepth(49).setAlpha(0.25);
    this.tweens.add({ targets: glow, alpha: 0.5, duration: 500, yoyo: true, repeat: -1, ease: "Sine.inOut" });
    const spr = this.add.sprite(x, y, "coin").setDepth(50).setScale(0.31);
    this.tweens.add({ targets: spr, y: y - 10, duration: 650, yoyo: true, repeat: -1, ease: "Sine.inOut" });
    this.tweens.add({ targets: spr, scaleX: 0.02, duration: 850, yoyo: true, repeat: -1, ease: "Sine.inOut" });
    const p: Pickup = { sprite: spr, baseY: y, taken: false, glow };
    this.coinPickups.push(p);
    return p;
  }

  /** Living targets for auto-aim and homing: enemies, Umbra and star targets. */
  private aimTargets() {
    const pts: { x: number; y: number; cone: number }[] = [
      ...this.enemies.filter((e) => e.alive).map((e) => ({ x: e.x, y: e.body.center.y, cone: 0.9 })),
      ...this.mech.aimPoints().map((p) => ({ ...p, cone: 2 })),
    ];
    if (this.boss?.vulnerable) pts.push({ x: this.boss.x, y: this.boss.y, cone: 1.2 });
    return pts;
  }

  shootArrow(x: number, y: number, dir: 1 | -1) {
    Audio.sfx("bow_shoot");
    let ang = dir > 0 ? 0 : Math.PI;
    // Gentle auto-aim toward the nearest target in front. Star targets hang high over
    // pits, so they get a much wider cone.
    let best = Infinity;
    for (const p of this.aimTargets()) {
      const dx = (p.x - x) * dir;
      const dy = p.y - y;
      if (dx < 20 || dx > 760 || Math.abs(dy) > dx * p.cone) continue;
      const d = dx + Math.abs(dy) * 1.5;
      if (d < best) {
        best = d;
        ang = Math.atan2(dy, p.x - x);
      }
    }
    this.launch("fx_arrow", x, y, ang, ARROW_SPEED, 22, "arrow", 900, undefined, 1, 0x9ff5ff);
  }

  /** Spawns a player projectile that the per-frame arrow logic moves and resolves. */
  private launch(key: SpriteKey, x: number, y: number, ang: number, speed: number, h: number, kind: string, life: number, anim?: string, stretchX = 1, trail = 0) {
    const a = this.physics.add.sprite(x, y, key).setDepth(85);
    const s = scaleForHeight(key, h);
    a.setScale(s * stretchX, s);
    if (anim) a.play(anim);
    applyOrigin(a, key);
    this.arrows.add(a);
    const body = a.body as Phaser.Physics.Arcade.Body;
    body.setAllowGravity(false);
    body.setSize(SPRITES[key].frameWidth * 0.5, SPRITES[key].frameHeight * 0.6);
    body.setVelocity(Math.cos(ang) * speed, Math.sin(ang) * speed);
    a.setRotation(ang);
    a.setData("born", this.time.now);
    a.setData("life", life);
    a.setData("kind", kind);
    a.setData("hits", new Set());
    if (trail) a.setData("trail", trail);
    return a;
  }

  /** A fast pink bolt. It pops on the first thing it hits. */
  shootRay(x: number, y: number, dir: 1 | -1) {
    Audio.sfx("ray");
    const variant = "abc"[this.rayVariant++ % 3];
    const rayKey = "fx_ray";
    this.launch(rayKey, x, y, dir > 0 ? 0 : Math.PI, 1180, 34, "ray", 650, `${rayKey}:fly_${variant}`, 1.5, 0xff7ad9);
  }

  /** The star wand releases three stars that home in on the nearest enemies. */
  castStars(x: number, y: number, dir: 1 | -1) {
    Audio.sfx("wand_cast");
    [-0.35, 0, 0.35].forEach((spread, i) => {
      const ang = (dir > 0 ? 0 : Math.PI) + spread * dir;
      const s = this.launch("fx_star", x, y, ang, 520, 20, "star", 1500, undefined, 1, 0xffe27a);
      s.setData("seekAfter", this.time.now + 80 + i * 40);
    });
  }

  private updateArrows() {
    const now = this.time.now;
    const dt = this.game.loop.delta / 1000;
    this.arrows.getChildren().forEach((obj) => {
      const a = obj as Phaser.Physics.Arcade.Sprite;
      if (!a.active) return;
      // Player projectile trail (same fading-ghost pattern as enemy
      // projectiles).
      const trail = a.getData("trail") as number | undefined;
      if (trail) {
        const last = (a.getData("trailT") as number | undefined) ?? 0;
        if (now - last > 60) {
          a.setData("trailT", now);
          const g = this.add.image(a.x, a.y, a.texture.key, a.frame.name)
            .setDepth(84).setScale(a.scaleX, a.scaleY).setAlpha(0.4).setTint(trail).setRotation(a.rotation);
          this.tweens.add({ targets: g, alpha: 0, duration: 200, onComplete: () => g.destroy() });
        }
      }
      const body = a.body as Phaser.Physics.Arcade.Body;
      const kind = a.getData("kind") as string;
      const age = now - (a.getData("born") as number);
      if (age > (a.getData("life") as number)) {
        this.breakArrow(a);
        return;
      }
      if (kind === "star") {
        a.rotation += 0.2;
        if (now > (a.getData("seekAfter") as number)) {
          let tgt: { x: number; y: number } | null = null;
          let best = 650;
          for (const t of this.aimTargets()) {
            const d = Phaser.Math.Distance.Between(a.x, a.y, t.x, t.y);
            if (d < best) {
              best = d;
              tgt = t;
            }
          }
          if (tgt) {
            const ang = Math.atan2(tgt.y - a.y, tgt.x - a.x);
            const cur = Math.atan2(body.velocity.y, body.velocity.x);
            const turned = Phaser.Math.Angle.RotateTo(cur, ang, 8 * dt);
            body.setVelocity(Math.cos(turned) * 640, Math.sin(turned) * 640);
          }
        }
      }
      const r = new Phaser.Geom.Rectangle(a.x - 16, a.y - 12, 32, 24);
      if (this.mech.arrowAt(r)) {
        this.breakArrow(a);
        return;
      }
      const hits = a.getData("hits") as Set<unknown>;
      const tint = kind === "star" ? 0xffe27a : kind === "ray" ? 0xff7ad9 : 0x9ff5ff;
      if (this.hitArea(r, hits, 1, "arrow", a.x - body.velocity.x, tint)) {
        Audio.sfx("arrow_hit");
        this.breakArrow(a);
      }
    });
  }

  private breakArrow(a: Phaser.Physics.Arcade.Sprite) {
    if (!a.active) return;
    this.fx("fx_spark", "hit", a.x, a.y, 0.18, 0x9ff5ff);
    a.destroy();
  }

  onEnemyKilled(e: Enemy) {
    this.fx("fx_explode", "boom", e.x, e.body.center.y, 0.3);
    if (e.type.heartDrop && Math.random() < e.type.heartDrop) {
      const floor = this.surfaceBelow(e.x, e.body.bottom - 4) ?? e.body.bottom;
      const h = this.addHeart(e.x, (e.type.flying ? floor - 40 : Math.min(e.body.top, floor - 40)) - 30, 22000);
      this.tweens.add({ targets: h.sprite, scale: { from: 0, to: h.sprite.scale }, duration: 300, ease: "Back.out" });
    }
    // Minion kills charge SPECIAL even in boss levels (goal kills do not).
    this.special?.send("CHARGE");
    if (this.info.boss) return;
    this.kills++;
    if (this.goal.kind === "kills") this.setGoal(this.kills);
  }

  /** Feed the SPECIAL meter; toasts once on the transition to full. */
  private addSpecialCharge(n: number) {
    if (this.specialCharge >= SPECIAL_MAX) return;
    this.specialCharge = Math.min(SPECIAL_MAX, this.specialCharge + n);
    this.registry.set("special", this.specialCharge);
    if (this.specialCharge >= SPECIAL_MAX) {
      Audio.sfx("checkpoint");
      this.game.events.emit("hud:toast", "SPECIAL READY!");
    }
  }

  /** Boss damage also charges the meter so it stays usable in boss fights. */
  private chargeBossDamage(dmg: number) {
    this.bossDamageAcc += dmg;
    while (this.bossDamageAcc >= SPECIAL_BOSS_DAMAGE_PER_CHARGE) {
      this.bossDamageAcc -= SPECIAL_BOSS_DAMAGE_PER_CHARGE;
      this.special?.send("CHARGE");
    }
  }

  /** SPECIAL v3 (Angelo, v60; fixed v69; reworked v70; machine v75): Angely
   * raises her Star Wand overhead and 8 stars burst from the wand tip and
   * hunt the enemies. The burst stays well under half the screen and she
   * stays clearly visible — the player herself performs the raise at her real
   * 112px, and the burst is FX-only (no second Angely), on a 576px screen.
   * v70 (Angelo, 2026-11-08): NO static light, NO static burst — v69 left
   * a violet light pool + a radial burst + a spark spray anchored at the
   * cast point, and on the phone they stayed behind when she moved,
   * reading as a second Angely. Every visual now leaves with her: the
   * 8 stars are the whole effect, they spawn at the wand tip and home.
   * The stars LOOK exactly like the stars the Wand shoots (fx_star,
   * gold 0xffe27a, spinning).
   * Damage (Angelo, 2026-11-06): the burst itself deals NO damage -- each
   * homing star deals SPECIAL_DAMAGE to the first enemy it touches. Meter
   * (8 kills), radius, visuals and feel are unchanged.
   * v75: this is the machine's TRIGGER action — the guard (charge, ending,
   * cutscene, player alive) lives in the table, the re-trigger block is
   * structural (no TRIGGER out of "bursting"), and the 350/1600 ms timers
   * are owned by the machine. */
  private startSpecialBurst(): void {
    this.specialCharge = 0;
    this.registry.set("special", 0);
    const px = this.player.x;
    const py = this.player.body.center.y;
    const R = SPECIAL_RADIUS;
    // NO burst damage (Angelo, 2026-11-06): the burst is visual only. The
    // homing stars do the damage -- one star per enemy in range (max 8),
    // plus the boss when vulnerable and in range. A star deals
    // SPECIAL_DAMAGE on touch (see updateHomingStars) and is consumed.
    const inRange: Enemy[] = [];
    for (const e of this.enemies) {
      if (!e.alive) continue;
      const dx = e.x - px;
      const dy = e.body.center.y - py;
      if (dx * dx + dy * dy > R * R) continue;
      inRange.push(e);
    }
    const targets: StarTarget[] = inRange.slice(0, 8).map((e) => ({ kind: "enemy", e }) as StarTarget);
    if (this.boss?.vulnerable) {
      const hb = this.boss.hitbox();
      const dx = hb.centerX - px;
      const dy = hb.centerY - py;
      if (dx * dx + dy * dy <= R * R) targets.push({ kind: "boss" });
    }
    // Captured for the machine: the stars spawn from these at +350 ms (see
    // spawnSpecialStars). Cleared by the machine's reset.
    this.specialTargets = targets;
    // SPECIAL v3, fixed v69 (Angelo, 2026-11-07): the player HERSELF raises
    // the wand and STAYS VISIBLE — never hidden. The second Angely was the
    // burst overlay sheet, which drew a full Angely of its own; the overlay
    // is gone and the explosion is FX-only, so she renders exactly once.
    // The raise holds ~1600ms, the old overlay's length.
    this.player.playSpecialRaise(this.time.now, 1600);
    // The 8 stars spawn at +350 ms, when the raise peaks overhead — the
    // machine fires spawnSpecialStars (below). Nothing here is anchored to
    // the cast point: no light pool, no radial burst, no spark ring, no
    // spray — v69's static pieces are gone, so nothing stays behind when
    // she moves. Exactly 8 stars, always (Angelo: at least 8, not 3-4),
    // one per enemy in range (specialTargets[i]); extras retarget to the
    // nearest live enemy on the fly (see updateHomingStars). Each star
    // looks exactly like the stars the Wand shoots: fx_star, gold 0xffe27a,
    // spinning (see castStars).
    // Tone-down (Angelo, 2026-11-06): softer + shorter impact flash.
    this.cameras.main.flash(120, 110, 60, 200);
    this.cameraKick("explosion");
    this.hitStop(110);
    Audio.sfx("ground_slam");
  }

  /** Spawn the burst's 8 stars at the wand tip (v75: the machine fires
   * this at +350 ms, when the raise peaks overhead — cast frames 0-2 wind
   * up slow, frame 9 is the peak). The tip is read at fire time (she
   * plants but can still drift); the stars fan out in the facing direction
   * like the wand's own cast, then home onto their quarry. */
  private spawnSpecialStars(): void {
    if (!this.player.alive) return;
    const tipX = this.player.x + this.player.facing * 24;
    const tipY = this.player.body.center.y - 140;
    for (let i = 0; i < 8; i++) {
      const spread = (i / 7 - 0.5) * 1.2;
      const ang = (this.player.facing > 0 ? 0 : Math.PI) + spread * this.player.facing;
      const sp = Phaser.Math.Between(260, 420);
      const sprite = this.add.sprite(tipX, tipY, "fx_star").setDepth(96);
      applyOrigin(sprite, "fx_star");
      sprite.setScale(scaleForHeight("fx_star", SPECIAL_STAR_SIZE));
      sprite.setTint(0xffe27a);
      // Gold trail, same gold as the wand's stars — it rides the star
      // via `follow` and dies with it (see removeHomingStar), so it
      // never lingers at the cast point.
      const trail = this.add.particles(0, 0, "dot", {
        follow: sprite,
        lifespan: 350,
        speed: 0,
        scale: { start: 0.6, end: 0 },
        alpha: { start: 0.9, end: 0 },
        tint: [0xffe27a, 0xffffff],
        blendMode: Phaser.BlendModes.ADD,
        frequency: 30,
      });
      trail.setDepth(95);
      this.homingStars.push({
        sprite,
        trail,
        vx: Math.cos(ang) * sp,
        vy: Math.sin(ang) * sp,
        target: this.specialTargets[i] ?? null,
        life: STAR_LIFE_MS,
      });
    }
  }

  /** Total SPECIAL cleanup (v75): destroy any live burst stars, drain the
   * meter, clear the captured targets. Called by the machine's reset —
   * this is what closes the restart-mid-burst hole (v74 init() never
   * cleared the burst guard or the stars). Double-destroy is safe:
   * Phaser's GameObject.destroy() no-ops when already destroyed, and the
   * scene shutdown destroys the stars first on a restart. */
  private clearSpecialBurst(): void {
    for (const s of [...this.homingStars]) this.removeHomingStar(s);
    this.specialCharge = 0;
    this.registry.set("special", 0);
    this.specialTargets = [];
  }

  /** Where a star's quarry is right now (null = dead or gone). */
  private starTargetPos(t: StarTarget): { x: number; y: number } | null {
    if (!t) return null;
    if (t.kind === "enemy") {
      if (!t.e.alive) return null;
      return { x: t.e.x, y: t.e.body.center.y };
    }
    const b = this.boss;
    if (!b || !b.alive) return null;
    const hb = b.hitbox();
    return { x: hb.centerX, y: hb.centerY };
  }

  /** Nearest live enemy (or the boss) to a point, for retargeting. */
  private nearestStarTarget(x: number, y: number): StarTarget {
    let best: Enemy | null = null;
    let bestD = Infinity;
    for (const e of this.enemies) {
      if (!e.alive) continue;
      const d = Math.hypot(e.x - x, e.body.center.y - y);
      if (d < bestD) {
        bestD = d;
        best = e;
      }
    }
    const b = this.boss;
    if (b && b.alive && b.vulnerable) {
      const hb = b.hitbox();
      if (Math.hypot(hb.centerX - x, hb.centerY - y) < bestD) return { kind: "boss" };
    }
    return best ? { kind: "enemy", e: best } : null;
  }

  private removeHomingStar(s: HomingStar) {
    s.trail.destroy();
    s.sprite.destroy();
    const i = this.homingStars.indexOf(s);
    if (i >= 0) this.homingStars.splice(i, 1);
  }

  /** Steer the SPECIAL's homing stars: chase the quarry, damage it on touch
   * and spark on arrival, fall and fade when there is nothing to chase.
   * Runs every frame. */
  private updateHomingStars(delta: number) {
    if (this.homingStars.length === 0) return;
    const dt = Math.min(delta, 50) / 1000;
    for (const s of [...this.homingStars]) {
      s.life -= delta;
      let pos = this.starTargetPos(s.target);
      if (!pos) {
        s.target = this.nearestStarTarget(s.sprite.x, s.sprite.y);
        pos = this.starTargetPos(s.target);
      }
      if (pos) {
        const dx = pos.x - s.sprite.x;
        const dy = pos.y - s.sprite.y;
        const dist = Math.hypot(dx, dy);
        if (dist < 36) {
          // Touch = damage (Angelo, 2026-11-06): the star deals
          // SPECIAL_DAMAGE to its quarry and is consumed. The boss only
          // takes it while vulnerable. A blocked (armored-front) hit still
          // consumes the star -- takeDamage returns false, deals nothing.
          const t = s.target;
          if (t?.kind === "enemy") {
            if (t.e.alive) t.e.takeDamage(SPECIAL_DAMAGE, "sword", s.sprite.x);
          } else if (t?.kind === "boss") {
            if (this.boss?.vulnerable) this.boss.takeDamage(SPECIAL_DAMAGE, "sword", s.sprite.x);
          }
          this.fx("fx_spark", "hit", s.sprite.x, s.sprite.y, 0.22, 0xc9a8ff);
          this.removeHomingStar(s);
          continue;
        }
        const k = 1 - Math.exp(-dt * STAR_HOMING);
        s.vx += ((dx / dist) * STAR_SPEED - s.vx) * k;
        s.vy += ((dy / dist) * STAR_SPEED - s.vy) * k;
      } else {
        // Nothing to chase: keep falling, then fade out.
        s.vy += 900 * dt;
      }
      s.sprite.x += s.vx * dt;
      s.sprite.y += s.vy * dt;
      // Spin like the wand's own stars (updateArrows: rotation += 0.2) —
      // the special's stars ARE the wand's stars (v70).
      s.sprite.rotation += 0.2;
      if (s.life <= 0) {
        s.sprite.setAlpha(Math.max(0, s.sprite.alpha - dt * 3));
        if (s.sprite.alpha <= 0) this.removeHomingStar(s);
      }
    }
  }

  private openPortal() {
    this.registry.set("portalOpen", true);
    this.portal.open();
    Audio.sfx("portal_unlock");
    this.cameras.main.flash(400, 180, 240, 255);
    this.game.events.emit("hud:banner", "PORTAL UNLOCKED!");
    this.time.delayedCall(1800, () => this.toast(this.portal.cx > this.player.x ? "Head right to the portal!" : "Head back to the portal!"));
  }

  /**
   * Stop chapter audio (GraveyardMusic ch11 / ChapterAmbience ch1–10)
   * whenever the game switches music while the Game scene stays alive
   * (victory / game over / boss intro-outro). Level transitions and
   * restarts shut the scene down, and both classes destroy themselves
   * on shutdown — no call needed there. Safe no-op when a field is
   * undefined. Also unregisters the MUSIC-toggle hook.
   */
  private stopChapterAudio(): void {
    this.graveyardMusic?.stop();
    this.graveyardMusic = undefined;
    this.ambience?.stop();
    this.ambience = undefined;
    Audio.setAmbienceOutput(null);
  }

  private enterPortal() {
    if (this.ending) return;
    this.ending = true;
    const p = this.player;
    p.freeze();
    p.body.setAllowGravity(false);
    Audio.sfx("portal_enter");
    for (const e of this.enemies) e.remove();
    this.projectiles.clear(true, true);
    this.portal.swallow(p.sprite, () => {
      if (this.info.index < LAST_LEVEL && this.info.chapter !== 20) { // ch18 fin: no caer en pruebas 13-1 (16->17 sigue)
        const next = this.info.index + 1;
        unlockLevel(next);
        if (this.info.boss) updateSave({ cleared: true });
        this.cameras.main.fadeOut(500, 255, 255, 255);
        this.cameras.main.once("camerafadeoutcomplete", () => {
          this.scene.stop("Hud");
          this.scene.start("Splash", { level: next });
        });
      } else {
        updateSave({ cleared: true });
        this.cameras.main.flash(600, 255, 255, 255);
        this.stopChapterAudio();
        Audio.music("music_victory");
        this.game.events.emit("hud:victory");
      }
    });
  }

  onHeartsChanged(n: number) {
    this.registry.set("hearts", n);
    if (n === 1 && this.player?.alive) Barks.play(this, ["bark_rx_lowhp"], 0.9);
  }

  onPlayerDefeated(animated: boolean) {
    this.aiFrozen = true;
    this.projectiles.clear(true, true);
    this.time.delayedCall(animated ? 1400 : 700, () => {
      this.physics.pause();
      Barks.play(this, ["angely_bark_05"], 1, true);
      this.stopChapterAudio();
      Audio.music("music_game_over");
      // Feel package 2026-10-26: the retry screen shows boss progress on
      // the final boss only; other chapters get the plain game-over flow.
      const payload: { level: number; goal: Goal; bossHp?: number; bossMax?: number; bossPhase?: number } = { level: this.info.index, goal: { ...this.goal } };
      if (this.info.chapter === 10 && this.boss instanceof CrystalVeilBoss && this.boss.alive) {
        payload.bossHp = this.boss.hp;
        payload.bossMax = this.boss.maxHp;
        payload.bossPhase = this.boss.phase;
      }
      this.game.events.emit("hud:gameover", payload);
    });
  }

  private pauseGame() {
    if (this.ending || this.cutscene || this.time.now < this.pauseBlockedUntil || !this.player.alive || !this.scene.isActive()) return;
    resetTouch();
    this.scene.pause();
    Audio.duck(true);
    this.game.events.emit("hud:paused");
  }

  // ------------------------------------------------------------- boss fight

  private checkBoss() {
    const arena = this.level.arena;
    if (!arena) return;
    if (!this.bossStarted && this.player.x > arena.x0 + 120 && this.player.alive) {
      this.bossStarted = true;
      void this.bossIntro();
    }
    const b = this.boss;
    const p = this.player;
    if (!b || !p.alive || this.cutscene || !b.alive) return;
    const hb = b.hitbox();
    if (!Phaser.Geom.Rectangle.Overlaps(p.bounds(), hb)) return;
    const stomping = p.body.velocity.y > 40 && p.prevBottom <= hb.top + 22 + p.body.velocity.y * 0.02;
    if (stomping) {
      p.stompBounce(this.keyboardJumpHeld());
      Audio.sfx("stomp");
      Barks.play(this, ["angely_bark_03", "angely_bark_10"], 0.65);
      this.fx("fx_dust", "puff", p.x, hb.top + 10, 0.3);
      b.takeDamage(2, "stomp", p.x);
    } else if (b.harmful) p.hurt(b.x);
  }

  wait(ms: number) {
    return new Promise<void>((resolve) => this.time.delayedCall(ms, resolve));
  }

  // Real-time wait (v76, stuck-after-final-boss fix): same promise shape as
  // wait(), but driven by setTimeout, so a stalled scene clock (WebView
  // throttle / RAF stall) cannot hold the outro hostage. ONLY veilOutro
  // uses it — every other caller depends on scene-time semantics.
  waitReal(ms: number) {
    return new Promise<void>((resolve) => setTimeout(resolve, ms));
  }

  say(lines: DialogueLine[], onLine?: (line: DialogueLine) => void) {
    return new Promise<void>((resolve) =>
      this.game.events.emit("hud:dialogue", {
        lines,
        onLine,
        done: () => {
          // The key that skipped the dialogue (Esc / Menu) must not also pause the game.
          this.pauseBlockedUntil = this.time.now + 450;
          resolve();
        },
      }),
    );
  }

  cinema(on: boolean, ms = 600) {
    this.game.events.emit("hud:cinema", on);
    this.cinemaCamera(on, ms);
  }

  private async sentinelIntro() {
    // No cutscene - the Sentinel just rises and fights.
    const arena = this.level.arena!;
    this.mech.addBarrier(arena.x0 - 20);
    this.mech.addBarrier(arena.x1 + 20);
    Audio.sfx("boss_roar");
    this.cameras.main.shake(600, 0.006);
    const sentinel = new RuinSentinel(this, arena.x1 - 200, arena);
    (this as any).boss = sentinel;
    this.registry.set("boss", { name: SENTINEL_NAME, hp: sentinel.hp, max: sentinel.maxHp });
    this.game.events.emit("hud:banner", SENTINEL_NAME);
    sentinel.begin();
  }

  private async wormIntro() {
    const arena = this.level.arena!;
    const cam = this.cameras.main;
    this.cutscene = true;
    cam.stopFollow();
    cam.setScroll(0, 0);
    Audio.stopMusic();
    this.cinema(true, 700);
    this.mech.addBarrier(arena.x0 - 20);
    this.mech.addBarrier(arena.x1 + 20);
    await this.wait(600);
    Audio.sfx("boss_roar");
    cam.shake(900, 0.008);
    const worm = new Sandworm(this, arena.x1 - 260, arena);
    this.boss = worm;
    await this.wait(1400);
    this.player.facing = 1;
    await this.playCutscene(["worm_intro"]);
    this.cinema(false, 500);
    this.registry.set("boss", { name: WORM_NAME, hp: worm.hp, max: worm.maxHp });
    this.game.events.emit("hud:banner", WORM_NAME);
    this.stopChapterAudio();
    Audio.music("music_boss");
    worm.begin();
    this.cutscene = false;
  }

  private async wormOutro() {
    this.cutscene = true;
    this.registry.set("boss", null);
    for (const e of this.enemies) e.remove();
    this.projectiles.clear(true, true);
    Audio.stopMusic();
    await this.wait(900);
    this.cinema(true, 600);
    this.boss?.vanish();
    await this.wait(500);
    await this.playCutscene(["worm_victory"]);
    this.portal.appear();
    this.portal.open();
    Audio.sfx("portal_unlock");
    this.stopChapterAudio();
    Audio.music("music_title");
    this.cinema(false, 500);
    this.game.events.emit("hud:banner", "TO THE SQUISHY VALLEY!");
    this.cutscene = false;
    this.time.delayedCall(1400, () => this.toast("The stone arch leads to the squishies."));
  }

  private async veilIntro() {
    if (this.veilState !== "idle") return;
    this.veilState = "intro";
    const arena = this.level.arena!;
    const cam = this.cameras.main;
    const mid = (arena.x0 + arena.x1) / 2;
    this.cutscene = true;
    cam.stopFollow();
    Audio.stopMusic();
    this.game.events.emit("hud:cinema", true);
    this.mech.addBarrier(arena.x0 - 20);
    this.mech.addBarrier(arena.x1 + 20);
    this.scriptX = arena.x0 + 220;
    cam.setBounds(0, 0, this.level.width, GAME_H);
    cam.pan(mid + 180, GAME_H / 2 - 40, 900, "Sine.easeInOut");
    await this.wait(1100);
    Audio.sfx("boss_roar");
    cam.shake(500, 0.007);
    cam.pan(mid + 180, GAME_H / 2, 800, "Sine.easeInOut");
    const boss = new CrystalVeilBoss(this, arena.x1 + 40, arena);
    boss.sprite.setAlpha(0);
    this.boss = boss;
    this.tweens.add({ targets: boss.sprite, alpha: 1, duration: 400 });
    this.tweens.add({ targets: boss, x: arena.x1 - 280, duration: 1400, ease: "Sine.out" });
    await this.wait(1500);
    this.player.facing = 1;
    try {
      // Final boss intro (Angelo, 2026-10-24): the Beast intro replaces
      // the old Sovereign intro — phase 3 is discarded. Old file kept.
      await this.playCutscene(["final_boss_intro"]);
    } finally {
      this.game.events.emit("hud:cinema", false);
      cam.pan(this.player.x, GAME_H / 2, 500, "Sine.easeInOut", true, (_c, p) => {
        if (p === 1) cam.startFollow(this.player.rect, true, 0.12, 0.1, 0, 60);
      });
      this.registry.set("boss", { name: VEIL_NAME, hp: boss.hp, max: boss.maxHp, veilPhase: boss.phase });
      this.game.events.emit("hud:banner", VEIL_NAME);
      // Entry drama (feel package 2026-10-26, ~1.8s, no camera changes):
      // silhouette fade-in, arena crystals lighting in sequence, one heavy
      // tone — then the fight begins. veilEntryDone is the harness hook.
      boss.sprite.setTint(0x1a0f2e).setTintMode(Phaser.TintModes.FILL).setAlpha(0.45);
      this.tweens.add({ targets: boss.sprite, alpha: 1, duration: 500, onComplete: () => boss.sprite.clearTint() });
      const arenaXs = [arena.x0 + 200, (arena.x0 + arena.x1) / 2 - 150, (arena.x0 + arena.x1) / 2 + 150, arena.x1 - 200];
      arenaXs.forEach((x, i) => this.time.delayedCall(200 + i * 200, () => this.fx("crystal_shot", "impact", x, GROUND_Y - 110, 0.5)));
      Audio.sfx("ground_slam");
      await this.wait(900);
      this.veilEntryDone = true;
      this.stopChapterAudio();
      Audio.music("music_boss");
      boss.begin();
      this.veilState = "fight";
      this.nextVeilWave = this.time.now + 6000; // first summons arrive early
      this.cutscene = false;
      this.scriptX = null;
    }
  }

  private async veilOutro() {
    if (this.veilState !== "fight") {
      const bossDead = !!this.boss && !this.boss.alive;
      console.warn(`[veilOutro] skipped: veilState=${this.veilState} bossDead=${bossDead}`);
      if (!bossDead || this.veilState === "defeat" || this.veilState === "done") return;
      // Boss is dead but the outro never ran: proceed instead of dropping
      // the ending silently.
      console.warn("[veilOutro] boss is dead but outro never ran — proceeding anyway");
    }
    // v76: the whole outro is guarded — a throw in the prefix used to abort
    // the void-discarded chain silently and leave the game on the arena
    // with the HUD hidden and no video. Now every error still forces the
    // victory path, and each step logs so a live repro pins the exact step.
    let videoPlayed = false;
    try {
      this.veilState = "defeat";
      this.cutscene = true;
      this.registry.set("boss", null);
      for (const e of this.enemies) e.remove();
      this.nextVeilWave = Infinity;
      this.veilSummons.clear();
      for (const pk of [...this.hearts, ...this.gems, ...this.stars]) pk.sprite.setActive(false).setVisible(false);
      this.projectiles.clear(true, true);
      this.hazards.getChildren().forEach((h) => h.destroy());
      Audio.stopMusic();
      this.game.events.emit("hud:cinema", true);
      const cam = this.cameras.main;
      cam.stopFollow();
      console.log("[veilOutro] prefix done");
      // Real-time waits (v76): the scene-time waits had no fallback — if
      // the clock stalled, the game sat on the arena with the boss visible
      // and no video. Same 2000/800 ms, same order, same visuals.
      await this.waitReal(2000);
      console.log("[veilOutro] wait 2000 done");
      this.boss?.vanish();
      console.log("[veilOutro] vanish done");
      await this.waitReal(800);
      console.log("[veilOutro] wait 800 done");
      // Directed ending (2026-10-21): the finale trilogy in VIDEO — the Veil
      // tears, the worlds relight, Angelo's rift opens, the hug, and father and
      // daughter leave together through the golden portal. No in-engine staging.
      // Angelo (2026-10-24): the phase-2 kill video plays first — it is the
      // killing blow on the Brute, the last phase.
      await this.playCutscene(["final_boss_phase2_kill"]);
      videoPlayed = true;
      console.log("[veilOutro] video done");
      this.veilState = "done";
      this.ending = true;
      updateSave({ cleared: true, finaleSeen: true });
      // No hud:cinema false here: the THE END screen owns the HUD
      // now, and the touch controls stay hidden behind it.
      this.cameras.main.flash(600, 255, 255, 255);
      this.stopChapterAudio();
      Audio.music("music_victory");
      this.game.events.emit("hud:victory");
      console.log("[veilOutro] victory shown");
    } catch (error) {
      console.warn("[veilOutro] error, forcing victory path:", error);
      if (!videoPlayed) {
        try {
          await this.playCutscene(["final_boss_phase2_kill"]);
        } catch (videoError) {
          console.warn("[veilOutro] fallback video failed:", videoError);
        }
      }
      this.veilState = "done";
      this.ending = true;
      try {
        updateSave({ cleared: true, finaleSeen: true });
      } catch (saveError) {
        console.warn("[veilOutro] updateSave failed:", saveError);
      }
      this.cameras.main.flash(600, 255, 255, 255);
      this.stopChapterAudio();
      Audio.music("music_victory");
      this.game.events.emit("hud:victory");
      console.log("[veilOutro] victory shown (fallback)");
    }
  }

  private async bossIntro() {
    if (this.info.chapter === 2) {
      await this.sentinelIntro();
      return;
    }
    if (this.info.chapter === 8) {
      await this.wormIntro();
      return;
    }
    if (this.info.chapter === 5) {
      await this.veilTeaseIntro();
      return;
    }
    if (this.info.chapter === 10) {
      await this.veilIntro();
      return;
    }
    const arena = this.level.arena!;
    const cam = this.cameras.main;
    this.cutscene = true;
    this.projectiles.clear(true, true);
    Audio.stopMusic();
    cam.stopFollow();
    this.cinema(true, 1400);
    this.mech.addBarrier(arena.x0 - 20);
    this.mech.addBarrier(arena.x1 + 20);
    this.scriptX = arena.x0 + 300;
    const mid = (arena.x0 + arena.x1) / 2;
    this.bossShade = this.add.rectangle(mid, GAME_H / 2 + 100, GAME_W + 40, GAME_H + 300, 0x22003d, 0).setDepth(-30);
    await this.wait(1000);

    cam.shake(1600, 0.005);
    cam.flash(400, 150, 40, 200);
    Audio.sfx("boss_roar");
    this.vfx.bossEntrance(arena.x1 - 300, GROUND_Y - 120);
    this.tweens.add({ targets: this.bossShade, fillAlpha: 0.42, duration: 1800 });
    const boss = new Boss(this, arena.x1 + 260, GROUND_Y - 430, arena);
    boss.dir = -1;
    boss.sprite.setAlpha(0);
    this.boss = boss;
    this.tweens.add({ targets: boss.sprite, alpha: 1, duration: 1200 });
    this.tweens.add({ targets: boss, x: arena.x1 - 300, y: HOVER_Y, duration: 2800, ease: "Sine.out" });
    await this.wait(1400);
    this.player.facing = 1;
    await this.wait(1500);

    // No in-game dialogue (2026-10-21 ruling): her entrance staging plays
    // silent, then the fight begins. Her story beats live in the outro videos.
    this.cinema(false, 600);
    this.registry.set("boss", { name: BOSS_NAME, hp: boss.hp, max: boss.maxHp });
    this.game.events.emit("hud:banner", BOSS_NAME);
    this.stopChapterAudio();
    Audio.music("music_boss");
    this.tweens.killTweensOf(boss);
    boss.begin();
    this.cutscene = false;
  }

  /**
   * Chapter 5 boss intro (Angelo, 2026-10-23): the generic Umbra entrance
   * staging plays first, then the Sovereign confrontation key-art VIDEO —
   * her mid-game appearance, long before the chapter-10 finale. The clip
   * carries its own music/SFX track (no dialogue by design).
   */
  private async veilTeaseIntro() {
    const arena = this.level.arena!;
    const cam = this.cameras.main;
    this.cutscene = true;
    this.projectiles.clear(true, true);
    Audio.stopMusic();
    cam.stopFollow();
    this.cinema(true, 1400);
    this.mech.addBarrier(arena.x0 - 20);
    this.mech.addBarrier(arena.x1 + 20);
    this.scriptX = arena.x0 + 300;
    const mid = (arena.x0 + arena.x1) / 2;
    this.bossShade = this.add.rectangle(mid, GAME_H / 2 + 100, GAME_W + 40, GAME_H + 300, 0x22003d, 0).setDepth(-30);
    await this.wait(1000);

    cam.shake(1600, 0.005);
    cam.flash(400, 150, 40, 200);
    Audio.sfx("boss_roar");
    this.vfx.bossEntrance(arena.x1 - 300, GROUND_Y - 120);
    this.tweens.add({ targets: this.bossShade, fillAlpha: 0.42, duration: 1800 });
    const boss = new Boss(this, arena.x1 + 260, GROUND_Y - 430, arena, true);
    boss.dir = -1;
    boss.sprite.setAlpha(0);
    this.boss = boss;
    this.tweens.add({ targets: boss.sprite, alpha: 1, duration: 1200 });
    this.tweens.add({ targets: boss, x: arena.x1 - 300, y: HOVER_Y, duration: 2800, ease: "Sine.out" });
    await this.wait(1400);
    this.player.facing = 1;
    await this.playCutscene(["veil_52_intro"]);

    this.cinema(false, 600);
    this.registry.set("boss", { name: BOSS_NAME, hp: boss.hp, max: boss.maxHp });
    this.game.events.emit("hud:banner", BOSS_NAME);
    this.stopChapterAudio();
    Audio.music("music_boss");
    this.tweens.killTweensOf(boss);
    boss.begin();
    this.cutscene = false;
  }

  /**
   * During cutscenes the camera drops ~120 px (the ground fill runs far below the
   * floor) so the characters stand clear of the subtitle box.
   */
  private cinemaCamera(on: boolean, ms: number) {
    const cam = this.cameras.main;
    const mid = (this.level.arena!.x0 + this.level.arena!.x1) / 2;
    if (on) cam.setBounds(0, 0, this.level.width, GAME_H + 130);
    cam.pan(mid, GAME_H / 2 + (on ? 120 : 0), ms, "Sine.easeInOut", true, (_c: Phaser.Cameras.Scene2D.Camera, p: number) => {
      if (p === 1 && !on) cam.setBounds(0, 0, this.level.width, GAME_H);
    });
  }

  onBossHp(hp: number, max: number, dmg: number) {
    const name = this.info.chapter === 2 ? SENTINEL_NAME : this.info.chapter === 8 ? WORM_NAME : this.info.chapter === 10 ? VEIL_NAME : BOSS_NAME;
    const veilPhase = this.boss instanceof CrystalVeilBoss ? this.boss.phase : undefined;
    this.registry.set("boss", { name, hp, max, veilPhase });
    this.cameras.main.shake(90, 0.005);
    this.bossDamage += dmg;
    if (this.bossDamage >= 7 && hp > 0 && this.info.chapter !== 11) {
      this.bossDamage = 0;
      // Sustain trickle, hard-capped: never more than 2 live hearts in the
      // arena, and dropped hearts expire — a long boss fight used to flood
      // the floor with dozens of permanent hearts (Angelo's screenshot).
      if (this.hearts.filter((h) => !h.taken).length < 2) {
        const a = this.level.arena!;
        const h = this.addHeart(Phaser.Math.Between(a.x0 + 200, a.x1 - 200), GROUND_Y - 40, 22000);
        this.tweens.add({ targets: h.sprite, scale: { from: 0, to: h.sprite.scale }, duration: 300, ease: "Back.out" });
      }
    }
  }

  onBossPhase2() {
    if (this.info.chapter === 10) {
      // Angelo (2026-10-22): every transformation gets a cutscene. The
      // Beast->Brute video plays first; the juice and the phase line land
      // when the fight resumes.
      void this.veilPhase2Cutscene();
      return;
    }
    this.cameras.main.flash(300, 200, 120, 255);
    this.game.events.emit("hud:voice", UMBRA_PHASE2);
    if (this.bossShade) this.tweens.add({ targets: this.bossShade, fillAlpha: 0.55, duration: 800 });
  }

  /** Phase 2 transformation cutscene (Beast -> Brute, 10s video). The boss
   *  is already swapped and held by takeDamage; when the video ends, the
   *  phase-change juice fires and the Brute starts fighting. */
  private async veilPhase2Cutscene() {
    this.cutscene = true;
    await this.playCutscene(["veil_transform_1"]);
    this.cutscene = false;
    if (!this.boss) return;
    this.cameras.main.flash(300, 160, 120, 255);
    // Phase-change juice (game-feel reels): a beat of hit-stop, a crystal
    // shockwave both ways and a burst of shards off the boss.
    this.hitStop(110);
    this.spawnShockwave(this.boss.x, 1, 0xc59bff);
    this.spawnShockwave(this.boss.x, -1, 0xc59bff);
    this.spawnShockRing(this.boss.x);
    this.fx("crystal_shot", "impact", this.boss.x, GROUND_Y - 110, 0.6);
    this.fx("crystal_shot", "impact", this.boss.x - 60, GROUND_Y - 60, 0.45);
    this.fx("crystal_shot", "impact", this.boss.x + 60, GROUND_Y - 60, 0.45);
    this.game.events.emit("hud:voice", VEIL_PHASE2);
    if (this.boss instanceof CrystalVeilBoss) this.boss.beginPhase2();
  }

  /** 5-2 second bar empty (Angelo, 2026-10-24): the POV cutscene plays
   *  mid-fight, then the fight continues with a final stand. */
  onUmbraPovCutscene() {
    void this.umbraPovCutscene();
  }

  private async umbraPovCutscene() {
    this.projectiles.clear(true, true);
    this.cutscene = true;
    await this.playCutscene(["veil_pov_cutscene"]);
    this.cutscene = false;
    if (this.boss instanceof Boss) this.boss.resumeAfterPov();
  }

  onBossDefeated() {
    // v76: the outro promise used to be void-discarded — a throw anywhere
    // in bossOutro died silently. Log it instead of swallowing it.
    this.bossKillSequence(() => {
      this.bossOutro().catch((error) => console.warn("[bossOutro] unhandled error:", error));
    });
  }

  /** Umbra's farewell, or the dune reunion with Angelo. */
  /** Ruin Sentinel's defeat - no cutscene, portal opens directly. */
  private async wardenOutro() {
    this.registry.set("boss", null);
    for (const e of this.enemies) e.remove();
    this.projectiles.clear(true, true);
    this.hazards.getChildren().forEach((h) => h.getData("wave") && h.destroy());
    await this.wait(1200);
    this.boss!.vanish();
    this.cameras.main.flash(500, 200, 200, 200);
    await this.wait(800);
    this.portal.appear();
    this.portal.open();
    Audio.sfx("portal_unlock");
    this.game.events.emit("hud:banner", "TO THE VOLCANIC CAVES!");
    this.time.delayedCall(1600, () => this.toast("Step into the portal: your adventure continues!"));
  }

  private async bossOutro() {
    if (this.info.chapter === 2) {
      await this.wardenOutro();
      return;
    }
    if (this.info.chapter === 8) {
      await this.wormOutro();
      return;
    }
    if (this.info.chapter === 10) {
      await this.veilOutro();
      return;
    }
    this.cutscene = true;
    this.registry.set("boss", null);
    for (const e of this.enemies) e.remove();
    this.projectiles.clear(true, true);
    this.hazards.getChildren().forEach((h) => h.getData("wave") && h.destroy());
    Audio.stopMusic();
    await this.wait(1900);
    this.cinema(true, 700);
    this.player.facing = this.boss!.x > this.player.x ? 1 : -1;
    await this.wait(500);
    // Umbra's defeat animation (v59, fixed v70): the authored umbra:dead
    // anim + ashes. playDeath() drops her body onto the floor and does NOT
    // fade her — she stays visible until the umbra_falls video ends, then
    // vanish() fades her as the portal opens.
    if (this.boss instanceof Boss) void this.boss.playDeath();
    else this.boss!.vanish();
    if (this.bossShade) this.tweens.add({ targets: this.bossShade, fillColor: 0xffe7a3, fillAlpha: 0, duration: 1800 });
    this.cameras.main.flash(700, 255, 240, 200);
    await this.wait(1400);

    // Her fall plays as a story VIDEO (2026-10-21; dad_kiddo deleted 2026-10-24).
    this.cinema(false, 400);
    await this.playCutscene(["umbra_falls"]);

    // Umbra death fix (Angelo, 2026-11-08): no fade before the video — only
    // now, video done, she fades away as the portal opens.
    this.boss!.vanish();

    this.portal.appear();
    this.portal.open();
    Audio.sfx("portal_unlock");
    this.stopChapterAudio();
    Audio.music("music_title");
    this.game.events.emit("hud:banner", "TO THE SKY TOWER!");
    this.cutscene = false;
    this.time.delayedCall(1600, () => this.toast("Step into the portal: your adventure continues!"));
  }

  /** Expanding ground ring (feel package 2026-10-26): pre-rendered ring
   *  texture, flat on the ground, gone in ~280ms. Only for boss slams,
   *  final ice spikes, transition blasts and landings — never sword hits. */
  spawnShockRing(x: number, tint = 0xc59bff) {
    const ring = this.add.image(x, GROUND_Y - 14, "feel_ring").setScale(0.2, 0.2).setAlpha(0.8).setDepth(33);
    if (tint) ring.setTint(tint);
    this.tweens.add({ targets: ring, scaleX: 2.2, scaleY: 0.65, alpha: 0, duration: 280, ease: "Quad.out", onComplete: () => ring.destroy() });
  }

  /** Ground shockwave travelling outward from Umbra's slam. */
  spawnShockwave(x: number, dir: 1 | -1, tint = 0xc58bff) {
    const zone = this.add.rectangle(x, GROUND_Y - 18, 46, 36).setVisible(false);
    this.hazards.add(zone);
    zone.setData("wave", true);
    const body = zone.body as Phaser.Physics.Arcade.Body;
    body.setVelocityX(dir * 430);
    const glow = this.add.image(x, GROUND_Y - 14, "glow").setTint(tint).setBlendMode(Phaser.BlendModes.ADD).setDisplaySize(110, 60).setDepth(31);
    const ev = this.time.addEvent({
      delay: 55,
      loop: true,
      callback: () => {
        if (!zone.active) return;
        glow.setPosition(zone.x, GROUND_Y - 14);
        this.fx("fx_dust", "puff", zone.x, GROUND_Y, 0.22, tint);
        const a = this.level.arena;
        if (a && (zone.x < a.x0 + 10 || zone.x > a.x1 - 10)) {
          zone.destroy();
          glow.destroy();
          ev.remove();
        }
      },
    });
  }

  // ------------------------------------------------------------ spawning

  /** Enemies left far behind are removed (not counted) so fresh ones can spawn near Angely. */
  private despawnFar(time: number) {
    this.nextDespawn = time + 500;
    const p = this.player;
    const view = this.cameras.main.worldView;
    for (const e of this.enemies) {
      if (!e.alive) continue;
      const far = Math.abs(e.x - p.x) > DESPAWN_X || Math.abs(e.body.center.y - p.body.center.y) > DESPAWN_Y;
      const behindChase = this.level.mode === "chase" && this.chaseOn && e.x < view.x - 100;
      if (far || behindChase) e.remove();
    }
    this.enemies = this.enemies.filter((e) => e.alive);
  }

  private spawnTick(time: number) {
    const wormFight = this.info.boss && this.info.chapter === 8;
    if (this.info.boss && !wormFight) return;
    if (wormFight && (this.cutscene || !this.boss?.alive)) return;
    const killsGoal = this.goal.kind === "kills";
    if (killsGoal && this.portal.isOpen) return;
    const p = this.player;
    // Waiting at a sealed portal: enemies come faster so the count never stalls.
    const urgent = killsGoal && Math.abs(p.x - this.portal.cx) < 1200;
    const max = wormFight ? 1 : this.chapter.maxAlive + (urgent ? 1 : 0);
    if (time < this.nextSpawn || this.enemies.length >= max) return;
    if (!p.alive || (!wormFight && this.level.mode !== "climb" && p.x < 500)) {
      this.nextSpawn = time + 500;
      return;
    }
    this.nextSpawn = time + this.chapter.spawnEvery * 1000 * (wormFight ? 2.6 : 0.7 + Math.random() * 0.6) * (urgent ? 0.6 : 1);
    const pool = this.chapter.enemies;
    const type = ENEMY_TYPES[pool[Math.floor(Math.random() * pool.length)]];
    if (wormFight) {
      let x = Phaser.Math.Between(160, this.level.width - 160);
      if (Math.abs(x - p.x) < 180) x = Phaser.Math.Clamp(p.x + 280, 160, this.level.width - 160);
      if (!type.flying && this.mech.blocked(x)) x = Phaser.Math.Clamp(x + 140, 160, this.level.width - 160);
      this.spawnEnemy(type.key, x, type.flying ? GROUND_Y - 210 : GROUND_Y - 60);
      return;
    }
    if (this.level.mode === "climb") {
      this.spawnClimb(type.key, !!type.flying);
      return;
    }
    const view = this.cameras.main.worldView;
    const ahead = this.level.mode === "chase" ? 1 : Math.random() < 0.7 ? p.facing : -p.facing;
    const xs = [ahead > 0 ? view.right + 60 : view.x - 60, ahead > 0 ? view.x - 60 : view.right + 60];
    if (this.level.mode === "chase") xs.pop();
    // Fallback: inside the view, well away from Angely (they fade in).
    xs.push(p.x + ahead * Phaser.Math.Between(380, 560), p.x - ahead * Phaser.Math.Between(380, 560));
    for (const x of xs) {
      if (x < 80 || x > this.level.width - 80) continue;
      if (Math.abs(x - this.portal.cx) < 200) continue;
      if (this.level.mode === "chase" && x < view.x + 300) continue;
      const seg = groundAt(this.level.ground, x, 70);
      const floor = seg?.y ?? GROUND_Y;
      if (type.flying) {
        const y = this.level.mode === "swim" ? Phaser.Math.Between(110, floor - 120) : floor - 170 - Math.random() * 110;
        this.spawnEnemy(type.key, x, y);
        return;
      }
      if (seg && !this.mech.blocked(x)) {
        // v62: cap the spawn against the ACTUAL terrace under x. Tall
        // enemies (Yeti body half-height 95.6px) spawned at seg.y - 60 sit
        // embedded 35.6px INSIDE a raised terrace; Phaser's anti-tunnel
        // guard refuses to separate them and they fall straight through.
        // Body bottom starts 10px above the real floor.
        const halfH = (type.height * type.body[1]) / 2;
        const y = Math.min(seg.y - 60, seg.y - halfH - 10);
        this.spawnEnemy(type.key, x, y);
        return;
      }
    }
  }

  private spawnClimb(key: string, flying: boolean) {
    const view = this.cameras.main.worldView;
    if (flying) {
      const side = Math.random() < 0.5;
      this.spawnEnemy(key, side ? 70 : this.level.width - 70, Phaser.Math.Between(view.y + 90, view.bottom - 160));
      return;
    }
    const p = this.player;
    const spots = this.level.landings.filter((l) => l.y > view.y + 60 && l.y < view.bottom - 40 && Math.abs(l.y - p.body.bottom) > 60);
    if (!spots.length) return;
    const l = spots[Math.floor(Math.random() * spots.length)];
    this.spawnEnemy(key, (l.x0 + l.x1) / 2, l.y - 60);
  }

  spawnEnemy(key: string, x: number, y: number) {
    const type = ENEMY_TYPES[key];
    // v62: cap the spawn against the ACTUAL ground segment under x, not
    // GROUND_Y. 4-1/4-2 terraces sit above 500; a tall ground enemy (Yeti
    // body half-height 95.6px) spawned at seg.y - 60 starts embedded
    // 35.6px INSIDE a terrace and falls straight through (Phaser's
    // anti-tunnel guard refuses to separate it). The body bottom now sits
    // 10px above the real floor. Climb landings and boss waves are
    // unaffected: their spawn y is already above the cap.
    if (!type.flying) {
      const seg = groundAt(this.level.ground, x, 0);
      const floor = seg?.y ?? GROUND_Y;
      const cap = floor - (type.height * type.body[1]) / 2 - 10;
      if (y > cap) y = cap;
    }
    const e = new Enemy(this, type, x, y, this.enemyGroup, key as SpriteKey);
    this.enemies.push(e);
    return e;
  }

  /** Bounded heart drop from the final boss (called at health thresholds).
   *  Drops spread sideways instead of stacking on one spot, and expire. */
  private heartDropCount = 0;
  bossHeartDrop(x: number) {
    const offsets = [-90, 0, 90];
    const dx = offsets[this.heartDropCount++ % offsets.length];
    this.addHeart(x + dx, GROUND_Y - 46, 22000);
  }

  /** The Veil's own crystal court answers per phase (Angelo 2026-10-22:
   *  different enemies per phase) — capped at three alive, on a slow
   *  schedule so the duel stays the main event. P1 the Beast calls crystal
   *  imps, P2 the Brute calls crystal golems. */
  private spawnVeilWave() {
    if (!(this.boss instanceof CrystalVeilBoss)) return;
    for (const e of [...this.veilSummons]) if (!e.alive) this.veilSummons.delete(e);
    if (this.veilSummons.size >= 3) {
      this.nextVeilWave = this.time.now + 5000;
      return;
    }
    const phase = this.boss.phase;
    const comp = phase === 1 ? ["crystal_imp", "crystal_imp"] : ["crystal_golem", "crystal_imp"];
    const arena = this.level.arena!;
    comp.forEach((key, i) => {
      if (this.veilSummons.size >= 3) return;
      const type = ENEMY_TYPES[key];
      const side = i % 2 === 0 ? -1 : 1;
      const x = Phaser.Math.Clamp(this.boss!.x + side * (300 + i * 90), arena.x0 + 60, arena.x1 - 60);
      const e = this.spawnEnemy(key, x, type.flying ? GROUND_Y - 210 : GROUND_Y - 60);
      this.veilSummons.add(e);
    });
    Audio.sfx("portal_unlock");
    this.nextVeilWave = this.time.now + 17000;
  }

  /** Top Y of the nearest surface at or below `fromY` (null over a pit). */
  surfaceBelow(x: number, fromY: number): number | null {
    let best: number | null = null;
    const consider = (p: { x0: number; x1: number; y: number }) => {
      if (x >= p.x0 && x <= p.x1 && p.y >= fromY - 4 && (best === null || p.y < best)) best = p.y;
    };
    this.platformTops.forEach(consider);
    this.mech?.surfaces().forEach(consider);
    this.level.ground.forEach(consider);
    return best;
  }

  /** Is there something to stand on at x, at the height of `bottom`? (enemy ledge checks) */
  hasFooting(x: number, bottom: number) {
    const s = this.surfaceBelow(x, bottom - 8);
    return s !== null && Math.abs(s - bottom) < 14;
  }

  // -------------------------------------------------------- projectiles/fx

  spawnProjectile(sheet: ProjectileSheet, x: number, y: number, vx: number, vy: number, scale: number, tint?: number, fromKey?: string, seek = false, frame?: number, trail = 0) {
    // Snowball (Yeti ranged attack, Angelo 2026-11-06): the real strip
    // (snowball.webp, 6 frames, registered in sprites.gen.ts) spins via its
    // "snowball:spin" anim -- no code rotation, no stand-in texture.
    const isSnow = sheet === "snowball";
    if (isSnow) SnowFx.ensureTexture(this);
    const pr = this.physics.add.sprite(x, y, sheet).setDepth(80).setScale(scale);
    if (fromKey) pr.setData("fromKey", fromKey);
    if (seek) pr.setData("seek", 1);
    this.projectiles.add(pr);
    if (isSnow) {
      pr.setOrigin(0.5, 0.5);
      pr.setData("snow", 1);
      pr.play("snowball:spin");
    } else {
      applyOrigin(pr, sheet);
      if (sheet === "fx_dust") pr.setFrame(SPRITES[sheet].anims.puff.start + 2);
      else if (frame !== undefined) pr.setFrame(frame);
      else pr.play(`${sheet}:fly`);
    }
    if (tint) pr.setTint(tint);
    // v74: keep the attack's tint on the projectile so the impact burst
    // in impactProjectile can inherit it (volley magenta, aimed red,
    // rain violet).
    if (tint) pr.setData("shotTint", tint);
    const body = pr.body as Phaser.Physics.Arcade.Body;
    body.setAllowGravity(false);
    // Body circle radius is in SOURCE pixels and scales with the sprite
    // (Phaser Body.setCircle: world radius = r * scale). The real snowball
    // frame is 261x245 with ~220px of ball, so r=90 gives a 27px world
    // radius at the 0.3 attack scale -- forgiving against the 39px visual.
    // (The old r=30 was tuned for the 96px stand-in and would have made
    // the real ball nearly unhittable at 0.3.)
    // v73: crystal_shot no longer has its own r=22 — the old value was
    // tuned for the old 67px orb content (22 @ 30/67 ≈ 9.9px world). The
    // new shard content fills the 256 cell, so the generic formula
    // (256*0.3=76.8 @ 30/256 ≈ 9.0px world) keeps the same hitbox size.
    // v74: same generic formula, but the spawn height is now per-attack
    // (volley 60, aimed 72, rain 48), so the world hitbox is volley
    // ≈18px, aimed ≈21.6px, rain ≈14.4px — each slightly smaller than
    // its visual, player-friendly.
    const r = isSnow ? 90 : sheet === "umbra_sky" ? 90 : SPRITES[sheet].frameHeight * 0.3;
    const fw = isSnow ? pr.frame.width : SPRITES[sheet].frameWidth;
    const fh = isSnow ? pr.frame.height : SPRITES[sheet].frameHeight;
    body.setCircle(r, fw / 2 - r, fh / 2 - r);
    body.setVelocity(vx, vy);
    pr.setFlipX(vx < 0);
    pr.setRotation(isSnow ? 0 : sheet === "fx_dust" || sheet === "crystal_shot" || sheet === "umbra_sky" ? 0 : Math.atan2(vy, Math.abs(vx)) * (vx < 0 ? -1 : 1));
    pr.setData("born", this.time.now);
    pr.setData("sheet", sheet);
    if (trail) pr.setData("trail", trail);
    // Crystal Veil projectile wand effect (Angelo 2026-11-09, v73): the
    // approved spinning shard flies with the wand's own language — a
    // magenta dot-particle trail that FOLLOWS the projectile (same
    // `follow` pattern as the special's gold stars, v70), plus the boss
    // afterimage trail the boss passes in (trail color). Both ride the
    // projectile and die with it — nothing stays behind at the fire
    // point (the v69 static-glow bug). The emitter is destroyed in
    // impactProjectile, the projectile's only death path.
    if (sheet === "crystal_shot") {
      const wandFx = this.add.particles(0, 0, "dot", {
        follow: pr,
        lifespan: 300,
        speed: 0,
        scale: { start: 0.55, end: 0 },
        alpha: { start: 0.85, end: 0 },
        // v74: the trail follows the ATTACK's color (trail param), not
        // always magenta — volley magenta, aimed red, rain violet.
        tint: [trail || 0xff78cf, 0xffffff],
        blendMode: Phaser.BlendModes.ADD,
        frequency: 40,
      });
      wandFx.setDepth(79);
      pr.setData("wandFx", wandFx);
    }
  }

  /** Harness demo (dev only): throws a test snowball across the screen so
   * the snow-shed trail + floor splat can be seen without the Yeti art.
   * Flies over Angely's head (120px above her) so it never hurts her. */
  demoSnowball(): void {
    if (!this.player || !this.player.alive) return;
    // Spawn just inside the left edge of the camera view so the ball is
    // on-screen for its whole flight (player.x - 260 is off-screen when
    // Angely stands at the level's left edge, so the first demos showed
    // no ball at all -- it flew in from behind the left cliff).
    const left = this.cameras.main.scrollX + 120;
    const py = this.player.body.center.y - 120;
    // Scale 0.3 = the real attack scale (78px ball), so the demo shows the
    // true throw size.
    this.spawnProjectile("snowball", left, py, 340, 60, 0.3, undefined, "yeti");
  }

  /** Harness demo (dev only): fills the SPECIAL meter and triggers it, so
   * the special light can be screenshotted without playing 8 kills. */
  demoSpecial(): void {
    if (this.ending || this.cutscene || !this.player || !this.player.alive) return;
    // Drive the meter through the machine (v75): 8 real CHARGE events, then
    // TRIGGER. The "SPECIAL READY!" toast fires on the 8th charge, as on a
    // real fill — dev-only harness demo, harmless.
    for (let i = 0; i < SPECIAL_MAX; i++) this.special?.send("CHARGE");
    this.special?.send("TRIGGER");
  }

  private updateProjectiles() {
    const now = this.time.now;
    this.projectiles.getChildren().forEach((obj) => {
      const pr = obj as Phaser.Physics.Arcade.Sprite;
      if (now - (pr.getData("born") as number) > 3200) { this.impactProjectile(pr); return; }
      // Boss projectile trail (BossFeel palette rule): fading afterimages in
      // the boss's own color. Only projectiles spawned with a trail color.
      const trail = pr.getData("trail") as number | undefined;
      if (trail) {
        const last = (pr.getData("trailT") as number | undefined) ?? 0;
        if (now - last > 60) {
          pr.setData("trailT", now);
          const g = this.add.image(pr.x, pr.y, pr.texture.key, pr.frame.name)
            .setDepth(79).setScale(pr.scaleX, pr.scaleY).setAlpha(0.4).setTint(trail).setRotation(pr.rotation);
          this.tweens.add({ targets: g, alpha: 0, duration: 200, onComplete: () => g.destroy() });
        }
      }
      // Snowball (Yeti): sheds snowflakes behind it in flight. The spin
      // comes from the "snowball:spin" anim -- no code rotation (it would
      // double the spin). Same timed-puff cadence as the afterimage trail
      // above — no persistent emitter, so nothing leaks when the
      // projectile dies.
      if (pr.getData("snow")) {
        const lastShed = (pr.getData("snowT") as number | undefined) ?? 0;
        if (now - lastShed > 70) {
          pr.setData("snowT", now);
          this.snowFx.shed(pr.x, pr.y);
        }
      }
      // Seeker projectiles (the Sovereign's orb): bend toward the player
      // at a capped turn rate — dodgeable, but standing still is not.
      if (pr.getData("seek") && this.player.alive) {
        const last = (pr.getData("seekT") as number | undefined) ?? now;
        pr.setData("seekT", now);
        const dt = Math.min(50, Math.max(0, now - last)) / 1000;
        if (dt > 0) {
          const b = pr.body as Phaser.Physics.Arcade.Body;
          const cur = Math.atan2(b.velocity.y, b.velocity.x);
          const tgt = Math.atan2(this.player.sprite.y - 52 - pr.y, this.player.x - pr.x);
          let d = tgt - cur;
          while (d > Math.PI) d -= Math.PI * 2;
          while (d < -Math.PI) d += Math.PI * 2;
          const na = cur + Phaser.Math.Clamp(d, -2.6 * dt, 2.6 * dt);
          const sp = Math.hypot(b.velocity.x, b.velocity.y);
          b.setVelocity(Math.cos(na) * sp, Math.sin(na) * sp);
        }
      }
    });
  }

  private onProjectileHitPlayer(pr: Phaser.Physics.Arcade.Sprite) {
    if (!pr.active || !this.player.alive || this.cutscene) return;
    const fromKey = pr.getData("fromKey") as string | undefined;
    const hurtClip = fromKey ? HURT_BARKS[fromKey] : undefined;
    this.player.hurt(pr.x, hurtClip ? [hurtClip] : undefined);
    this.impactProjectile(pr);
  }

  /**
   * Destroys a projectile after its impact FX. `parried` marks the sword
   * deflection: the projectile still dies (that behavior is unchanged),
   * but the deflection now reads — brief freeze, parry camera kick, and a
   * bright spark distinct from a wall/ground impact.
   */
  private impactProjectile(pr: Phaser.Physics.Arcade.Sprite, parried = false) {
    if (!pr.active) return;
    const sheet = pr.getData("sheet") as ProjectileSheet;
    if (sheet === "snowball") {
      // Snowball impact: snow burst + a pile that stays on the floor.
      // No generic impact anim — the ball has no impact frames.
      const floor = this.surfaceBelow(pr.x, pr.y) ?? pr.y;
      this.snowFx.impact(pr.x, pr.y, floor);
      pr.destroy();
      return;
    }
    if (sheet === "fx_fireball") {
      Audio.sfx("fire_impact");
      const floor = this.surfaceBelow(pr.x, pr.y) ?? pr.y;
      this.vfx.explosionShockwave(pr.x, floor - 3);
    }
    // v74: the impact burst inherits the attack's tint (shotTint stored
    // at spawn) so each attack's explosion matches its shot.
    const shotTint = sheet === "crystal_shot" ? (pr.getData("shotTint") as number | undefined) : undefined;
    if (sheet === "fx_dust") this.fx(sheet, "puff", pr.x, pr.y + 20, 0.3, 0xc9ff9a);
    // v73: crystal_shot impact renders x1.8 so the burst keeps the old
    // impact presence (old: 120h @ 30/67 ≈ 54px; new cells are 256h @
    // 30/256 ≈ 30px without the multiplier).
    else this.fx(sheet, "impact", pr.x, pr.y, sheet === "crystal_shot" ? pr.scale * 1.8 : pr.scale, shotTint);
    if (parried) {
      this.hitStop(40);
      this.cameraKick("parry");
      this.fx("fx_spark", "hit", pr.x, pr.y, 0.3, 0xffffff);
    }
    // v73: kill the projectile's wand trail emitter with it — the emitter
    // follows the sprite, so it must die here or it would keep emitting
    // at the impact point (the v69 static-glow bug, in particle form).
    const wandFx = pr.getData("wandFx") as Phaser.GameObjects.Particles.ParticleEmitter | undefined;
    if (wandFx) wandFx.destroy();
    pr.destroy();
  }

  fx(sheet: SpriteKey, anim: string, x: number, y: number, scale: number, tint?: number) {
    const s = this.add.sprite(x, y, sheet).setScale(scale).setDepth(90);
    applyOrigin(s, sheet);
    if (tint) s.setTint(tint);
    s.play(`${sheet}:${anim}`);
    s.once(Phaser.Animations.Events.ANIMATION_COMPLETE, () => s.destroy());
    return s;
  }

  groundSlam(x: number, y: number, radius: number) {
    this.fx("fx_dust", "puff", x - 40, y, 0.4);
    this.fx("fx_dust", "puff", x + 40, y, 0.4);
    const p = this.player;
    if (p.grounded && Math.abs(p.x - x) < radius && Math.abs(p.body.bottom - y) < 40) p.hurt(x);
  }

  spawnLava(x: number, floor: number) {
    if (!this.hasFooting(x, floor)) return;
    const s = this.fx("fx_lava", "burst", x, floor + 4, 0.32);
    s.off(Phaser.Animations.Events.ANIMATION_COMPLETE);
    const zone = this.add.rectangle(x, floor - 14, 70, 26).setVisible(false);
    this.hazards.add(zone);
    this.time.delayedCall(2200, () => {
      zone.destroy();
      this.tweens.add({ targets: s, alpha: 0, duration: 300, onComplete: () => s.destroy() });
    });
  }

  private addBobber(sheet: "stargem" | "starshield", x: number, y: number, height: number): Pickup {
    const key = sheet;
    const spr = this.add.sprite(x, y, key).setDepth(50);
    spr.setScale(scaleForHeight(key, height));
    applyOrigin(spr, key);
    spr.play(`${key}:glow`);
    this.tweens.add({ targets: spr, y: y - 12, duration: 700, yoyo: true, repeat: -1, ease: "Sine.inOut" });
    return { sprite: spr, baseY: y, taken: false };
  }

  toast(text: string) {
    this.game.events.emit("hud:toast", text);
  }

  /** Wall-break payoff: the nearest untaken star gem flies to the player.
   *  Kills-goal levels spawn no gems (L.gems is gems-goal only), and a real
   *  pickup there would corrupt the kill counter — so with no gem nearby,
   *  a cosmetic crystal flies to the player and bursts instead. No goal,
   *  no counter, no sound effect: purely the reel's visual payoff. */
  flyGemToPlayer(x: number, y: number, radius = 300): void {
    let best: Pickup | undefined;
    let bestD = radius;
    for (const g of this.gems) {
      if (g.taken) continue;
      const d = Phaser.Math.Distance.Between(x, y, g.sprite.x, g.sprite.y);
      if (d < bestD) { bestD = d; best = g; }
    }
    if (!best) {
      const gemKey = "stargem";
      const spr = this.add.sprite(x, y, gemKey).setDepth(50);
      spr.setScale(scaleForHeight(gemKey, 46));
      applyOrigin(spr, gemKey);
      spr.play(`${gemKey}:glow`);
      this.tweens.add({
        targets: spr,
        x: this.player.x,
        y: this.player.body.center.y - 20,
        duration: 550,
        ease: "Quad.in",
        onComplete: () => {
          this.fx("fx_spark", "hit", spr.x, spr.y, 0.35, 0x9ff5ff);
          spr.destroy();
        },
      });
      return;
    }
    const target = best;
    const spr = target.sprite;
    this.tweens.killTweensOf(spr);
    this.tweens.add({
      targets: spr,
      x: this.player.x,
      y: this.player.body.center.y - 20,
      duration: 550,
      ease: "Quad.in",
      onComplete: () => {
        // Player moved away mid-flight: the gem rests as a normal pickup.
        if (!target.taken) this.tweens.add({ targets: spr, y: spr.y - 12, duration: 700, yoyo: true, repeat: -1, ease: "Sine.inOut" });
      },
    });
  }

  /** Angely spots a cracked wall: she calls for the hammer she needs (or has ready). */
  barkBreakableWall() {
    if (this.player.weapon === "hammer") Barks.play(this, ["bark_hammer_have"], 1);
    else Barks.play(this, ["bark_hammer_need"], 1);
  }

  get label() {
    return levelLabel(this.info);
  }
}

/**
 * PRUEBA ch11: code-drawn chest texture — FALLBACK only. v93 loads the real
 * art (chest_11.png) in BootScene, so this returns early when it exists.
 * Kept so a missing file degrades to a brown chest instead of a crash.
 */
function ensureChestTexture(scene: Phaser.Scene) {
  if (scene.textures.exists("chest")) return;
  const g = scene.make.graphics({}, false);
  // Body.
  g.fillStyle(0x7a4a21, 1).fillRoundedRect(6, 26, 84, 40, 6);
  g.fillStyle(0x5d3617, 1).fillRoundedRect(6, 52, 84, 14, 6);
  // Lid.
  g.fillStyle(0x8a5a28, 1).fillRoundedRect(4, 8, 88, 24, 10);
  g.fillStyle(0x6b421e, 1).fillRoundedRect(4, 24, 88, 8, 4);
  // Gold trim + lock.
  g.fillStyle(0xffd75a, 1).fillRect(44, 8, 8, 58);
  g.fillStyle(0xffb52e, 1).fillRect(40, 30, 16, 16);
  g.fillStyle(0x2a1640, 1).fillCircle(48, 38, 4);
  // Wood grain.
  g.lineStyle(2, 0x5d3617, 0.7);
  g.beginPath().moveTo(10, 40).lineTo(42, 40).strokePath();
  g.beginPath().moveTo(54, 40).lineTo(86, 40).strokePath();
  g.generateTexture("chest", 96, 72);
  g.destroy();
}

/**
 * PRUEBA ch11: code-drawn coin texture — FALLBACK only. v93 loads the real
 * art (coin_11.png) in BootScene, so this returns early when it exists.
 */
function ensureCoinTexture(scene: Phaser.Scene) {
  if (scene.textures.exists("coin")) return;
  const g = scene.make.graphics({}, false);
  g.fillStyle(0xffd75a, 1).fillCircle(24, 24, 22);
  g.fillStyle(0xffb52e, 1).fillCircle(24, 24, 17);
  g.fillStyle(0xffe27a, 1).fillCircle(24, 24, 12);
  const star: Phaser.Math.Vector2[] = [];
  for (let i = 0; i < 10; i++) {
    const r = i % 2 ? 3 : 8;
    const a = -Math.PI / 2 + (i * Math.PI) / 5;
    star.push(new Phaser.Math.Vector2(24 + Math.cos(a) * r, 24 + Math.sin(a) * r));
  }
  g.fillStyle(0xb97a00, 1).fillPoints(star, true);
  g.fillStyle(0xffffff, 0.5).fillCircle(17, 16, 4);
  g.generateTexture("coin", 48, 48);
  g.destroy();
}
