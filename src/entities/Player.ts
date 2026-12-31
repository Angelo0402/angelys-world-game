import Phaser from "phaser";
import { applyOrigin, scaleForHeight } from "../assets/manifest";
import type { SpriteKey } from "../assets/sprites.gen";
import { Audio } from "../audio/AudioManager";
import type { SfxName } from "../audio/manifest";
import { Barks } from "../audio/barks";
import { MAX_HEARTS, WEAPON_ORDER, type WeaponId } from "../config";
import type { FrameInput } from "../input/controls";
import type { GameScene } from "../scenes/GameScene";
import type { BubbleVentDef, LadderDef, MinecartDef, ZiplineDef } from "../world/level";
import { MotionPolish } from "./motionPolish";

/**
 * Attack timing, measured from the actual sprite sheets (poses verified
 * frame by frame, 2026-10-27). Local frame = anim-local index (0 = first
 * frame of the attack anim). Phases: windup (slow, readable) -> strike
 * (fast) -> recovery (visible but short). Combat events are keyed to
 * frames, never to wall time, so they stay synced when timeScale changes.
 *
 * windupEnd: last local frame of the windup. strikeEnd: last local frame
 * of the strike (recovery = the rest). release: one-shot fire frame for
 * projectile weapons (undefined for melee). stateMs: full attack state
 * length, sized to cover the modulated anim (windup/scale + strike/scale
 * + recovery/scale) with a small margin.
 */
interface AttackTiming {
  windupEnd: number;
  strikeEnd: number;
  release?: number;
  windupScale: number;
  strikeScale: number;
  recoveryScale: number;
  stateMs: number;
}

const ATTACK_TIMING: Record<WeaponId, AttackTiming> & { sword_air: AttackTiming } = {
  // Slash — ORIGINAL v65 timing (11f @34fps values; 2x strip is 22f, plays cut short).
  sword: { windupEnd: 2, strikeEnd: 5, windupScale: 0.55, strikeScale: 1.5, recoveryScale: 0.8, stateMs: 290 },
  // Air slash — ORIGINAL v65 timing (4f @14fps values; 2x strip is 8f).
  sword_air: { windupEnd: 1, strikeEnd: 3, windupScale: 0.8, strikeScale: 1.4, recoveryScale: 0.9, stateMs: 250 },
  // Smash 24f @27fps (2x strips, v66 — KEPT per Angelo 2026-11-07: he likes the smash).
  hammer: { windupEnd: 11, strikeEnd: 13, release: 12, windupScale: 0.7, strikeScale: 0.5, recoveryScale: 0.85, stateMs: 850 },
  // Shoot 24f @40fps (2x strips, v66 — KEPT per Angelo 2026-11-07: he likes the shoot).
  bow: { windupEnd: 11, strikeEnd: 13, release: 12, windupScale: 0.65, strikeScale: 1.3, recoveryScale: 0.8, stateMs: 570 },
  // Cast — ORIGINAL v65 timing (9f @29fps values; 2x strip is 18f).
  wand: { windupEnd: 2, strikeEnd: 3, release: 3, windupScale: 0.7, strikeScale: 1.5, recoveryScale: 0.85, stateMs: 270 },
  // Shoot — ORIGINAL v65 timing (10f @25fps values; 2x strip is 20f).
  ray: { windupEnd: 2, strikeEnd: 5, release: 3, windupScale: 0.75, strikeScale: 1.3, recoveryScale: 0.85, stateMs: 310 },
};

const SPEED = 350;
export const PUSH_SPEED = 140;
/** PRUEBA ch11 ladder climb speed (px/s). */
const CLIMB_SPEED = 150;
/** PRUEBA ch11 fix (2026-11-14, phone bug 2): if Angely stops this close to a
 *  ladder end, finish the climb for her (see the climbing branch below).
 *  48px covers the freeze the phone showed (feet on the platform face,
 *  ~38px below the top) while a mid-ladder stop still holds the pose. */
const CLIMB_FINISH = 48;
const SWIM_SPEED = 230;
const SWIM_STROKE = 430;
const SWIM_GRAVITY = 420;
const SWIM_MAX_FALL = 240;
const SPRING_V = 1180;
const GROUND_ACCEL = 2600;
const GROUND_DECEL = 3400;
const AIR_ACCEL = 1700;
const JUMP_V = 840;
/** Extra gravity while rising with jump released (short hops) and while falling (snappier arcs). */
const LOW_JUMP_GRAVITY = 2200;
const FALL_GRAVITY = 700;
const MAX_FALL = 1050;
const STOMP_BOUNCE = 560;
const COYOTE_MS = 150;
const BUFFER_MS = 160;
const INVULN_MS = 1100;
const SHIELD_MS = 15000;
/** Aura v9 (Angelo 2026-11-14: v8 FAILED on his phone — the 1.08x halo copy
 *  read as a doubled body, and 0.20/0.08 was too subtle to see). Real Phaser
 *  Phaser 4 Filters glow: hugs the silhouette, NO sprite copy, clearly visible. */
const SHIELD_STAR_SIZE = 16;
const SHIELD_GLOW_OUTER = 6;
const SHIELD_GLOW_INNER = 2;
const HEIGHT = 112;

type PState = "normal" | "attack" | "hurt" | "pickup" | "dead" | "celebrate" | "frozen" | "catch";

/** Ground speeds (px/s) at which walk/run play at their authored frame rate, so feet don't slide. */
const WALK_ANIM_SPEED = 170;
const RUN_ANIM_SPEED = 300;

export class Player {
  readonly rect: Phaser.GameObjects.Rectangle;
  readonly body: Phaser.Physics.Arcade.Body;
  readonly sprite: Phaser.GameObjects.Sprite;
  private shadow: Phaser.GameObjects.Image;
  /** Star Shield aura v9 (Angelo 2026-11-14): 6 small gold stars orbit
   *  Angely in two rings (horizontal + vertical), passing in front of
   *  and behind her, while a real Phaser 4 Filters glow cycles rainbow
   *  colors around her body. Created lazily on the first star pickup and
   *  REMOVED when the shield ends — never in the constructor: Phaser 4
   *  Filters ignores `active=false` (same as Phaser 3 PostFX), so a glow
   *  created at spawn rendered white from frame one. NO sprite copy of
   *  her body (v8's halo read as a double on phone). */
  private shieldStars: Phaser.GameObjects.Sprite[] = [];
  private shieldGlow: Phaser.Filters.Glow | null = null;
  private scene: GameScene;
  private sheet?: SpriteKey;
  private scales: Record<string, number>;
  hearts = MAX_HEARTS;
  facing: 1 | -1 = 1;
  state: PState = "normal";
  weapons: WeaponId[] = [];
  weapon: WeaponId | null = null;
  /** Ground friction multiplier (ice < 1). */
  grip = 1;
  /** Set by the scene each frame while Angely leans on a crate. */
  pushing = false;
  /** Underwater: JUMP is a swim stroke usable anytime and gravity is light. */
  swim = false;
  /** PRUEBA ch11: ladders the scene hands over (empty everywhere else). */
  ladders: LadderDef[] = [];
  /** True while climbing a ladder (gravity off, vertical input moves her). */
  climbing = false;
  ziplines: ZiplineDef[] = [];
  ziplining = false;
  /** F21 bubble lift (Angelo 2026-12-27): vents handed by scene (13-1 pilot). */
  bubbleVents: BubbleVentDef[] = [];
  bubbling = false;
  bubblePoint: { x: number; y: number } | null = null;
  private bubbleVent?: BubbleVentDef;
  private bubbleReadyAt = 0;
  /** F13 ground pound: straight slam down, impact on landing. */
  pounding = false;
  ziplinePoint: {x:number;y:number}|null = null;
  /** F27 minecart: defs handed by scene; cartPoint = cart centre (rail y). */
  minecarts: MinecartDef[] = [];
  carting = false;
  cartPoint: { x: number; y: number } | null = null;
  cartSpeed = 0;
  private cartDef?: MinecartDef;
  private cartAir = false;
  private cartVy = 0;
  private cartReadyAt = 0;
  private zipDef?: ZiplineDef;
  private zipT = 0;
  private zipSpeed = 0;
  private zipNoGrabUntil = 0;
  private climbLadder?: LadderDef;
  /** PRUEBA ch11: hold the climb-top crouch pose until this time. */
  private climbCrouchUntil = 0;
  /** PRUEBA ch11 fix (2026-11-16, v96, phone bug: ladder-top crouch froze
   * while UP was held): after a ladder exit, the same ladder cannot be
   * re-grabbed in the exit direction until this time. Without this, a
   * re-grab on a frame right after the exit fires the top exit again and
   * resets climbCrouchUntil, so the 1200ms crouch never ends. The window
   * (1500ms) outlasts the crouch (1200ms) on purpose, so the crouch is
   * guaranteed to end. Scoped to the exited ladder and direction — the
   * opposite direction (e.g. climb back down right after reaching the
   * top) still works immediately. */
  private climbNoGrabUntil = 0;
  private climbNoGrabLadder?: LadderDef;
  private climbNoGrabUp = true;
  private lastStroke = 0;
  private nextBreath = 0;
  private nextTrail = 0;
  private bubbles: Phaser.GameObjects.Particles.ParticleEmitter;
  prevBottom = 0;
  private attackWeapon: WeaponId = "sword";
  private shotFired = false;
  private boosted = false;
  private lastGrounded = 0;
  private jumpBufferedAt = -1000;
  private jumpCut = false;
  private invulnUntil = 0;
  private shieldUntil = 0;
  private shieldWas = false;
  private stateUntil = 0;
  private attackHits = new Set<unknown>();
  private airAttack = false;
  private wasGrounded = true;
  private lastFallSpeed = 0;
  private landUntil = 0;
  private landStart = -1000;
  private jumpStart = -1000;
  private lastTrailAt = 0;
  /** Reusable body-motion layer (breathing, bob, squash/stretch). */
  private motion = new MotionPolish();
  /** Attack press buffered during the last 150ms of an attack (chains). */
  private attackBufferedAt = -1000;
  /** Subtle body factor per attack phase (windup compress, strike stretch). */
  private attackScale: { sx: number; sy: number } | null = null;
  /** Armed while running; disarmed when the stop settle fires. */
  private stopArmed = false;
  /** v91 walk/run smoothing: current ground locomotion anim (hysteresis at
   *  the walk<->run switch) and the lerped playback rate (stored here
   *  because pickAnim resets the sprite's timeScale to 1 at the top of
   *  every call). */
  private locoAnim: "idle" | "walk" | "run" = "idle";
  private locoTimeScale = 1;
  private lastWalkDust = 0;
  private recoilVx = 0;
  private recoilUntil = 0;
  /** Fase 2 fluidez (Angelo 2026-12-15): double-tap dash burst + wall-jump.
   *  Additive velocity like recoil — sprite, size and base physics untouched. */
  private dashVx = 0;
  private dashUntil = 0;
  private wallJumpUntil = 0;

  /** Slight bounce-back when a melee hit lands (game feel). */
  applyRecoil(attackDir: 1 | -1): void {
    this.recoilVx = -attackDir * 170;
    this.recoilUntil = this.scene.time.now + 120;
  }

  /** Fase 2 dash: short horizontal burst in the tapped direction. */
  startDash(dir: 1 | -1, time: number): void {
    this.dashVx = dir * 430;
    this.dashUntil = time + 210;
    this.body.setVelocityX(dir * 720);
    this.facing = dir;
    Audio.sfx("jump");
  }

  get dashing(): boolean {
    return this.scene.time.now < this.dashUntil;
  }

  constructor(scene: GameScene, x: number, y: number) {
    this.scene = scene;
    this.rect = scene.add.rectangle(x, y, 40, 96, 0x00ff00, 0).setVisible(false);
    scene.physics.add.existing(this.rect);
    this.body = this.rect.body as Phaser.Physics.Arcade.Body;
    this.body.setCollideWorldBounds(true);
    this.body.setMaxVelocity(800, MAX_FALL);
    this.scales = {
      angely: scaleForHeight("angely", HEIGHT, "idle"),
      // Per-sheet factors measured 2026-10-21 (full sprite audit): the rebuilt weapon
      // sheets do NOT share one character scale. Factors = base body height (bow->feet,
      // 250px) / each sheet's measured body height, so Angely renders the SAME size
      // with every weapon: sword 310px, bow 198px, wand 220px,
      // hammer 241px, ray 235px.
      angely_sword: scaleForHeight("angely", HEIGHT, "idle"), // ChatGPT take 2026-10-21: body canonical 250
      angely_bow: scaleForHeight("angely", HEIGHT, "idle"),
      angely_hammer: scaleForHeight("angely", HEIGHT, "idle"),
      angely_throw: scaleForHeight("angely", HEIGHT, "idle"),
      angely_wand: scaleForHeight("angely", HEIGHT, "idle"),
      angely_ray: scaleForHeight("angely", HEIGHT, "idle"),
      angely_swim: scaleForHeight("angely", HEIGHT, "idle"),
      angely_got: scaleForHeight("angely", HEIGHT, "idle"),
      angely_climb: scaleForHeight("angely", HEIGHT, "idle"),
    };
    this.bubbles = scene.add
      .particles(0, 0, "bubble", {
        lifespan: { min: 900, max: 1500 },
        speedX: { min: -18, max: 18 },
        speedY: { min: -70, max: -30 },
        gravityY: -120,
        scale: { start: 0.22, end: 0.5 },
        alpha: { start: 0.95, end: 0 },
        emitting: false,
      })
      .setDepth(61);
    this.shadow = scene.add.image(x, y, "shadow").setAlpha(0.3).setDepth(30);
    // Star Shield aura v9: 6 small gold stars orbit her (depth set per
    // frame: front vs behind). Hidden until a shield is picked up;
    // sync() drives them while shielded.
    for (let i = 0; i < 6; i++) {
      const star = scene.add.sprite(x, y, "starshield").setVisible(false);
      star.setScale(scaleForHeight("starshield", SHIELD_STAR_SIZE));
      star.play("starshield:glow");
      this.shieldStars.push(star);
    }
    this.sprite = scene.add.sprite(x, y, "angely").setDepth(60);
    // No shield glow here: it is created lazily in grantShield() (see the
    // field comment — PostFX `active=false` cannot hide it, so creating
    // it at spawn showed a white halo from frame one).
    this.setAnim("angely", "idle");
  }

  get x() {
    return this.body.center.x;
  }
  get alive() {
    return this.state !== "dead";
  }
  get grounded() {
    return this.body.blocked.down || this.body.touching.down;
  }
  get shielded() {
    return this.scene.time.now < this.shieldUntil;
  }
  get invulnerable() {
    return this.shielded || this.scene.time.now < this.invulnUntil;
  }
  /** Star Shield: nothing can take a heart for 15 seconds. Picking another one refreshes it. */
  grantShield() {
    // Lazy glow: creating it here — and removing it when the shield ends
    // — is the only way to keep it off before the first star pickup
    // (Filters `active=false` is a no-op; see the field comment).
    // Phaser 4: enableFilters() first (filters is null until then),
    // then filters.internal.addGlow — postFX is gone in Phaser 4.
    if (!this.shieldGlow) {
      this.sprite.enableFilters();
      this.shieldGlow = this.sprite.filters!.internal.addGlow(0xffffff, SHIELD_GLOW_OUTER, SHIELD_GLOW_INNER);
    }
    this.shieldUntil = this.scene.time.now + SHIELD_MS;
    return SHIELD_MS;
  }
  shieldLeft() {
    return Math.max(0, this.shieldUntil - this.scene.time.now);
  }

  get hasSword() {
    return this.weapon === "sword";
  }

  giveWeapon(w: WeaponId, equip = true) {
    if (!this.weapons.includes(w)) this.weapons = WEAPON_ORDER.filter((x) => x === w || this.weapons.includes(x));
    if (equip || !this.weapon) this.weapon = w;
  }

  /** Cycles to the next owned weapon. Returns the new weapon, or null if there is nothing to swap to. */
  swapWeapon(): WeaponId | null {
    if (this.weapons.length < 2 || !this.weapon || this.state === "attack") return null;
    const i = this.weapons.indexOf(this.weapon);
    this.weapon = this.weapons[(i + 1) % this.weapons.length];
    return this.weapon;
  }

  springBounce() {
    this.body.setVelocityY(-SPRING_V);
    this.jumpStart = this.scene.time.now;
    this.jumpCut = false;
    this.boosted = true;
    this.lastGrounded = -1000;
    this.jumpBufferedAt = -1000;
  }

  /** Instant jump (v78): launch fires on the press, exactly like v76.
   *  The v77 0.18s pre-launch wind-up is gone (Angelo: the jump felt too
   *  slow). jumpStart = time, so the crouch frames still flash for the
   *  first 75ms after launch, as they did in v76. */
  private launchJump(time: number): void {
    const body = this.body;
    body.setVelocityY(-JUMP_V);
    this.jumpStart = time;
    this.motion.jump(time);
    this.jumpBufferedAt = -1000;
    this.lastGrounded = -1000;
    Audio.sfx("jump");
    if (this.scene.info.chapter === 9) Barks.play(this.scene, ["bark_sq_bounce", "angely_bark_02"], 0.12);
    else Barks.play(this.scene, ["angely_bark_02"], 0.1);
    this.scene.fx("fx_dust", "puff", this.x, body.bottom, 0.2);
    this.scene.vfx.jumpPoof(this.x, body.bottom);
  }

  bounds() {
    return new Phaser.Geom.Rectangle(this.body.x, this.body.y, this.body.width, this.body.height);
  }

  /** PRUEBA ch11: the ladder Angely overlaps, if any. */
  private ladderAt(): LadderDef | undefined {
    return this.ladders.find(
      (l) => Math.abs(this.x - l.x) < 36 && this.body.bottom >= l.yTop - 30 && this.body.top <= l.yBottom + 30,
    );
  }

  /** PRUEBA ch11: leave the ladder, gravity back on. */
  private exitZipline(release=false) {
    const z=this.zipDef; this.ziplining=false; this.zipDef=undefined; this.ziplinePoint=null;
    this.body.setAllowGravity(true); this.zipNoGrabUntil=this.scene.time.now+700;
    if (z) { const dx=z.x1-z.x0, dy=z.y1-z.y0, len=Math.hypot(dx,dy)||1;
      this.body.setVelocity((dx/len)*Math.max(this.zipSpeed,420), release?-620:(dy/len)*this.zipSpeed); }
    if (release) { this.jumpStart=this.scene.time.now; this.jumpCut=false; Audio.sfx("jump"); }
  }
  /** Rail y at x on a cart track (null past the end). */
  static railY(def: MinecartDef, x: number): number | null {
    const pts = def.points;
    if (x < pts[0].x || x > pts[pts.length - 1].x) return null;
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i], b = pts[i + 1];
      if (x >= a.x && x <= b.x) return a.y + (b.y - a.y) * ((x - a.x) / (b.x - a.x || 1));
    }
    return pts[pts.length - 1].y;
  }
  private exitCart(vx: number, vy: number) {
    this.carting = false; this.cartDef = undefined; this.cartAir = false;
    this.cartReadyAt = this.scene.time.now + 900;
    this.body.setAllowGravity(true); this.body.setVelocity(vx, vy);
  }
  private exitClimb() {
    this.climbing = false;
    this.climbLadder = undefined;
    this.body.setAllowGravity(true);
  }

  private setAnim(sheet: SpriteKey, anim: string, restart = false) {
    if (sheet !== this.sheet) {
      this.sheet = sheet;
      this.sprite.setScale(this.scales[sheet]);
      applyOrigin(this.sprite, sheet);
    }
    this.sprite.play(`${sheet}:${anim}`, !restart);
  }

  update(time: number, delta: number, input: FrameInput) {
    const dt = Math.min(delta, 50) / 1000;
    const body = this.body;
    const grounded = this.grounded;
    if (grounded) {
      this.lastGrounded = time;
      this.jumpCut = false;
      if (!this.wasGrounded && body.velocity.y >= 0) {
        this.motion.land(time);
        if (this.pounding) {
          this.pounding = false;
          body.setMaxVelocity(800, MAX_FALL);
          this.landStart = time;
          this.landUntil = time + 320;
          this.scene.groundPoundImpact(this.x, body.bottom);
        }
        // v78: only the new v77 soft dust (landDust) — the old fx_dust puff
        // is gone, so landing shows 9 soft puffs + 4 specks, nothing else.
        this.scene.vfx.landDust(this.x, body.bottom);
        // Big drops (not ordinary jumps, which land near ~840) get a small
        // camera kick. Guarded off during cutscenes.
        if (this.lastFallSpeed > 1100 && !this.scene.cutscene) this.scene.cameraKick("landing");
        if (this.lastFallSpeed > 380 && this.state === "normal") {
          this.landStart = time;
          this.landUntil = time + 210;
        }
      }
    }
    this.wasGrounded = grounded;
    if (!grounded) this.lastFallSpeed = body.velocity.y;

    if (this.state === "dead" || this.state === "celebrate" || this.state === "frozen" || this.state === "pickup") {
      body.setVelocityX(this.state === "dead" ? body.velocity.x * 0.92 : 0);
      this.sync(time);
      return;
    }

    if (this.state === "hurt" && time > this.stateUntil) this.state = "normal";
    // Item 30 (2026-12-03): a frame hitch can run the attack clock (hammer
    // 850ms) past the smash anim's release frame (12/24) — the strike then
    // never fires and the swing whiffs. On expiry, run attackUpdate once so
    // a strike already past its windup still lands; it no-ops while still
    // in windup, once already fired, or during the special (shotFired
    // preset true). Sword only fires inside its strike window.
    if (this.state === "attack" && time > this.stateUntil) {
      this.attackUpdate(time);
      this.state = "normal";
    }

    // --- F13 ground pound (Angelo 2026-12-23): air + DOWN = straight slam.
    // Before zipline/ladder grabs so DOWN cannot snap her onto either.
    if (!grounded && this.state === "normal" && !this.swim && !this.climbing && !this.ziplining && !this.bubbling && input.downHeld && body.velocity.y > -350) {
      if (!this.pounding) { this.pounding = true; Audio.sfx("jump"); }
      body.setMaxVelocity(800, 1500);
      body.setVelocity(0, 1500);
      body.setGravityY(0);
      this.pickAnim(time, dt, 0);
      this.sync(time);
      return;
    }
    if (this.pounding && grounded) this.pounding = false;

    // --- F21 bubble lift (Angelo approved 2026-12-27, pilot 13-1) ---
    if (this.bubbling && this.bubbleVent && this.bubblePoint) {
      const v = this.bubbleVent;
      const pop = (vy: number) => {
        this.bubbling = false; this.bubbleVent = undefined;
        const px = this.bubblePoint!.x, py = this.bubblePoint!.y;
        this.bubblePoint = null; this.bubbleReadyAt = time + 3000;
        body.setAllowGravity(true);
        body.setVelocity(input.axis * 280, vy);
        this.jumpStart = time; this.jumpCut = false;
        Audio.sfx("spring");
        this.scene.fx("fx_spark", "hit", px, py, 0.5, 0x9fe6ff);
        this.sync(time);
      };
      if (input.jumpPressed) { pop(-780); return; }
      this.bubblePoint.y -= 155 * dt;
      this.bubblePoint.x = Phaser.Math.Clamp(this.bubblePoint.x + input.axis * 175 * dt, v.x - 280, v.x + 420);
      if (input.axis !== 0) this.facing = input.axis > 0 ? 1 : -1;
      // Coral pops it: fall to the ground, no heart loss (proposal rule).
      if (Math.abs(this.bubblePoint.x - v.coralX) < 78 && this.bubblePoint.y > v.y - 150) { pop(-120); return; }
      if (this.bubblePoint.y <= v.topY) { pop(-460); return; }
      body.x = this.bubblePoint.x - body.width / 2;
      body.y = this.bubblePoint.y - body.height / 2;
      body.setVelocity(input.axis * 175, -155);
      this.setAnim("angely", "idle");
      if (Math.random() < 0.3) this.scene.fx("fx_spark", "hit", this.bubblePoint.x, this.bubblePoint.y + 62, 0.12, 0x9fe6ff);
      this.sync(time); return;
    } else if (this.state === "normal" && !this.swim && !this.climbing && !this.ziplining && !input.jumpPressed && time >= this.bubbleReadyAt) {
      for (const v of this.bubbleVents) {
        if (Math.hypot(this.x - v.x, body.center.y - (v.y - 72)) < 82) {
          this.bubbling = true; this.bubbleVent = v;
          this.bubblePoint = { x: v.x, y: v.y - 72 };
          body.setAllowGravity(false); body.setVelocity(0, -155);
          Audio.sfx("swim");
          this.scene.toast("Bubble lift! Steer, JUMP pops it");
          break;
        }
      }
      if (this.bubbling) { this.sync(time); return; }
    }

    // --- F27 minecart (Angelo 2026-12-30, chapter 19 completo asi) ---
    if (this.carting && this.cartDef && this.cartPoint) {
      const def = this.cartDef, pt = this.cartPoint;
      const endX = def.points[def.points.length - 1].x;
      if (input.jumpPressed && !this.cartAir) {
        this.cartAir = true; this.cartVy = -840; Audio.sfx("jump");
        this.scene.fx("fx_spark", "hit", pt.x, pt.y, 0.35, 0xffd94d);
      }
      if (this.cartAir) {
        this.cartVy += 1900 * dt;
        pt.x += this.cartSpeed * dt; pt.y += this.cartVy * dt;
        const ry = Player.railY(def, pt.x);
        const inGap = def.gaps.some((gp) => pt.x > gp.x0 && pt.x < gp.x1);
        if (ry !== null && !inGap && this.cartVy > 0 && pt.y >= ry) {
          pt.y = ry; this.cartAir = false; Audio.sfx("tok");
          this.scene.fx("fx_dust", "puff", pt.x, pt.y, 0.25);
        } else if (pt.y >= 500) { // missed: safe floor, no heart loss
          pt.y = 500; this.exitCart(this.cartSpeed * 0.4, -260);
          this.scene.toast("Missed the rail! The cart rolls back");
          this.sync(time); return;
        }
      } else {
        const y0 = Player.railY(def, pt.x) ?? pt.y;
        const y1 = Player.railY(def, Math.min(pt.x + 60, endX)) ?? y0;
        const slope = (y1 - y0) / 60; // + = downhill
        this.cartSpeed = Phaser.Math.Clamp(this.cartSpeed + slope * 1500 * dt + 60 * dt, 300, 820);
        pt.x += this.cartSpeed * dt;
        const inGap = def.gaps.some((gp) => pt.x > gp.x0 + 10 && pt.x < gp.x1 - 10);
        if (inGap) { this.cartAir = true; this.cartVy = 60; } // rolled off missing rail
        else pt.y = Player.railY(def, pt.x) ?? pt.y;
        if (Math.random() < 0.4) this.scene.fx("fx_spark", "hit", pt.x - 34, pt.y + 4, 0.12, 0xffc46b);
      }
      if (pt.x >= endX - 6 && !this.cartAir) {
        pt.x = endX; pt.y = def.points[def.points.length - 1].y;
        this.exitCart(340, -420); Audio.sfx("spring");
        this.sync(time); return;
      }
      body.x = pt.x - body.width / 2;
      body.y = pt.y - 26 - body.height;
      body.setVelocity(this.cartSpeed, this.cartAir ? this.cartVy : 0);
      this.facing = 1;
      this.setAnim("angely", this.cartAir ? "jump" : "idle");
      this.sync(time); return;
    } else if (this.state === "normal" && !this.swim && !this.climbing && !this.ziplining && !this.bubbling && grounded && time >= this.cartReadyAt) {
      for (const def of this.minecarts) {
        const s = def.points[0];
        if (Math.abs(this.x - s.x) < 64 && Math.abs(body.bottom - (s.y + 90)) < 130) {
          this.carting = true; this.cartDef = def; this.cartAir = false;
          this.cartPoint = { x: s.x, y: s.y }; this.cartSpeed = 340;
          body.setAllowGravity(false); Audio.sfx("tok");
          this.scene.toast("Minecart! JUMP jumps the cart over gaps");
          break;
        }
      }
      if (this.carting) { this.sync(time); return; }
    }

    // --- F7 zipline ---
    if (this.ziplining && this.zipDef) {
      const z=this.zipDef, dx=z.x1-z.x0, dy=z.y1-z.y0, len=Math.hypot(dx,dy)||1;
      if (input.jumpPressed) { this.exitZipline(true); this.sync(time); return; }
      else {
        this.zipSpeed=Math.min(760,this.zipSpeed+620*dt);
        this.zipT += (this.zipSpeed*dt)/len;
        if (this.zipT>=1) { this.zipT=1; const px=z.x1, py=z.y1; body.x=px-body.width/2; body.y=py+18; this.exitZipline(false); }
        else { const px=z.x0+dx*this.zipT, py=z.y0+dy*this.zipT; this.ziplinePoint={x:px,y:py};
          body.x=px-body.width/2; body.y=py+18; body.setVelocity((dx/len)*this.zipSpeed,(dy/len)*this.zipSpeed);
          this.facing=dx>=0?1:-1; this.setAnim("angely_climb","climb"); this.sprite.anims.pause();
          if (Math.random()<0.35) this.scene.fx("fx_spark","hit",px,py,0.12,0xffd94d);
          this.sync(time); return; }
      }
    } else if (this.state==="normal" && !this.swim && !grounded && time>this.zipNoGrabUntil) {
      for (const z of this.ziplines) {
        const dx=z.x1-z.x0, dy=z.y1-z.y0, len2=dx*dx+dy*dy||1;
        const t=Math.max(0,Math.min(1,((this.x-z.x0)*dx+((body.top+18)-z.y0)*dy)/len2));
        const px=z.x0+dx*t, py=z.y0+dy*t;
        if (t>0.02 && t<0.98 && Math.hypot(this.x-px,(body.top+18)-py)<46 && body.velocity.y>-250) {
          this.ziplining=true; this.zipDef=z; this.zipT=t; this.zipSpeed=Math.max(360,Math.abs(body.velocity.x));
          this.ziplinePoint={x:px,y:py}; body.setAllowGravity(false); Audio.sfx("spring"); break;
        }
      }
      if (this.ziplining) { this.sync(time); return; }
    }

    // --- Ladder (PRUEBA ch11) ---
    // Climbing: gravity off, up/down moves her along the ladder, JUMP lets
    // go (the jump buffer below then fires the jump). Entering needs overlap
    // + up/down held; rising fast past a ladder does NOT grab it, so a jump
    // held on touch doesn't snap her onto a ladder mid-leap.
    if (this.climbing) {
      const lad = this.climbLadder!;
      if (input.jumpPressed) {
        this.exitClimb();
      } else if (!input.upHeld && !input.downHeld && Math.abs(input.axis) > 0.6) {
        // Angelo 2026-12-31: soltar a mitad de escalera se leia frozen
        // (vy=0, gravedad off, eje ignorado). Eje fuerte = salir de lado.
        this.exitClimb();
        body.setVelocityX(input.axis * 220);
      } else {
        let vy = input.upHeld ? -CLIMB_SPEED : input.downHeld ? CLIMB_SPEED : 0;
        // PRUEBA ch11 fix (2026-11-14, phone bug 2): releasing UP just below
        // the top froze her there forever — climbing=true, climb anim paused
        // on the back-view frame, feet on the platform face — because both
        // exits needed her moving (vy<0 / vy>0). If she stopped within a
        // short step of either end, finish the climb for her so the normal
        // top/bottom exit fires. A mid-ladder stop still holds the pose.
        if (vy === 0 && body.bottom <= lad.yTop + CLIMB_FINISH) vy = -CLIMB_SPEED;
        else if (vy === 0 && body.bottom >= lad.yBottom - CLIMB_FINISH) vy = CLIMB_SPEED;
        body.setVelocityX(0);
        body.setVelocityY(vy);
        body.x = lad.x - body.width / 2;
        if (vy < 0 && body.bottom <= lad.yTop + 6) {
          // Reached the top: stand on the floor / one-way platform above,
          // crouch to get up (climb strip frame 8), then idle. The crouch
          // holds 1200ms so the beat reads — at 450ms it flashed by.
          body.y = lad.yTop - body.height;
          body.setVelocity(0, 0);
          this.exitClimb();
          // v96: no re-grab of this ladder upward for 1500ms — holding UP
          // must not re-fire the top exit and reset the crouch timer.
          this.climbNoGrabLadder = lad;
          this.climbNoGrabUp = true;
          this.climbNoGrabUntil = time + 1500;
          this.setAnim("angely_climb", "crouch");
          this.climbCrouchUntil = time + 450; // Angelo 2026-12-31: 1200ms se leia frozen arriba
          this.sync(time);
          return;
        }
        if (vy > 0 && body.bottom >= lad.yBottom) {
          body.y = lad.yBottom - body.height;
          body.setVelocity(0, 0);
          this.exitClimb();
          // v96: same grace downward, so holding DOWN cannot re-fire the
          // bottom exit in a loop either.
          this.climbNoGrabLadder = lad;
          this.climbNoGrabUp = false;
          this.climbNoGrabUntil = time + 1500;
          this.setAnim("angely", "idle");
          this.sync(time);
          return;
        }
        // Real climb anim (angely_climb sheet, 8f @ 10fps). Hold the pose
        // when she stops mid-ladder instead of climbing in place.
        this.setAnim("angely_climb", "climb");
        if (vy !== 0) this.sprite.anims.resume();
        else this.sprite.anims.pause();
        this.sync(time);
        return;
      }
    } else if (this.state === "normal" && !this.swim) {
      const lad = this.ladderAt();
      // v96: no-re-grab grace after an exit (see field comment). While the
      // window is open and the held direction matches the exit direction,
      // the exited ladder cannot be grabbed again — so a top exit's
      // 1200ms crouch can never be reset by an immediate re-grab.
      const noGrab =
        !!lad &&
        lad === this.climbNoGrabLadder &&
        time < this.climbNoGrabUntil &&
        (this.climbNoGrabUp ? input.upHeld : input.downHeld);
      if (lad && !noGrab && (input.upHeld || input.downHeld) && body.velocity.y > -100) {
        const atTop = this.grounded && body.bottom <= lad.yTop + 8;
        const atBottom = this.grounded && body.bottom >= lad.yBottom - 8;
        const blocked = (atTop && input.upHeld && !input.downHeld) || (atBottom && input.downHeld && !input.upHeld);
        if (!blocked) {
          this.climbing = true;
          this.climbLadder = lad;
          body.setAllowGravity(false);
          body.setVelocity(0, 0);
          body.x = lad.x - body.width / 2;
          this.setAnim("angely", "idle");
          this.sync(time);
          return;
        }
      }
    }

    if (input.jumpPressed) this.jumpBufferedAt = time;
    if (input.attackPressed) this.attackBufferedAt = time;
    // Chained attack: a press made during the last 150ms of an attack
    // starts the next one the moment the state frees (presses made earlier
    // already expired, so this never double-fires with the live check).
    if (!input.attackPressed && this.state === "normal" && this.weapon && time - this.attackBufferedAt < 150) {
      this.attackBufferedAt = -1000;
      this.startAttack(time);
    }

    if (this.state !== "hurt") {
      let speed = this.swim ? SWIM_SPEED : SPEED;
      if (this.state === "attack" && !this.airAttack) speed *= this.attackWeapon === "hammer" ? 0.1 : 0.25;
      if (this.pushing) speed = PUSH_SPEED;
      // v97 ladder-top drift fix: freeze horizontal input while standing up
      // from the ladder-top crouch — the crouch only holds the pose,
      // physics keeps running, so a held UP with a sideways thumb tilt
      // used to walk her off the ledge mid-crouch.
      const axis = time < this.climbCrouchUntil ? 0 : input.axis;
      const target = axis * speed + (time < this.recoilUntil ? this.recoilVx : 0) + (time < this.dashUntil ? this.dashVx : 0);
      const vx = body.velocity.x;
      const braking = target === 0 || Math.sign(target) !== Math.sign(vx);
      const accel = !grounded ? AIR_ACCEL : braking ? GROUND_DECEL * this.grip : GROUND_ACCEL * Math.max(0.45, this.grip);
      const step = accel * dt;
      body.setVelocityX(Math.abs(target - vx) <= step ? target : vx + Math.sign(target - vx) * step);
      // Braking to a full stop: one settle squash, then the idle breathing
      // takes over. Armed while fast, fires once when speed drops under 10.
      if (Math.abs(body.velocity.x) > 150) this.stopArmed = true;
      else if (grounded && Math.abs(body.velocity.x) < 10 && this.stopArmed) {
        this.motion.stop(time);
        this.stopArmed = false;
      }
      if (axis !== 0 && this.state !== "attack") this.facing = axis > 0 ? 1 : -1;

      if (this.swim) {
        this.swimUpdate(time, input.jumpHeld);
        if (input.attackPressed && this.weapon && this.state === "normal") this.startAttack(time);
        if (this.state === "attack") this.attackUpdate(time);
        this.pickAnim(time, dt, input.axis);
        this.sync(time);
        return;
      }
      const canJump = time - this.lastGrounded < COYOTE_MS;
      // Fase 2 wall-jump: airborne against a wall + JUMP = kick off it.
      // Never from the ground (normal jump owns that), never while climbing
      // (ladder branch returns earlier), small cooldown so one press = one kick.
      const wallDir = body.blocked.left ? 1 : body.blocked.right ? -1 : 0;
      if (this.scene.info.chapter === 13 && !grounded && !canJump && wallDir !== 0 && time - this.jumpBufferedAt < BUFFER_MS && time > this.wallJumpUntil && this.state === "normal") {
        this.wallJumpUntil = time + 280;
        this.jumpBufferedAt = -1000;
        this.recoilVx = wallDir * 330;
        this.recoilUntil = time + 230;
        this.facing = wallDir as 1 | -1;
        body.setVelocityY(-780);
        this.jumpStart = time;
        this.jumpCut = false;
        this.motion.jump(time);
        Audio.sfx("jump");
        this.scene.fx("fx_dust", "puff", this.x - wallDir * 24, body.center.y, 0.18);
      } else if (time - this.jumpBufferedAt < BUFFER_MS && canJump) {
        // Instant jump (v78, like v76): launch on the press, no wind-up.
        this.launchJump(time);
      }
      if (body.velocity.y >= 0) this.boosted = false;
      if (this.boosted) body.setGravityY(0);
      else if (body.velocity.y < 0 && (!input.jumpHeld || this.jumpCut)) body.setGravityY(LOW_JUMP_GRAVITY);
      else if (body.velocity.y > 0 && !grounded) body.setGravityY(FALL_GRAVITY);
      else body.setGravityY(0);

      if (input.attackPressed && this.weapon && this.state === "normal") this.startAttack(time);
    }

    if (this.state === "attack") this.attackUpdate(time);

    this.pickAnim(time, dt, input.axis);
    this.sync(time);
  }

  /** Each JUMP press is a stroke upward; holding JUMP slows sinking. */
  private swimUpdate(time: number, held: boolean) {
    const body = this.body;
    if (time - this.jumpBufferedAt < BUFFER_MS && time - this.lastStroke > 200) {
      this.jumpBufferedAt = -1000;
      this.lastStroke = time;
      body.setVelocityY(Math.min(body.velocity.y, 0) - SWIM_STROKE);
      if (body.velocity.y < -SWIM_STROKE * 1.3) body.setVelocityY(-SWIM_STROKE * 1.3);
      Audio.sfx("swim");
      this.breathe(Phaser.Math.Between(3, 5));
      this.nextBreath = time + 1800;
    }
    if (time > this.nextBreath) {
      this.breathe(Phaser.Math.Between(1, 2));
      this.nextBreath = time + Phaser.Math.Between(1500, 2300);
    }
    if (Math.abs(body.velocity.x) > 150 && time > this.nextTrail) {
      this.nextTrail = time + 260;
      this.bubbles.emitParticleAt(this.x - this.facing * 30, body.center.y + 18, 1);
    }
    // World gravity is 1900; underwater Angely only feels a little of it.
    body.setGravityY(held && body.velocity.y > 0 ? -1820 : -1900 + SWIM_GRAVITY);
    if (body.velocity.y > SWIM_MAX_FALL) body.setVelocityY(SWIM_MAX_FALL);
  }

  /** Bubbles escaping from Angely's mouth. */
  private breathe(n: number) {
    const horizontal = this.sheet === "angely_swim" && this.sprite.anims.currentAnim?.key === "angely_swim:swim";
    const mx = this.x + this.facing * (horizontal ? 44 : 14);
    const my = horizontal ? this.body.center.y - 14 : this.body.top + 20;
    for (let i = 0; i < n; i++) this.scene.time.delayedCall(i * 70, () => this.bubbles.emitParticleAt(mx + Phaser.Math.Between(-3, 3), my, 1));
  }

  /** Timing config for the running attack (air sword has its own row). */
  private attackTiming(): AttackTiming {
    if (this.attackWeapon === "sword" && this.airAttack) return ATTACK_TIMING.sword_air;
    return ATTACK_TIMING[this.attackWeapon];
  }

  /** Anim-local frame of the running attack (0 = first frame). Progress
   *  based, so it stays correct under timeScale modulation. */
  private attackLocalFrame(): number {
    const anim = this.sprite.anims.currentAnim;
    if (!anim) return 0;
    const n = anim.frames.length;
    return Math.min(n - 1, Math.floor(this.sprite.anims.getProgress() * n));
  }

  private attackUpdate(_time: number) {
    const body = this.body;
    const cfg = this.attackTiming();
    const local = this.attackLocalFrame();
    // Phase timing: slow the wind-up so it reads, snap the strike, let the
    // recovery show briefly. pickAnim resets timeScale to 1 when the state
    // frees, so nothing here can leak into idle or walk.
    const phase = local <= cfg.windupEnd ? "windup" : local <= cfg.strikeEnd ? "strike" : "recovery";
    this.sprite.anims.timeScale = phase === "windup" ? cfg.windupScale : phase === "strike" ? cfg.strikeScale : cfg.recoveryScale;
    this.attackScale =
      phase === "windup" ? { sx: 1.05, sy: 0.94 } : phase === "strike" ? { sx: 0.97, sy: 1.05 } : { sx: 1.02, sy: 0.98 };
    if (this.attackWeapon === "ray") {
      if (!this.shotFired && local >= (cfg.release ?? 0)) {
        this.shotFired = true;
        this.scene.shootRay(this.x + this.facing * 48, body.top + body.height * 0.38, this.facing);
      }
      return;
    }
    if (this.attackWeapon === "wand") {
      if (!this.shotFired && local >= (cfg.release ?? 0)) {
        this.shotFired = true;
        this.scene.castStars(this.x + this.facing * 50, body.top + body.height * 0.25, this.facing);
      }
      return;
    }
    if (this.attackWeapon === "bow") {
      if (!this.shotFired && local >= (cfg.release ?? 0)) {
        this.shotFired = true;
        this.scene.shootArrow(this.x + this.facing * 46, body.top + body.height * 0.36, this.facing);
      }
      return;
    }
    if (this.attackWeapon === "hammer") {
      if (!this.shotFired && local >= (cfg.release ?? 0)) {
        this.shotFired = true;
        const reach = 160;
        const r = new Phaser.Geom.Rectangle(this.facing > 0 ? this.x - 30 : this.x - reach, body.top - 30, reach + 30, body.height + 50);
        this.scene.hammerHit(r, this.attackHits, this.x + this.facing * 90, body.bottom, this.grounded);
      }
      return;
    }
    // Sword: the hitbox lives only while the blade is visibly swinging
    // (strike frames), never during the raise. This also gates projectile
    // deflection (swordHit) to the same window.
    if (local > cfg.windupEnd && local <= cfg.strikeEnd) {
      const reach = this.airAttack ? 120 : 130;
      const r = new Phaser.Geom.Rectangle(
        this.facing > 0 ? this.x - 20 : this.x - reach,
        body.top - (this.airAttack ? 40 : 30),
        reach + 20,
        body.height + (this.airAttack ? 80 : 40),
      );
      this.scene.swordHit(r, this.attackHits);
    }
  }

  private startAttack(time: number) {
    const w = this.weapon!;
    this.state = "attack";
    this.attackWeapon = w;
    this.attackHits.clear();
    this.shotFired = false;
    this.airAttack = !this.grounded;
    // State length comes from the timing table (covers the modulated anim).
    // attackWeapon is set before this block, so attackTiming() resolves.
    if (w === "ray") {
      this.stateUntil = time + ATTACK_TIMING.ray.stateMs;
      this.setAnim("angely_ray", "shoot", true);
      Audio.sfx("ray");
    } else if (w === "wand") {
      this.stateUntil = time + ATTACK_TIMING.wand.stateMs;
      this.setAnim("angely_wand", "cast", true);
      Audio.sfx("wand_charge");
    } else if (w === "bow") {
      this.stateUntil = time + ATTACK_TIMING.bow.stateMs;
      this.setAnim("angely_bow", "shoot", true);
    } else if (w === "hammer") {
      this.stateUntil = time + ATTACK_TIMING.hammer.stateMs;
      this.setAnim("angely_hammer", "smash", true);
      Audio.sfx("hammer_swing");
      Barks.play(this.scene, ["angely_bark_09"], 0.22);
    } else {
      this.stateUntil = time + (this.airAttack ? ATTACK_TIMING.sword_air.stateMs : ATTACK_TIMING.sword.stateMs);
      this.setAnim("angely_sword", this.airAttack ? "jump_attack" : "slash", true);
      Audio.sfx("sword_swing");
      Barks.play(this.scene, ["angely_bark_09"], 0.22);
    }
  }

  /** SPECIAL (v69, Angelo 2026-11-07): raise the Star Wand and hold it
   *  overhead for `ms` — the player HERSELF performs the raise, so she
   *  renders exactly once and stays visible through the whole special.
   *  Reuses the attack state machine (pickAnim keeps the cast anim, speed
   *  plants to 0.25x) but shotFired is preset so the wand's castStars
   *  projectile NEVER fires — the special's stars come from the scene.
   *  The cast anim (18f @29fps) finishes in ~620ms; the sprite then
   *  holds its last frame (arms up) until stateUntil frees the state. */
  playSpecialRaise(time: number, ms: number) {
    if (!this.alive || this.state === "dead") return;
    this.state = "attack";
    this.attackWeapon = "wand";
    this.attackHits.clear();
    this.shotFired = true;
    this.airAttack = false;
    this.stateUntil = time + ms;
    this.setAnim("angely_wand", "cast", true);
  }

  private pickAnim(time: number, dt: number, axis: number) {
    this.sprite.anims.timeScale = 1;
    if (this.state === "attack" || this.state === "catch") return;
    const sword = this.hasSword;
    if (this.swim) {
      const vx = Math.abs(this.body.velocity.x);
      if (this.state === "hurt") this.setAnim("angely_swim", "hurt");
      else if (time - this.lastStroke < 360 && vx < 140) this.setAnim("angely_swim", "up");
      else if (vx > 60) {
        this.setAnim("angely_swim", "swim");
        this.sprite.anims.timeScale = Phaser.Math.Clamp(vx / 200, 0.7, 1.3);
      } else this.setAnim("angely_swim", "float");
      return;
    }
    if (this.state === "hurt") {
      this.setAnim(sword ? "angely_sword" : "angely", "hurt");
      return;
    }
    // PRUEBA ch11: hold the climb-top crouch briefly after reaching a
    // ladder top (physics keeps running; only the pose is held).
    if (time < this.climbCrouchUntil) {
      this.setAnim("angely_climb", "crouch");
      return;
    }
    const body = this.body;
    if (!this.grounded) {
      // Jump set of 9 phases (ChatGPT sheet, Angelo-approved GIF 2026-10-23).
      // The pose is picked by vertical speed as a fraction of the jump
      // impulse; physics owns the arc, the sheet owns the pose. The crouch
      // shows only in the first 75 ms after a real jump/spring launch.
      const f = body.velocity.y / JUMP_V;
      let anim: string;
      if (body.velocity.y < -40 && time - this.jumpStart < 75) anim = "crouch";
      else if (f < -0.55) anim = "takeoff";
      else if (f < -0.28) anim = "rise";
      else if (f < -0.1) anim = "midrise";
      else if (f <= 0.12) anim = "apex";
      else if (f <= 0.45) anim = "earlyfall";
      else anim = "fall";
      this.setAnim("angely", anim);
      return;
    }
    if (this.pushing && axis !== 0) {
      this.setAnim("angely", "push");
      return;
    }
    if (time < this.landUntil && Math.abs(body.velocity.x) < 200) {
      // Landing: contact crouch first, then the recovery rise.
      this.setAnim("angely", time - this.landStart < 90 ? "land" : "recover");
      return;
    }
    const speed = Math.abs(body.velocity.x);
    // start/stop transition anims removed at Angelo's direction (2026-10-22).
    // v91 (Angelo 2026-11-15, Blend Tree sample 3 "Me gusta"): smooth the
    // walk/run rate — lerp the rate toward its target instead of snapping
    // it, with hysteresis at the walk<->run switch (enter run above 225,
    // drop back to walk only below 205). Single sprite only: the crossfade
    // (two overlapping sprites) read as a double body and was rejected.
    // The rate lives in locoTimeScale because pickAnim resets the sprite's
    // timeScale to 1 at the top of every call; idle target is 1.0, never
    // the walk clamp floor (that was a cosmetic bug in the demo).
    const runThreshold = this.locoAnim === "run" ? 205 : 225;
    let target = 1;
    if (speed > runThreshold) {
      this.locoAnim = "run";
      this.setAnim("angely", "run");
      target = Phaser.Math.Clamp(speed / RUN_ANIM_SPEED, 0.7, 1.3);
    } else if (speed > 15) {
      this.locoAnim = "walk";
      this.setAnim("angely", "walk");
      target = Phaser.Math.Clamp(speed / WALK_ANIM_SPEED, 0.6, 1.4);
    } else {
      this.locoAnim = "idle";
      this.setAnim(sword ? "angely_sword" : "angely", "idle");
    }
    this.locoTimeScale += (target - this.locoTimeScale) * Math.min(1, 8 * dt);
    this.sprite.anims.timeScale = this.locoTimeScale;
  }

  stompBounce(jumpHeld: boolean) {
    this.body.setVelocityY(-(jumpHeld ? JUMP_V * 0.95 : STOMP_BOUNCE));
    this.jumpStart = this.scene.time.now;
    this.jumpCut = !jumpHeld;
    this.lastGrounded = -1000;
  }

  /** Damage from enemies, projectiles and hazards. Returns true if a heart was lost.
   *  `pool` lets the caller pick a context bark (e.g. squishy attack) over the default hurt pool. */
  hurt(fromX: number, pool?: SfxName[]): boolean {
    if (!this.alive || this.invulnerable || this.state === "celebrate" || this.state === "pickup") return false;
    if (this.climbing) this.exitClimb(); if (this.ziplining) this.exitZipline(); if (this.carting) this.exitCart(0,0);
    this.hearts = Math.max(0, this.hearts - 1);
    this.scene.onHeartsChanged(this.hearts);
    Audio.sfx("player_hurt");
    Barks.play(this.scene, pool ?? ["angely_bark_04", "angely_bark_06"], 0.85, true);
    this.scene.cameras.main.shake(160, 0.008);
    this.scene.vfx.hurtFlash();
    this.scene.impactFrame();
    this.invulnUntil = this.scene.time.now + INVULN_MS;
    if (this.hearts <= 0) {
      this.die();
      return true;
    }
    const away = this.x < fromX ? -1 : 1;
    this.body.setVelocity(away * 140, -160);
    this.state = "hurt";
    this.stateUntil = this.scene.time.now + 360;
    this.sprite.setTint(0xffffff).setTintMode(Phaser.TintModes.FILL);
    this.scene.time.delayedCall(70, () => this.sprite.setTint(0xff9090));
    this.scene.time.delayedCall(260, () => this.sprite.clearTint());
    return true;
  }

  heal(): boolean {
    if (this.hearts >= MAX_HEARTS || !this.alive) return false;
    this.hearts++;
    this.scene.onHeartsChanged(this.hearts);
    return true;
  }

  /** Pit or lava: lose one heart and return to the checkpoint. A Star Shield skips the heart. */
  fall(respawnX: number, respawnY: number) {
    if (!this.alive) return;
    if (this.climbing) this.exitClimb(); if (this.ziplining) this.exitZipline(); if (this.carting) this.exitCart(0,0);
    if (this.shielded) {
      this.body.reset(respawnX, respawnY);
      this.body.setVelocity(0, 0);
      this.state = "normal";
      return;
    }
    Audio.sfx("fall");
    Barks.play(this.scene, ["bark_rx_fall"], 1, true);
    this.hearts = Math.max(0, this.hearts - 1);
    this.scene.onHeartsChanged(this.hearts);
    if (this.hearts <= 0) {
      this.state = "dead";
      this.body.setVelocity(0, 0);
      this.body.setAllowGravity(false);
      this.sprite.setVisible(false);
      this.shadow.setVisible(false);
      this.scene.onPlayerDefeated(false);
      return;
    }
    this.body.reset(respawnX, respawnY);
    this.state = "normal";
    this.invulnUntil = this.scene.time.now + 1300;
    this.scene.cameras.main.flash(250, 255, 255, 255);
  }

  private die() {
    if (this.climbing) this.exitClimb(); if (this.ziplining) this.exitZipline(); if (this.carting) this.exitCart(0,0);
    this.state = "dead";
    Audio.sfx("player_defeat");
    this.body.setVelocity(-this.facing * 120, -260);
    this.setAnim("angely", "defeat", true);
    this.scene.onPlayerDefeated(true);
  }

  /** Pulling the sword from its stone, or a short cheer for floating pickups. */
  playPickup(onDone: () => void, sword = true, kind?: WeaponId) {
    this.state = "pickup";
    this.body.setVelocity(0, this.body.velocity.y);
    if (sword) this.setAnim("angely_sword", "pickup", true);
    else if (kind) this.setAnim("angely_got", `got_${kind}`, true);
    else this.setAnim("angely", "celebrate", true);
    this.scene.time.delayedCall(sword ? 1400 : 1100, () => {
      if (this.state === "pickup") this.state = "normal";
      onDone();
    });
  }

  celebrate() {
    this.state = "celebrate";
    this.body.setVelocity(0, 0);
    this.setAnim("angely", "celebrate", true);
    Barks.play(this.scene, ["angely_bark_11", "angely_bark_08"], 1, true);
  }

  freeze() {
    this.state = "frozen";
    this.body.setVelocity(0, 0);
  }

  unfreeze() {
    if (this.state === "frozen" || this.state === "celebrate") this.state = "normal";
  }

  private sync(time: number) {
    const s = this.sprite;
    s.x = this.x;
    const swimSheet = this.sheet === "angely_swim";
    // Golden run trail when sprinting on ground
    if (this.grounded && Math.abs(this.body.velocity.x) > 225 && this.alive && time - this.lastTrailAt > 90) {
      this.lastTrailAt = time;
      this.scene.vfx.runTrail(this.x - this.facing * 20, this.body.bottom - 30);
    }
    // Quiet walk dust below sprint speed (sprint already has its trail).
    if (this.grounded && Math.abs(this.body.velocity.x) > 60 && Math.abs(this.body.velocity.x) <= 225 && this.alive && time - this.lastWalkDust > 400) {
      this.lastWalkDust = time;
      this.scene.fx("fx_dust", "puff", this.x, this.body.bottom, 0.15);
    }
    // Body motion via the reusable MotionPolish layer (scale ONLY, physics
    // untouched). Formulas identical to the previous inline code; only the
    // home changed, so any character can use it with its own base scale.
    const base = this.scales[this.sheet ?? "angely"];
    const { sx, sy } = this.motion.compute(
      time,
      {
        grounded: this.grounded,
        speedX: Math.abs(this.body.velocity.x),
        velY: this.body.velocity.y,
        x: this.x,
        active: this.state === "normal" && !this.swim,
      },
      this.state === "attack" ? this.attackScale : null,
    );
    s.setScale(base * sx, base * sy);
    s.y = swimSheet ? this.body.bottom - HEIGHT / 2 + 4 : this.body.bottom + 1;
    const tilt = swimSheet && s.anims.currentAnim?.key === "angely_swim:swim" ? Phaser.Math.Clamp(this.body.velocity.y / 900, -0.35, 0.35) * this.facing : 0;
    s.rotation = Phaser.Math.Linear(s.rotation, tilt, 0.2);
    s.setFlipX(this.facing < 0);
    if (this.shielded && this.alive) {
      this.shieldWas = true;
      s.clearTint();
      s.setAlpha(1);
      // Aura v9: real Phaser 4 Filters glow cycles rainbow (1 s cycle,
      // like the approved GIF v8) while 6 small gold stars orbit her in
      // two rings. The glow hugs her silhouette — no sprite copy, no
      // double body. Glow color IS settable per frame
      // (Phaser.Filters.Glow.color setter writes glcolor).
      const hue = (time / 1000) % 1;
      if (this.shieldGlow) {
        this.shieldGlow.color = Phaser.Display.Color.HSVToRGB(hue, 0.9, 1).color;
      }
      const cx = this.x;
      const cy = this.body.bottom - HEIGHT / 2;
      // 3 stars on the horizontal ring (rx 58, ry 15) + 3 on the vertical
      // ring (rx 32, ry 73); depth flips front/back as they orbit, and
      // back stars read smaller and dimmer — same as the approved GIF.
      const t = time / 1000;
      const starScale = scaleForHeight("starshield", SHIELD_STAR_SIZE);
      for (let i = 0; i < 6; i++) {
        const ring = i < 3 ? 0 : 1;
        const j = i % 3;
        const a = 2 * Math.PI * t + (j * 2 * Math.PI) / 3 + (ring ? Math.PI / 3 : 0);
        const rx = ring ? 32 : 58;
        const ry = ring ? 73 : 15;
        const dep = Math.sin(a);
        const tw = 0.75 + 0.25 * Math.sin(2 * Math.PI * (t * 2 + j * 0.33 + (ring ? 0.5 : 0)));
        this.shieldStars[i]
          .setVisible(true)
          .setDepth(dep >= 0 ? 61 : 59)
          .setPosition(cx + Math.cos(a) * rx, cy + Math.sin(a) * ry - 6)
          .setRotation(a)
          .setScale(starScale * (1 + 0.12 * dep) * tw)
          .setAlpha(0.6 + 0.4 * dep);
      }
    } else {
      if (this.shieldWas) {
        this.shieldWas = false;
        s.clearTint();
        // Shield ended: hide the aura. Filters `active=false` cannot hide
        // the glow, so remove it outright (recreated on the next pickup).
        for (const star of this.shieldStars) star.setVisible(false);
        if (this.shieldGlow) {
          s.filters!.internal.remove(this.shieldGlow);
          this.shieldGlow = null;
        }
      }
      s.setAlpha(this.invulnerable && this.alive && Math.floor(time / 70) % 2 ? 0.35 : 1);
    }
    this.prevBottom = this.body.bottom;
    const surface = this.scene.surfaceBelow(this.x, this.body.bottom);
    if (surface === null || !s.visible) {
      this.shadow.setVisible(false);
    } else {
      const k = Phaser.Math.Clamp(1 - (surface - this.body.bottom) / 320, 0.3, 1);
      this.shadow.setVisible(true).setPosition(this.x, surface + 2).setScale(1.05 * k, 0.62 * k).setAlpha(0.42 * k);
    }
  }
}
