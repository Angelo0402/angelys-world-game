import Phaser from "phaser";
import { applyOrigin, scaleForHeight } from "../assets/manifest";
import { PROPS } from "../assets/sprites.gen";
import { Audio } from "../audio/AudioManager";
import { GAME_H, GROUND_Y, type ChapterDef } from "../config";
import { PUSH_SPEED, type Player } from "../entities/Player";
import type { GameScene } from "../scenes/GameScene";
import { backPlatform } from "./backing";
import { BLOCK_H, BLOCK_W, CRATE_SIZE, type LevelDef, type MineDef, type MoverDef, type PlatformDef, type Spot, type TargetDef, type WallDef, type ZiplineDef, type CrystalDoorDef, type BubbleVentDef, type TwinDoorDef, type VineBridgeDef, type DarkZoneDef, type MirrorPuzzleDef, type MinecartDef, type ParadeDef, type CrankBridgeDef } from "./level";

interface Wall {
  def: WallDef;
  body: Phaser.GameObjects.Rectangle;
  parts: Phaser.GameObjects.GameObject[];
  broken: boolean;
  /** Breakable walls announce themselves with a voice bark, once each. */
  barked?: boolean;
  /** Hammer hits landed (breakable walls only). F2: one hit breaks one block
   *  off the top; the wall is gone when `parts` is empty. */
  hits: number;
  /** Pulsing gold glint overlay, alive until the first hit. */
  glint?: Phaser.GameObjects.Graphics;
  glintTween?: Phaser.Tweens.Tween;
  /** v79: per-block crack/shard overlays (non-breakable walls only). Kept
   *  OUT of `parts` — breakOneBlock calls setTexture on the parts left. */
  dressing?: Phaser.GameObjects.Graphics[];
}

/** Breakable-wall block stage textures (baked cracks, approved sprites). */
const WALLBLOCK_STAGE = ["wallblock_intact", "wallblock_cracked", "wallblock_heavy"];
const WALLBLOCK_CHUNKS = 12;

interface Crate {
  rect: Phaser.GameObjects.Rectangle;
  body: Phaser.Physics.Arcade.Body;
  img: Phaser.GameObjects.Image;
  home: Spot;
  lastSfx: number;
  /** Last push-dust burst (own timer — dust runs ~200ms, sfx stays 260ms). */
  lastDust: number;
  /** v79: moving-box dressing — gold glow outline + travel chevrons. */
  boxGlow: Phaser.GameObjects.Graphics;
  boxArrows: Phaser.GameObjects.Graphics;
  boxPhase: number;
  /** Last push direction (1 = right, -1 = left); chevrons point this way. */
  lastPush: 1 | -1;
}

interface Mine {
  def: MineDef;
  img: Phaser.GameObjects.Image;
  zone: Phaser.GameObjects.Rectangle;
}

interface Mover {
  def: MoverDef;
  rect: Phaser.GameObjects.Rectangle;
  body: Phaser.Physics.Arcade.Body;
  img: Phaser.GameObjects.Image;
  surface: number;
}

interface Crumble {
  x: number;
  y: number;
  rect: Phaser.GameObjects.Rectangle;
  body: Phaser.Physics.Arcade.Body;
  img: Phaser.GameObjects.Image;
  state: "solid" | "shaking" | "gone";
  until: number;
}

interface Target {
  def: TargetDef;
  img: Phaser.GameObjects.Image;
  hit: boolean;
  bridge: { rect: Phaser.GameObjects.Rectangle; img: Phaser.GameObjects.Image; y: number }[];
}

interface VineBridge {
  def: VineBridgeDef;
  g: Phaser.GameObjects.Graphics;
  segs: { cx: number; body: Phaser.Physics.Arcade.StaticBody }[];
  state: "idle" | "growing" | "grown";
  growStart: number;
  lastLeaf: number;
}
interface CrankBridge {
  def: CrankBridgeDef;
  g: Phaser.GameObjects.Graphics;
  segs: { cx: number; body: Phaser.Physics.Arcade.StaticBody }[];
  /** 0 = vertical (up), 1 = flat (down). Animated on toggle. */
  k: number; target: number; startK: number; startAt: number; lastHit: number;
}
interface CrystalDoor { def: CrystalDoorDef; body: Phaser.GameObjects.Rectangle; slab: Phaser.GameObjects.Graphics; crystal: Phaser.GameObjects.Graphics; glow: Phaser.GameObjects.Graphics; open: boolean; }
interface PoundFloor { def: Spot; body: Phaser.GameObjects.Rectangle; parts: Phaser.GameObjects.Image[]; outline: Phaser.GameObjects.Graphics; broken: boolean; }
interface Hint {
  x: number;
  y?: number;
  text: string | (() => string);
  shown: boolean;
  when?: () => boolean;
  id?: string;
}

const PLATFORM_ART: Record<PlatformDef["prop"], "plat_l" | "plat_m" | "plat_s"> = {
  plat_log: "plat_l",
  plat_float: "plat_m",
  plat_medium: "plat_m",
  plat_small: "plat_m",
  plat_float_small: "plat_s",
};

type Surface = { x0: number; x1: number; y: number };

/**
 * The level's puzzle pieces: walls, pushable crates, springs, moving platforms,
 * crumbling platforms, star targets that raise bridges and hammer-breakable walls.
 */
export class Mechanics {
  readonly wallGroup: Phaser.Physics.Arcade.StaticGroup;
  readonly crateGroup: Phaser.Physics.Arcade.Group;
  readonly moverGroup: Phaser.Physics.Arcade.Group;
  readonly bridgeGroup: Phaser.Physics.Arcade.StaticGroup;
  readonly crystalGroup: Phaser.Physics.Arcade.StaticGroup;
  /** F23 vine decks: player-only one-way group (enemies never walk the deck). */
  readonly vineGroup: Phaser.Physics.Arcade.StaticGroup;
  private scene: GameScene;
  private chapter: ChapterDef;
  private walls: Wall[] = [];
  private crates: Crate[] = [];
  private springs: { x: number; y: number; sprite: Phaser.GameObjects.Sprite; base: number; last: number }[] = [];
  private mines: Mine[] = [];
  private movers: Mover[] = [];
  private crumbles: Crumble[] = [];
  private targets: Target[] = [];
  private hints: Hint[] = [];
  private ziplines: {def:ZiplineDef; pulley:Phaser.GameObjects.Graphics}[] = [];
  private poundFloors: PoundFloor[] = [];
  private crystalDoors: CrystalDoor[] = [];
  private bubbleVents: { def: BubbleVentDef; g: Phaser.GameObjects.Graphics }[] = [];
  private twinDoors: { def: TwinDoorDef; g: Phaser.GameObjects.Graphics }[] = [];
  private vineBridges: VineBridge[] = [];
  private crankBridges: CrankBridge[] = [];
  private darkZones: DarkZoneDef[] = [];
  private darkOverlays: Phaser.GameObjects.Rectangle[] = [];
  private darkFx?: Phaser.GameObjects.Graphics;
  private darkHalo?: Phaser.GameObjects.Image;
  private darkAlpha = 0;
  private darkToasted = false;
  private minecarts: { def: MinecartDef; g: Phaser.GameObjects.Graphics; cart: Phaser.GameObjects.Graphics }[] = [];
  private mirrorPuzzles: { def: MirrorPuzzleDef; steps: number[]; lit: boolean; g: Phaser.GameObjects.Graphics; lastHit: number }[] = [];
  private twinDoorReadyAt = 0;
  private twinDoorInside = false;
  private twinDoorToasted = false;
  /** True while the yellow crate-push hint toast is on screen (v81). */
  private crateHintVisible = false;
  private swordWarned = false;
  private moverClock = 0;
  /** Landing-on-crate detection. Player has no public landed hook (its
   *  grounded transition — wasGrounded / lastFallSpeed — is private), so
   *  Mechanics tracks the grounded transition + fall speed itself. */
  private prevGrounded = true;
  private prevFallVy = 0;

  constructor(scene: GameScene, level: LevelDef, chapter: ChapterDef) {
    this.scene = scene;
    this.chapter = chapter;
    this.wallGroup = scene.physics.add.staticGroup();
    this.crateGroup = scene.physics.add.group();
    this.moverGroup = scene.physics.add.group({ allowGravity: false, immovable: true });
    this.bridgeGroup = scene.physics.add.staticGroup();
    this.crystalGroup = scene.physics.add.staticGroup();
    this.vineGroup = scene.physics.add.staticGroup();
    ensureTargetTexture(scene);
    ensureUrchinTexture(scene);

    for (const w of level.walls) this.addWall(w);
    for (const c of level.crates) this.addCrate(c);
    for (const s of level.springs) this.addSpring(s);
    for (const m of level.mines) this.addMine(m);
    for (const m of level.movers) this.addMover(m);
    for (const c of level.crumbles) this.addCrumble(c.x, c.y);
    for (const t of level.targets) this.addTarget(t);
    for (const z of level.ziplines) this.addZipline(z);
    for (const f of level.poundFloors) this.addPoundFloor(f);
    for (const c of level.crystalDoors) this.addCrystalDoor(c);
    for (const b of level.bubbleVents) this.addBubbleVent(b);
    for (const d of level.twinDoors) this.addTwinDoor(d);
    for (const v of level.vineBridges) this.addVineBridge(v);
    this.darkZones = level.darkZones;
    if (this.darkZones.length) {
      // F24: screen-space darkness (depth 90, below vignette 97/HUD scene);
      // halo + fireflies draw above it (91) so Angely/path stay readable.
      for (const z of this.darkZones)
        this.darkOverlays.push(scene.add.rectangle((z.x0 + z.x1) / 2, 250, z.x1 - z.x0, 1300, 0x060818, 1).setDepth(90).setAlpha(0));
      this.darkFx = scene.add.graphics().setDepth(91).setBlendMode(Phaser.BlendModes.ADD);
      if (!scene.textures.exists("firefly_halo")) {
        const tex = scene.textures.createCanvas("firefly_halo", 440, 440);
        const ctx = tex?.getContext();
        if (ctx) {
          const grad = ctx.createRadialGradient(220, 220, 40, 220, 220, 220);
          grad.addColorStop(0, "rgba(255,233,168,0.55)"); // Angelo 2026-12-31: centro transparente oscurecia a Angely
          grad.addColorStop(0.35, "rgba(255,233,168,0.55)");
          grad.addColorStop(1, "rgba(255,217,122,0)");
          ctx.fillStyle = grad; ctx.fillRect(0, 0, 440, 440); tex?.refresh();
        }
      }
      this.darkHalo = scene.add.image(0, 0, "firefly_halo").setDepth(91).setBlendMode(Phaser.BlendModes.ADD).setAlpha(0);
    }
    for (const p of level.mirrorPuzzles) this.addMirrorPuzzle(p);
    for (const c of level.minecarts) this.addMinecart(c);
    for (const p of level.parades) this.addParade(p);
    for (const c of level.crankBridges) this.addCrankBridge(c);
    for (const s of level.signs) scene.add.text(s.x, s.y, s.text, { fontFamily: "Trebuchet MS, sans-serif", fontSize: "30px", fontStyle: "bold", color: "#ffe7a3", stroke: "#2a1640", strokeThickness: 5 }).setOrigin(0.5).setDepth(14);
    this.wallGroup.refresh();
    this.bridgeGroup.refresh();
    const world = scene.physics.world;
    const onStep = (d: number) => this.stepMovers(d);
    world.on(Phaser.Physics.Arcade.Events.WORLD_STEP, onStep);
    scene.events.once(Phaser.Scenes.Events.SHUTDOWN, () => world.off(Phaser.Physics.Arcade.Events.WORLD_STEP, onStep));
  }

  private prop(name: string) {
    // ch14: plat_*_14 nuevos; block/crate/spikes siguen _7 (sin arte nuevo todavia).
    if (this.chapter.id === 14) return `${name}_${name.startsWith("plat") ? 14 : 7}`;
    if (this.chapter.id === 15 || this.chapter.id === 17) return `${name}_2`; // ch15/17 arte seco cap.2
    // ch16 arte seco cap.1 (block_1/crate_1/plat_*_1), como ch12/13.
    return `${name}_${this.chapter.id === 11 ? 10 : this.chapter.id === 12 || this.chapter.id === 13 || this.chapter.id === 16 || this.chapter.id === 18 ? 1 : this.chapter.id === 19 ? 3 : this.chapter.id}`;
  }

  // ----------------------------------------------------------------- build

  private addWall(def: WallDef) {
    const h = def.blocks * BLOCK_H;
    const dir = def.hang ? 1 : -1;
    const body = this.scene.add.rectangle(def.x, def.y + (dir * h) / 2, BLOCK_W, h).setVisible(false);
    this.wallGroup.add(body);
    const parts: Phaser.GameObjects.GameObject[] = [];
    const dressing: Phaser.GameObjects.Graphics[] = [];
    const glint = def.breakable ? this.scene.add.graphics().setDepth(13.6).setAlpha(0.15) : undefined;
    // v95 ch11: uniform-column flag (see the v79 block below).
    const ch11 = this.chapter.id === 11;
    for (let i = 0; i < def.blocks; i++) {
      const y = def.y + dir * BLOCK_H * (i + 0.5);
      // Breakable walls use the approved stage sprites (baked cracks); all
      // other walls keep their chapter block texture.
      const tex = def.breakable ? WALLBLOCK_STAGE[0] : this.prop("block");
      const img = this.scene.add.image(def.x, y, tex).setDisplaySize(BLOCK_W + 6, BLOCK_H + 8).setDepth(13 + i * 0.01);
      if (i % 2 && !ch11) img.setFlipX(true);
      // v63: ch4 has NO snow-designed wallblock set — WALLBLOCK_STAGE is one
      // shared texture for all chapters — so breakable walls get the same
      // cool ice-blue tint as ch4 crumbles (0xdfe9ff) to read as ice with
      // the existing art. A true snow-designed set still needs Angelo's art.
      if (def.breakable && this.chapter.id === 4) img.setTint(0xdfe9ff);
      // v79: a stack of identical blocks reads as one design pasted 3x.
      // Non-breakable blocks each get their own look — tint, size, offset
      // and a code-drawn crack — seeded from the wall position + block
      // index so the look is stable across restarts. VISUAL ONLY: the
      // physics body is the same BLOCK_W x BLOCK_H stack.
      // v95 ch11: that per-block variation is exactly what made the 2-block
      // Graveyard columns read as two separate floating cubes (different
      // tint + size + x-offset per block, audit cause 3). For ch11 the
      // stack shares ONE tint, ONE size and NO x-offset, so the column
      // reads as a single stone column with a mortar line. Crack colour
      // goes purple-grey for ch11.
      // v95 ch11 (geometry): block_10's visible art is only the middle
      // 60% of its frame (alpha rows 54-279 of 375, cols 49-276 of 340),
      // so the stock 86x78 render left a ~25 px sky gap between the two
      // visible blocks AND floated the visible base ~18 px above the
      // ground (the audit's "embedded 4 px" was the invisible image
      // bottom, not the visible base). Scale ~1.5x (120x123) and shift
      // (+3 x, +9 y) so the VISIBLE art exactly fills the 80x70
      // collision cell: visible top = body top, visible base = seg.y + 4,
      // 4 px overlap between blocks. A true one-piece wall_11 sprite
      // still needs new art (flagged) — this only joins the existing art.
      if (!def.breakable) {
        const seed = def.x * 31 + i * 17;
        const rnd = (n: number) => {
          const s = Math.sin(seed * 12.9898 + n * 78.233) * 43758.5453;
          return s - Math.floor(s);
        };
        const tints = [0xe8f2ff, 0xcfe4ff, 0xf4fbff, 0xd6e9ff];
        // Consecutive palette entries per block: every block in a stack
        // gets a DIFFERENT tint (no two share one) — except ch11, where
        // the whole stack shares the wall's own tint (see above).
        const tintBase = Math.floor(rnd(1) * tints.length);
        img.setTint(ch11 ? tints[Math.abs(def.x) % tints.length] : tints[(tintBase + i) % tints.length]);
        if (ch11) img.setDisplaySize(120, 123);
        else img.setDisplaySize(BLOCK_W + 6 + (rnd(2) - 0.5) * 8, BLOCK_H + 8 + (rnd(3) - 0.5) * 6);
        const dx = ch11 ? 0 : (rnd(4) - 0.5) * 10;
        img.setX((ch11 ? def.x + 3 : def.x) + dx);
        if (ch11) img.setY(y + 9);
        if (!ch11) img.setFlipX(rnd(5) < 0.5);
        const crack = this.scene.add.graphics().setDepth(13.05 + i * 0.01);
        const cx = (ch11 ? def.x + 3 : def.x) + dx;
        const cy = ch11 ? y + 9 : y;
        crack.lineStyle(2, ch11 ? 0x6a5a98 : 0x9fc4e8, 0.85);
        crack.beginPath();
        const shape = Math.floor(rnd(6) * 3);
        if (shape === 0) crack.moveTo(cx - 18, cy - 22).lineTo(cx - 2, cy - 4).lineTo(cx - 14, cy + 12).lineTo(cx + 4, cy + 24);
        else if (shape === 1) crack.moveTo(cx + 16, cy - 24).lineTo(cx + 2, cy - 2).lineTo(cx + 12, cy + 10).lineTo(cx - 4, cy + 22);
        else crack.moveTo(cx - 20, cy + 2).lineTo(cx - 4, cy - 8).lineTo(cx + 8, cy + 4).lineTo(cx + 20, cy - 6);
        crack.strokePath();
        crack.lineStyle(2, ch11 ? 0xcfc4e8 : 0xffffff, 0.5);
        crack.beginPath();
        const hx = rnd(7) < 0.5 ? cx - 24 : cx + 10;
        crack.moveTo(hx, cy - 18).lineTo(hx + 12, cy - 2).strokePath();
        dressing.push(crack);
      }
      parts.push(img);
      if (def.breakable) {
        const cx = def.x + (i % 2 ? 8 : -6);
        // Gold glint lines over the block, pulsing until the first hit.
        glint!.lineStyle(2, 0xffd94d, 0.9);
        glint!.beginPath().moveTo(cx - 4, y - BLOCK_H / 2 + 6).lineTo(cx + 8, y - 8).lineTo(cx - 6, y + 6).lineTo(cx + 4, y + BLOCK_H / 2 - 6).strokePath();
      }
    }
    const wall: Wall = { def, body, parts, broken: false, hits: 0, glint, dressing };
    if (glint) {
      wall.glintTween = this.scene.tweens.add({ targets: glint, alpha: { from: 0.15, to: 0.5 }, duration: 900, yoyo: true, repeat: -1, ease: "Sine.inOut" });
    }
    this.walls.push(wall);
    if (def.hang) {
      // Gates (swim levels) explain themselves.
    } else if (def.breakable) {
      this.hints.push({
        x: def.x - 260,
        shown: false,
        when: () => !wall.broken,
        text: () => (this.scene.player.weapons.includes("hammer") ? "A cracked wall! Smash it with the HAMMER" : "A cracked wall... something heavy could break it"),
      });
    } else if (def.blocks === 2) {
      // Low wall under a gate.
    } else if (def.blocks === 3) {
      this.hints.push({ x: def.x - 520, text: "Too tall to jump! Push the crate against the wall and climb", shown: false, id: "crate-push" });
    } else if (def.blocks === 4) {
      this.hints.push({ x: def.x - 360, text: "Bounce on the spring to clear the wall!", shown: false });
    } else {
      this.hints.push({ x: def.x - 380, text: "Ride the lift to the top!", shown: false });
    }
  }

  /** Invisible arena barrier (boss fight). */
  addBarrier(x: number) {
    const body = this.scene.add.rectangle(x, GROUND_Y - 600, 40, 1400).setVisible(false);
    this.wallGroup.add(body);
    this.wallGroup.refresh();
  }

  private addCrate(home: Spot) {
    const x = home.x;
    const rect = this.scene.add.rectangle(x, home.y - CRATE_SIZE / 2 - 2, CRATE_SIZE - 4, CRATE_SIZE).setVisible(false);
    this.scene.physics.add.existing(rect);
    this.crateGroup.add(rect);
    const body = rect.body as Phaser.Physics.Arcade.Body;
    body.pushable = false;
    body.setCollideWorldBounds(true);
    body.setMaxVelocity(400, 1100);
    const img = this.scene.add.image(x, rect.y, this.prop("crate")).setDisplaySize(CRATE_SIZE + 6, CRATE_SIZE + 6).setDepth(14);
    // v79: the pushable crate is the level's MOVING BOX — it must read as
    // one, not as another ice block. Warm amber/gold (vs the cold ice blue),
    // a pulsing gold glow outline, and animated chevrons that point along
    // the ground. Code-drawn overlays only; the crate texture, collision
    // and push feel are untouched.
    img.setTint(0xffd98a);
    const boxGlow = this.scene.add.graphics().setDepth(14.1);
    const boxArrows = this.scene.add.graphics().setDepth(14.2);
    const boxPhase = Phaser.Math.Between(0, 628) / 100;
    this.crates.push({ rect, body, img, home, lastSfx: 0, lastDust: 0, boxGlow, boxArrows, boxPhase, lastPush: 1 });
  }

  /** v79: redraw one crate's moving-box dressing (gold glow + travel chevrons). */
  private drawCrateBox(c: Crate, time: number) {
    const cx = c.img.x;
    const cy = c.img.y;
    const s = CRATE_SIZE + 6;
    const half = s / 2;
    const pulse = 0.55 + 0.25 * Math.sin(time / 300 + c.boxPhase);
    c.boxGlow.clear();
    c.boxGlow.lineStyle(3, 0xffc94d, pulse);
    c.boxGlow.strokeRoundedRect(cx - half - 3, cy - half - 3, s + 6, s + 6, 8);
    c.boxGlow.lineStyle(1, 0xfff3c4, pulse * 0.8);
    c.boxGlow.strokeRoundedRect(cx - half - 6, cy - half - 6, s + 12, s + 12, 10);
    // Chevrons march in the last push direction: they light up in sequence
    // and drift a few px, so the box reads as something that travels.
    const dir = c.lastPush;
    const slide = Math.sin(time / 500 + c.boxPhase) * 4 * dir;
    c.boxArrows.clear();
    for (let k = 0; k < 2; k++) {
      const a = 0.45 + 0.45 * Math.sin(time / 240 + c.boxPhase + k * Math.PI);
      const ox = cx + slide + dir * (k * 16 - 8);
      c.boxArrows.lineStyle(4, 0xffe9a8, Math.max(0.15, a));
      c.boxArrows.beginPath();
      c.boxArrows.moveTo(ox - dir * 7, cy - 10);
      c.boxArrows.lineTo(ox + dir * 5, cy);
      c.boxArrows.lineTo(ox - dir * 7, cy + 10);
      c.boxArrows.strokePath();
    }
  }

  private addSpring({ x, y }: Spot) {
    const springKey = "spring";
    const sprite = this.scene.add.sprite(x, y + 4, springKey).setDepth(15);
    sprite.setScale(scaleForHeight(springKey, 60));
    applyOrigin(sprite, springKey);
    this.springs.push({ x, y, sprite, base: sprite.scaleY, last: 0 });
  }

  private addMine(def: MineDef) {
    const img = this.scene.add.image(def.x, def.y, "urchin").setDepth(42).setScale(0.8);
    const zone = this.scene.add.rectangle(def.x, def.y, 46, 46).setVisible(false);
    this.scene.addHazard(zone);
    this.mines.push({ def, img, zone });
    if (this.mines.length === 1) this.hints.push({ x: def.x - 520, y: def.y, text: "Spiky urchins! Don't touch them", shown: false });
  }

  private platformImage(x: number, top: number, art: "plat_l" | "plat_m" | "plat_s") {
    const key = this.prop(art);
    const meta = PROPS[key as keyof typeof PROPS];
    const img = this.scene.add.image(x, top - meta.height * meta.surface, key).setOrigin(0.5, 0).setDisplaySize(meta.width, meta.height).setDepth(12);
    if (this.chapter.id === 6) {
      const back = backPlatform(this.scene, x, top, meta.width);
      // Keep the backing glued to moving/crumbling platforms.
      this.scene.events.on(Phaser.Scenes.Events.POST_UPDATE, () => back.setPosition(img.x, img.y + meta.height * meta.surface + 16).setAlpha(img.alpha * 0.55));
    }
    return { img, width: meta.width * 0.88, surface: meta.height * meta.surface };
  }

  private oneWayBody(x: number, top: number, w: number, group: Phaser.Physics.Arcade.Group | Phaser.Physics.Arcade.StaticGroup) {
    const rect = this.scene.add.rectangle(x, top + 14, w, 28).setVisible(false);
    group.add(rect);
    const body = rect.body as Phaser.Physics.Arcade.Body;
    body.checkCollision.down = false;
    body.checkCollision.left = false;
    body.checkCollision.right = false;
    return { rect, body };
  }

  private addMover(def: MoverDef) {
    const { img, width, surface } = this.platformImage(def.x0, def.y0, "plat_m");
    const { rect, body } = this.oneWayBody(def.x0, def.y0, width, this.moverGroup);
    body.setAllowGravity(false);
    body.setImmovable(true);
    img.setTint(0xfff1c8);
    this.movers.push({ def, rect, body, img, surface });
  }

  private addCrumble(x: number, y: number) {
    const { img } = this.platformImage(x, y, "plat_s");
    const { rect, body } = this.oneWayBody(x, y, 88, this.moverGroup);
    body.setAllowGravity(false);
    body.setImmovable(true);
    // v61: ch4's new ice platforms are already saturated blue; the old warm
    // beige tint turns them green. Cool tint for ch4, beige elsewhere.
    img.setTint(this.chapter.id === 4 ? 0xdfe9ff : 0xd9c3a5);
    this.crumbles.push({ x, y, rect, body, img, state: "solid", until: 0 });
    if (this.crumbles.length === 1 || Math.abs(this.crumbles[this.crumbles.length - 2].x - x) > 800) {
      this.hints.push({ x: x - 420, y, text: "Crumbling ledges! Don't stand still", shown: false });
    }
  }

  private addTarget(def: TargetDef) {
    const img = this.scene.add.image(def.x, def.y, "target").setDepth(20).setScale(0.45); // v63: 192px texture, same ~86px display
    this.scene.tweens.add({ targets: img, y: def.y - 10, duration: 900, yoyo: true, repeat: -1, ease: "Sine.inOut" });
    this.scene.tweens.add({ targets: img, angle: 8, duration: 1400, yoyo: true, repeat: -1, ease: "Sine.inOut" });
    const bridge = def.bridge.map((p) => {
      const { img: pimg } = this.platformImage(p.x, p.y, PLATFORM_ART[p.prop]);
      pimg.setAlpha(0).setY(pimg.y + 220);
      const { rect, body } = this.oneWayBody(p.x, p.y, 128, this.bridgeGroup);
      body.enable = false;
      return { rect, img: pimg, y: pimg.y - 220 };
    });
    this.targets.push({ def, img, hit: false, bridge });
    const t = this.targets[this.targets.length - 1];
    this.hints.push({
      x: def.x - 520,
      shown: false,
      when: () => !t.hit,
      text: () => (this.scene.player.weapons.includes("bow") ? "Shoot the star with your BOW to raise a bridge!" : "A star target... you need something that shoots"),
    });
  }

  private addZipline(def:ZiplineDef) {
    const g=this.scene.add.graphics().setDepth(18);
    const postBase=Math.max(def.y0,def.y1)+135; g.lineStyle(10,0x6b4423,1).lineBetween(def.x0,postBase,def.x0,def.y0).lineBetween(def.x1,postBase,def.x1,def.y1);
    g.lineStyle(4,0x3a2a1a,1).lineBetween(def.x0,def.y0,def.x1,def.y1);
    g.lineStyle(2,0xffd94d,0.9).lineBetween(def.x0,def.y0-2,def.x1,def.y1-2);
    g.fillStyle(0x8a5a2b,1).fillCircle(def.x0,def.y0,10).fillCircle(def.x1,def.y1,10);
    const pulley=this.scene.add.graphics().setDepth(59);
    this.ziplines.push({def,pulley});
    this.hints.push({x:def.x0-420,text:"Jump to grab the zipline! JUMP again to let go",shown:false});
  }
  /** F21: clam + coral drawn by code; bubble circle follows Player state. */
  private addBubbleVent(def: BubbleVentDef) {
    // ch14: almeja sprite nuevo (clam14, ~150px vs Angely 112px); fallback code-drawn.
    if (this.scene.textures.exists("clam14")) {
      this.scene.add.image(def.x, def.y + 6, "clam14").setOrigin(0.5, 1).setDisplaySize(150, 162).setDepth(57);
    }
    const g = this.scene.add.graphics().setDepth(58);
    this.bubbleVents.push({ def, g });
    this.hints.push({ x: def.x - 460, y: def.y, text: "Walk into the bubble! Steer, JUMP pops it", shown: false });
  }
  bubbleState() {
    const p = this.scene.player;
    return this.bubbleVents.map((b) => ({ x: b.def.x, bubbling: !!p?.bubbling, bubbleY: p?.bubblePoint ? Math.round(p.bubblePoint.y) : null }));
  }
  /** F22: code-drawn light arch + star. Pink A / turquoise B, same star. */
  private addTwinDoor(def: TwinDoorDef) {
    const g = this.scene.add.graphics().setDepth(57);
    this.twinDoors.push({ def, g });
    this.hints.push({ x: def.ax - 460, y: def.ay, text: "Walk into the light door! Same star = twin", shown: false });
  }
  twinDoorState() {
    return this.twinDoors.map((d) => ({ ax: d.def.ax, bx: d.def.bx, ready: this.scene.time.now >= this.twinDoorReadyAt }));
  }
  colliders(player: Player, enemyGroup: Phaser.Physics.Arcade.Group, ground: Phaser.Physics.Arcade.StaticGroup) {
    const p = this.scene.physics;
    p.add.collider(player.rect, this.wallGroup);
    p.add.collider(player.rect, this.crateGroup);
    p.add.collider(player.rect, this.moverGroup);
    p.add.collider(player.rect, this.bridgeGroup);
    p.add.collider(player.rect, this.vineGroup);
    p.add.collider(this.crateGroup, ground);
    p.add.collider(this.crateGroup, this.wallGroup);
    p.add.collider(this.crateGroup, this.crateGroup);
    p.add.collider(enemyGroup, this.wallGroup);
    p.add.collider(enemyGroup, this.crateGroup);
    p.add.collider(enemyGroup, this.bridgeGroup);
  }

  // ---------------------------------------------------------------- update

  /** Leaning into a crate on the same floor pushes it. Returns true while pushing. */
  pushCheck(player: Player, axis: number): boolean {
    const pb = player.body;
    let pushing = false;
    for (const c of this.crates) {
      const cb = c.body;
      const grounded = cb.blocked.down || cb.touching.down;
      let push = 0;
      if (axis !== 0 && player.grounded && grounded && Math.abs(pb.bottom - cb.bottom) < 12) {
        if (axis > 0 && cb.left - pb.right < 14 && cb.left - pb.right > -12) push = 1;
        if (axis < 0 && pb.left - cb.right < 14 && pb.left - cb.right > -12) push = -1;
      }
      if (push) {
        pushing = true;
        // v81: the moment she starts pushing the crate, the yellow hint box
        // goes away (Angelo 2026-11-12) — she already knows what to do.
        if (this.crateHintVisible) {
          this.crateHintVisible = false;
          this.scene.game.events.emit("hud:toast-hide");
        }
        // v79: chevrons point the way the crate was last pushed.
        c.lastPush = push > 0 ? 1 : -1;
        cb.setVelocityX(push * PUSH_SPEED * Math.abs(axis));
        const now = this.scene.time.now;
        const moving = Math.abs(cb.velocity.x) > 20;
        // SFX cadence unchanged: crate_push every 260ms while moving.
        if (moving && now - c.lastSfx > 260) {
          c.lastSfx = now;
          Audio.sfx("crate_push");
        }
        // v63: heavier push feel — bigger dust at BOTH bottom corners of
        // the crate plus at the player's feet, every ~200ms (own timer,
        // so dust is denser than the 260ms sfx).
        if (moving && now - c.lastDust > 200) {
          c.lastDust = now;
          this.scene.fx("fx_dust", "puff", cb.left + 4, cb.bottom, 0.3);
          this.scene.fx("fx_dust", "puff", cb.right - 4, cb.bottom, 0.3);
          this.scene.fx("fx_dust", "puff", pb.center.x, pb.bottom, 0.25);
        }
      } else {
        const grip = this.chapter.grip;
        cb.velocity.x *= grounded ? Math.pow(grip < 1 ? 0.96 : 0.0001, this.scene.game.loop.delta / 16.7) : 1;
        if (Math.abs(cb.velocity.x) < 4) cb.setVelocityX(0);
      }
    }
    return pushing;
  }

  /**
   * Movers are steered inside every fixed physics step (not once per frame) so their
   * velocity always lands exactly on the path; riders are carried by Arcade's friction.
   */
  private stepMovers(stepDelta: number) {
    // WORLD_STEP delivers delta in SECONDS, and MoverDef.period is authored
    // in SECONDS too (3.4, 4.2, 4.6, 5 in level.ts) — so the clock stays in
    // seconds. (Corrected 2026-10-22 evening: an earlier change multiplied
    // the clock by 1000 under the wrong belief that periods were in ms;
    // that made the phase race ~1000x, platforms teleported with velocities
    // in the thousands of px/s, and riders could not stand — Angelo caught
    // it on device in 3-1. The "creeping" seen before was the QA harness's
    // physics-step starvation at ~1 FPS, not a unit bug.)
    this.moverClock += stepDelta;
    const dt = stepDelta;
    const pb = this.scene.player?.body;
    for (const m of this.movers) {
      const mb = m.body;
      if (pb && pb.velocity.y >= 0 && Math.abs(pb.bottom - mb.top) < 4 && pb.right > mb.left && pb.left < mb.right) {
        pb.x += mb.deltaX();
      }
      const k = (1 - Math.cos(((this.moverClock + dt) / m.def.period) * Math.PI * 2)) / 2;
      const tx = Phaser.Math.Linear(m.def.x0, m.def.x1, k);
      const ty = Phaser.Math.Linear(m.def.y0, m.def.y1, k) + 14;
      m.body.setVelocity((tx - m.body.center.x) / dt, (ty - m.body.center.y) / dt);
    }
  }

  update(time: number, _delta: number) {
    const player = this.scene.player;

    // v63: landing on top of a crate — squash + dust burst + soft knock.
    // Player.update runs before this (GameScene.update), so grounded state
    // and fall speed are fresh. Landing = grounded transition after falling
    // faster than 200px/s, with the player's feet within 6px of a crate top
    // and horizontal overlap. Fires once per landing, never while standing.
    const grounded = player.grounded;
    if (!grounded) this.prevFallVy = player.body.velocity.y;
    if (grounded && !this.prevGrounded && this.prevFallVy > 200) {
      for (const c of this.crates) {
        const cb = c.body;
        const onTop =
          Math.abs(player.body.bottom - cb.top) < 6 && player.body.right > cb.left + 4 && player.body.left < cb.right - 4;
        if (!onTop) continue;
        const baseSX = c.img.scaleX;
        const baseSY = c.img.scaleY;
        this.scene.tweens.killTweensOf(c.img);
        c.img.setScale(baseSX, baseSY * 0.92);
        this.scene.tweens.add({ targets: c.img, scaleY: baseSY, duration: 150, ease: "Quad.out" });
        this.scene.fx("fx_dust", "puff", cb.center.x, cb.top, 0.35);
        this.scene.fx("fx_dust", "puff", cb.left + 6, cb.top, 0.25);
        this.scene.fx("fx_dust", "puff", cb.right - 6, cb.top, 0.25);
        // Soft impact knock, existing sfx (AudioManager "tok") — no new audio.
        Audio.sfx("tok");
      }
    }
    this.prevGrounded = grounded;

    for (const c of this.crates) {
      c.img.setPosition(c.rect.x, c.rect.y);
      // v79: keep the moving-box dressing glued to the crate.
      this.drawCrateBox(c, time);
      if (c.body.top > GAME_H + 60) {
        c.body.reset(c.home.x, c.home.y - CRATE_SIZE / 2 - 40);
        this.scene.fx("fx_dust", "puff", c.home.x, c.home.y, 0.4);
      }
    }

    for (const m of this.movers) m.img.setPosition(m.rect.x, m.rect.y - 14 - m.surface);

    for (const c of this.crumbles) {
      if (c.state === "solid") {
        const on = player.grounded && Math.abs(player.body.bottom - c.y) < 6 && Math.abs(player.x - c.x) < 60;
        if (on) {
          c.state = "shaking";
          c.until = time + 520;
          Audio.sfx("crumble");
        }
      } else if (c.state === "shaking") {
        c.img.x = c.x + Math.sin(time / 18) * 3;
        if (time > c.until) {
          c.state = "gone";
          c.until = time + 2600;
          c.body.enable = false;
          this.scene.fx("fx_dust", "puff", c.x, c.y + 10, 0.35);
          this.scene.tweens.add({ targets: c.img, y: c.img.y + 260, alpha: 0, angle: Phaser.Math.Between(-25, 25), duration: 520, ease: "Quad.in" });
        }
      } else if (time > c.until) {
        const near = Math.abs(player.x - c.x) < 70 && player.body.bottom > c.y - 10 && player.body.top < c.y + 30;
        if (!near) {
          c.state = "solid";
          c.body.enable = true;
          c.img.setPosition(c.x, c.img.y - 260).setAngle(0);
          this.scene.tweens.add({ targets: c.img, alpha: 1, duration: 300 });
        }
      }
    }

    for (const m of this.mines) {
      const k = Math.sin(((time / 1000) / m.def.period + m.def.phase) * Math.PI * 2);
      const x = m.def.x + m.def.dx * k;
      const y = m.def.y + m.def.dy * k;
      m.img.setPosition(x, y).setRotation(time / 700);
      m.zone.setPosition(x, y);
      (m.zone.body as Phaser.Physics.Arcade.Body).reset(x, y);
    }

    for (const s of this.springs) {
      const pb = player.body;
      if (time - s.last > 250 && pb.velocity.y >= -20 && Math.abs(player.x - s.x) < 36 && pb.bottom > s.y - 50 && pb.bottom <= s.y + 2) {
        s.last = time;
        player.springBounce();
        Audio.sfx("spring");
        this.scene.tweens.killTweensOf(s.sprite);
        s.sprite.setScale(s.sprite.scaleX, s.base * 0.55);
        this.scene.tweens.add({ targets: s.sprite, scaleY: s.base, duration: 380, ease: "Elastic.out" });
        this.scene.fx("fx_dust", "puff", s.x, s.y, 0.3);
      }
    }

    for (const z of this.ziplines) {
      const pt=player.ziplining?player.ziplinePoint:null;
      const px=pt?.x??z.def.x0, py=pt?.y??z.def.y0;
      z.pulley.clear().lineStyle(4,0x222222,1).strokeCircle(px,py,13).lineStyle(3,0xffd94d,1).lineBetween(px,py+10,px,py+24);
    }
    for (const b of this.bubbleVents) {
      const g = b.g, d = b.def;
      g.clear();
      // clam shell at vent (code fallback only when clam14 sprite missing)
      if (!this.scene.textures.exists("clam14")) {
        g.fillStyle(0xf2a7c3, 1).fillEllipse(d.x, d.y - 14, 110, 44);
        g.fillStyle(0xffd3e4, 1).fillEllipse(d.x, d.y - 30, 92, 36);
        g.lineStyle(3, 0xc96f96, 1).strokeEllipse(d.x, d.y - 22, 104, 42);
        g.fillStyle(0xffffff, 1).fillCircle(d.x, d.y - 34, 11);
      }
      // coral spikes (pop hazard, visual only)
      g.fillStyle(0xff7a9e, 1);
      for (const dx of [-42, -14, 14, 42]) g.fillTriangle(d.coralX + dx - 13, d.y, d.coralX + dx + 13, d.y, d.coralX + dx, d.y - 78);
      g.fillStyle(0xffb3c8, 1);
      for (const dx of [-28, 0, 28]) g.fillTriangle(d.coralX + dx - 10, d.y, d.coralX + dx + 10, d.y, d.coralX + dx, d.y - 52);
      // bubble: riding, or waiting bobbing over the clam
      const pt = player.bubbling ? player.bubblePoint : { x: d.x, y: d.y - 72 + Math.sin(time / 420) * 7 };
      if (pt) {
        const r = 74 + Math.sin(time / 260) * 3;
        g.fillStyle(0x9fe6ff, 0.16).fillCircle(pt.x, pt.y, r);
        g.lineStyle(4, 0xcdf3ff, 0.95).strokeCircle(pt.x, pt.y, r);
        g.lineStyle(3, 0xffffff, 0.9).beginPath().arc(pt.x, pt.y, r - 13, -2.4, -1.5, false).strokePath();
        g.fillStyle(0xffffff, 0.85).fillCircle(pt.x - 30, pt.y - 38, 7);
      }
    }
    // F22 twin doors: walk-in teleport A<->B, 1s cooldown, no bounce-back
    // (must leave the door zone before re-entry counts). Enemies untouched.
    {
      let inside = false;
      for (const d of this.twinDoors) {
        const g = d.g; g.clear();
        const drawDoor = (x: number, y: number, color: number) => {
          const pulse = 0.75 + Math.sin(time / 300) * 0.25;
          g.fillStyle(color, 0.18 * pulse).fillRoundedRect(x - 42, y - 150, 84, 150, 40);
          g.lineStyle(5, color, pulse).strokeRoundedRect(x - 42, y - 150, 84, 150, 40);
          g.fillStyle(0xffffff, 0.95);
          // symbol inside arch (same on both = pair; unique per pair)
          const sy = y - 118;
          if (d.def.symbol === "moon") { g.fillCircle(x, sy, 13); g.fillStyle(0x241640, 1).fillCircle(x + 7, sy - 4, 11); }
          else if (d.def.symbol === "heart") { g.fillCircle(x - 7, sy - 4, 8); g.fillCircle(x + 7, sy - 4, 8); g.fillTriangle(x - 14, sy, x + 14, sy, x, sy + 18); }
          else { g.fillTriangle(x, sy - 16, x - 10, sy + 8, x + 10, sy + 8); g.fillTriangle(x, sy + 14, x - 10, sy - 8, x + 10, sy - 8); }
          g.fillCircle(x - 26, y - 60 + Math.sin(time / 240 + x) * 6, 3);
          g.fillCircle(x + 28, y - 100 + Math.cos(time / 260 + x) * 6, 3);
        };
        drawDoor(d.def.ax, d.def.ay, 0xff7ac8);
        drawDoor(d.def.bx, d.def.by, 0x4de8e0);
        const near = (x: number, y: number) => player.grounded && player.state === "normal" && !player.climbing && !player.ziplining && !player.bubbling && !player.pounding && Math.abs(player.x - x) < 34 && Math.abs(player.body.bottom - y) < 12;
        const atA = near(d.def.ax, d.def.ay), atB = near(d.def.bx, d.def.by);
        if (atA || atB) inside = true;
        if ((atA || atB) && !this.twinDoorInside && time >= this.twinDoorReadyAt) {
          const tx = atA ? d.def.bx : d.def.ax;
          const ty = atA ? d.def.by : d.def.ay;
          player.body.reset(tx, ty - 48);
          player.body.setVelocity(0, 0);
          this.twinDoorReadyAt = time + 1000;
          this.twinDoorInside = true;
          Audio.sfx("portal_enter");
          if (!this.twinDoorToasted) { this.twinDoorToasted = true; this.scene.toast("Twin door! Same symbol, other side"); }
        }
      }
      if (!inside) this.twinDoorInside = false;
    }
    this.updateVineBridges(time);
    this.updateCrankBridges(time);
    this.updateDarkZones(player, time);
    this.updateMirrorPuzzles(time);
    this.updateMinecarts(player, time);
    this.updateParades(player, time);
    for (const h of this.hints) {
      if (h.shown || (h.when && !h.when())) continue;
      if (player.x > h.x && player.x < h.x + 420 && (h.y === undefined || Math.abs(player.body.bottom - h.y) < 300)) {
        h.shown = true;
        if (h.id === "crate-push") this.crateHintVisible = true;
        this.scene.toast(typeof h.text === "function" ? h.text() : h.text);
      }
    }

    // Voice reaction: the first time Angely gets close to a cracked wall she
    // calls out for the hammer (once per wall, never after it is smashed).
    for (const w of this.walls) {
      if (!w.def.breakable || w.broken || w.barked) continue;
      if (Math.abs(player.x - w.def.x) < 430 && Math.abs(player.body.bottom - w.def.y) < 320) {
        w.barked = true;
        this.scene.barkBreakableWall();
      }
    }
  }

  /** F24 state for harness/QA. */
  darkZoneState() {
    return { zones: this.darkZones.length, alpha: +this.darkAlpha.toFixed(2) };
  }

  /** F24: darkness fades in inside a zone, out on exit (no timer).
   * Halo always around Angely; fireflies pulse along the safe path. */
  private updateDarkZones(player: Player, time: number) {
    if (!this.darkOverlays.length || !this.darkFx) return;
    const inside = this.darkZones.some((z) => player.x >= z.x0 && player.x <= z.x1);
    const target = inside ? 0.78 : 0;
    this.darkAlpha += (target - this.darkAlpha) * 0.06;
    if (Math.abs(target - this.darkAlpha) < 0.01) this.darkAlpha = target;
    for (const o of this.darkOverlays) o.setAlpha(this.darkAlpha);
    const g = this.darkFx; g.clear();
    if (this.darkAlpha < 0.02) { this.darkHalo?.setAlpha(0); return; }
    if (inside && !this.darkToasted) { this.darkToasted = true; this.scene.toast("Follow the fireflies!"); }
    // Halo: layered warm glow, never blind.
    const hx = player.x, hy = player.body.center.y - 10, pulse = 1 + Math.sin(time / 320) * 0.06;
    this.darkHalo?.setPosition(hx, hy).setScale(pulse).setAlpha(Math.min(1, this.darkAlpha));
    // Fireflies: bobbing dots along each zone path, brighter near Angely.
    for (const z of this.darkZones) {
      const pts: { x: number; y: number }[] = [];
      for (let i = 0; i < z.path.length - 1; i++)
        for (let k = 0; k < 4; k++)
          pts.push({ x: z.path[i].x + (z.path[i + 1].x - z.path[i].x) * k / 4, y: z.path[i].y + (z.path[i + 1].y - z.path[i].y) * k / 4 });
      pts.push(z.path[z.path.length - 1]);
      for (let i = 0; i < pts.length; i++) {
        const p = pts[i];
        const fx = p.x + Math.sin(time / 500 + i * 1.7) * 14;
        const fy = p.y + Math.cos(time / 420 + i * 2.3) * 10;
        const near = Math.max(0, 1 - Math.hypot(fx - player.x, fy - player.body.center.y) / 420);
        const tw = (0.75 + 0.25 * Math.sin(time / 280 + i * 2.1)) * (0.7 + 0.6 * near); // nunca casi-cero; brilla cerca
        g.fillStyle(0xfff27a, 0.35 * tw).fillCircle(fx, fy, 20);
        g.fillStyle(0xfffbd8, 0.95 * tw).fillCircle(fx, fy, 6);
      }
    }
  }


  // ---------------------------------------------------------------- F26 light mirror

  /** F26: code-drawn mirrors + sunbeam, 0 new sprites. Hit zone rides
   * crystalGroup so sword/arrow/projectile ACTION hits turn a mirror. */
  private addMirrorPuzzle(def: MirrorPuzzleDef) {
    const g = this.scene.add.graphics().setDepth(14.5);
    for (const m of def.mirrors) {
      const zone = this.scene.add.rectangle(m.x, m.y, 100, 130).setVisible(false);
      this.crystalGroup.add(zone);
    }
    this.mirrorPuzzles.push({ def, steps: def.mirrors.map((m) => m.step), lit: false, g, lastHit: 0 });
    this.hints.push({ x: def.srcX - 460, y: def.srcY + 120, text: "Hit a mirror to turn it. Guide the sunbeam!", shown: false });
  }

  /** QA state per puzzle. */
  mirrorPuzzleState() {
    return this.mirrorPuzzles.map((p) => ({ steps: [...p.steps], lit: p.lit }));
  }

  /** Trace beam: dirs 0..7 clockwise from east. Mirror line angle =
   * step*45deg; reflected dir = (2*step - dir) mod 8. Returns points
   * and whether the final crystal was reached. */
  private traceBeam(p: { def: MirrorPuzzleDef; steps: number[] }) {
    const DIRS = [[1,0],[1,1],[0,1],[-1,1],[-1,0],[-1,-1],[0,-1],[1,-1]];
    const pts = [{ x: p.def.srcX, y: p.def.srcY }];
    let x = p.def.srcX, y = p.def.srcY, dir = 0;
    for (let bounce = 0; bounce < 10; bounce++) {
      const [dx, dy] = DIRS[dir];
      let best: { t: number; kind: string; i: number } | null = null;
      const consider = (tx: number, ty: number, kind: string, i: number) => {
        const vx = tx - x, vy = ty - y;
        const t = dx !== 0 ? vx / dx : vy / dy;
        if (t < 30) return;
        if (Math.abs(vx - dx * t) > 2 || Math.abs(vy - dy * t) > 2) return;
        if (!best || t < best.t) best = { t, kind, i };
      };
      p.def.mirrors.forEach((m, i) => consider(m.x, m.y, "mirror", i));
      consider(p.def.crystalX, p.def.crystalY, "crystal", -1);
      if (!best) { pts.push({ x: x + dx * 900, y: y + dy * 900 }); return { pts, lit: false }; }
      const b = best as { t: number; kind: string; i: number };
      x += dx * b.t; y += dy * b.t;
      pts.push({ x, y });
      if (b.kind === "crystal") return { pts, lit: true };
      dir = ((2 * p.steps[b.i] - dir) % 8 + 8) % 8;
    }
    return { pts, lit: false };
  }

  /** ACTION hit: turn that mirror one 45-degree step. */
  mirrorAt(r: Phaser.Geom.Rectangle): boolean {
    for (const p of this.mirrorPuzzles) {
      for (let i = 0; i < p.def.mirrors.length; i++) {
        const m = p.def.mirrors[i];
        const mr = new Phaser.Geom.Rectangle(m.x - 50, m.y - 65, 100, 130);
        if (!Phaser.Geom.Rectangle.Overlaps(r, mr)) continue;
        const now = this.scene.time.now;
        if (now - p.lastHit < 280) return true; // one step per swing
        p.lastHit = now;
        p.steps[i] = (p.steps[i] + 1) % 4;
        Audio.sfx("target_hit");
        this.scene.fx("fx_spark", "hit", m.x, m.y, 0.5, 0xffe27a);
        this.checkMirrorLit(p);
        return true;
      }
    }
    return false;
  }

  private checkMirrorLit(p: { def: MirrorPuzzleDef; steps: number[]; lit: boolean }) {
    if (p.lit) return;
    if (!this.traceBeam(p).lit) return;
    p.lit = true; // stays lit, no timer
    Audio.sfx("bridge_rise");
    this.scene.fx("fx_spark", "hit", p.def.crystalX, p.def.crystalY, 0.7, 0xffe27a);
    this.scene.spawnSecretHeart(p.def.heartX, p.def.heartY);
    this.scene.toast("The sun crystal wakes! A secret heart appeared");
  }

  private updateMirrorPuzzles(time: number) {
    for (const p of this.mirrorPuzzles) {
      const g = p.g; g.clear();
      const { pts, lit } = this.traceBeam(p);
      // Beam: wide soft glow + bright core, gentle pulse.
      const pulse = 0.75 + Math.sin(time / 240) * 0.25;
      g.lineStyle(13, 0xffd94d, 0.20 * pulse);
      g.beginPath(); g.moveTo(pts[0].x, pts[0].y);
      for (const q of pts.slice(1)) g.lineTo(q.x, q.y);
      g.strokePath();
      g.lineStyle(5, 0xfff3b0, 0.95 * pulse);
      g.beginPath(); g.moveTo(pts[0].x, pts[0].y);
      for (const q of pts.slice(1)) g.lineTo(q.x, q.y);
      g.strokePath();
      // Source crystal (sun) + final crystal.
      const drawCrystal = (x: number, y: number, on: boolean) => {
        g.fillStyle(on ? 0xffe27a : 0x8a93b8, on ? 0.35 : 0.18).fillCircle(x, y, 46);
        g.fillStyle(on ? 0xffd94d : 0xaab4d8, 1);
        g.fillTriangle(x, y - 42, x - 24, y + 8, x + 24, y + 8);
        g.fillTriangle(x - 24, y + 8, x + 24, y + 8, x, y + 40);
        g.fillStyle(0xffffff, 0.95).fillCircle(x - 7, y - 14, 6);
        g.lineStyle(3, 0x6a4a1a, 0.9).lineBetween(x, y + 40, x, y + 78);
      };
      drawCrystal(p.def.srcX, p.def.srcY, true);
      drawCrystal(p.def.crystalX, p.def.crystalY, lit || p.lit);
      // Mirrors: gold frame line at step angle + stand + glass shine.
      p.def.mirrors.forEach((m, i) => {
        const a = (p.steps[i] * 45 * Math.PI) / 180;
        const hx = Math.cos(a) * 52, hy = Math.sin(a) * 52;
        g.lineStyle(6, 0x6a4a1a, 1).lineBetween(m.x, m.y + 30, m.x, m.y + 86);
        g.fillStyle(0x8a6a2a, 1).fillEllipse(m.x, m.y + 88, 64, 16);
        g.lineStyle(13, 0xd8a83a, 1).lineBetween(m.x - hx, m.y - hy, m.x + hx, m.y + hy);
        g.lineStyle(7, 0xcdf3ff, 1).lineBetween(m.x - hx, m.y - hy, m.x + hx, m.y + hy);
        g.lineStyle(3, 0xffffff, 0.95).lineBetween(m.x - hx * 0.55, m.y - hy * 0.55 - 4, m.x + hx * 0.2, m.y + hy * 0.2 - 4);
        g.fillStyle(0xffd94d, 1).fillCircle(m.x, m.y, 9);
      });
    }
  }


  // ---------------------------------------------------------------- F27 minecart
  /** Code-drawn rail + cart, 0 new sprites. Rail breaks at gaps. */
  private addMinecart(def: MinecartDef) {
    const g = this.scene.add.graphics().setDepth(15);
    const cart = this.scene.add.graphics().setDepth(58);
    this.minecarts.push({ def, g, cart });
    this.hints.push({ x: def.points[0].x - 460, y: def.points[0].y, text: "Walk into the minecart! JUMP jumps the cart", shown: false });
    // static rail
    const inGap = (x: number) => def.gaps.some((gp) => x > gp.x0 && x < gp.x1);
    for (let x = def.points[0].x; x < def.points[def.points.length - 1].x; x += 46) {
      if (inGap(x + 23)) continue;
      const y = this.railYAt(def, x + 23);
      g.fillStyle(0x6b4423, 1).fillRect(x, y + 8, 34, 9); // tie
      if ((x / 46) % 4 < 1) g.lineStyle(7, 0x4a2c14, 0.9).lineBetween(x + 17, y + 14, x + 17, 500); // support
    }
    for (const off of [0, 7]) {
      g.lineStyle(off ? 3 : 5, off ? 0xd8d8e8 : 0x8a8aa8, 1);
      let pen = false;
      for (let x = def.points[0].x; x <= def.points[def.points.length - 1].x; x += 23) {
        if (inGap(x)) { pen = false; continue; }
        const y = this.railYAt(def, x) + off;
        if (!pen) { g.beginPath(); g.moveTo(x, y); pen = true; } else g.lineTo(x, y);
      }
      g.strokePath();
    }
    // gap warning flags
    for (const gp of def.gaps) for (const fx of [gp.x0 - 26, gp.x1 + 26]) {
      const fy = this.railYAt(def, fx);
      g.lineStyle(4, 0x6b4423, 1).lineBetween(fx, fy, fx, fy - 64);
      g.fillStyle(0xffd94d, 1).fillTriangle(fx, fy - 64, fx, fy - 40, fx + 34, fy - 52);
    }
  }
  private railYAt(def: MinecartDef, x: number): number {
    const pts = def.points;
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i], b = pts[i + 1];
      if (x >= a.x && x <= b.x) return a.y + (b.y - a.y) * ((x - a.x) / (b.x - a.x || 1));
    }
    return pts[pts.length - 1].y;
  }
  /** QA state. */

  // ---------------------------------------------------------------- F28 parade
  /** Chapter 20 TODO nuevo: code-drawn babies/hedgehog/houses/flower door.
   * Walk by baby -> follows in line. Parade near hedgehog -> sing, rolls
   * aside. All babies home -> flower door opens. No punishment. */
  private parades: {
    def: ParadeDef;
    babies: { kind: string; x: number; y: number; state: "wait" | "follow" | "home"; spr: Phaser.GameObjects.Sprite; phase: number }[];
    hedges: { x: number; moved: boolean; body: Phaser.GameObjects.Rectangle; g: Phaser.GameObjects.Graphics; spr: Phaser.GameObjects.Sprite }[];
    doorBody: Phaser.GameObjects.Rectangle; doorG: Phaser.GameObjects.Graphics; doorOpen: boolean; toasted: boolean;
  }[] = [];
  private addParade(def: ParadeDef) {
    const scene = this.scene;
    // festival dressing: bunting + houses at home (new art, code-drawn)
    const dress = scene.add.graphics().setDepth(13);
    const cols = [0xff6e96, 0xffc850, 0x6ed2aa, 0x8ca0ff, 0xff966e];
    for (let x = def.babies[0].x - 700; x < def.doorX + 500; x += 90) {
      const y = 120 + 34 * Math.sin(x / 260);
      dress.lineStyle(3, 0xffffff, 0.85).lineBetween(x, y, x + 90, 120 + 34 * Math.sin((x + 90) / 260));
      dress.fillStyle(cols[Math.abs(Math.floor(x / 90)) % 5], 1).fillTriangle(x + 18, y + 3, x + 58, y + 6, x + 38, y + 50);
    }
    for (let i = 0; i < 3; i++) {
      const hx = def.homeX - 260 + i * 260;
      dress.fillStyle(0xfff8e6, 1).fillRect(hx - 95, GROUND_Y - 190, 190, 190);
      dress.fillStyle(cols[i % 5], 1).fillTriangle(hx - 115, GROUND_Y - 190, hx + 115, GROUND_Y - 190, hx, GROUND_Y - 300);
      dress.fillStyle(0x96644a, 1).fillRect(hx - 26, GROUND_Y - 105, 52, 105);
      dress.fillStyle(0xffe696, 1).fillCircle(hx - 58, GROUND_Y - 140, 17).fillCircle(hx + 58, GROUND_Y - 140, 17);
    }
    const babies = def.babies.map((b, i) => ({
      kind: b.kind, x: b.x, y: GROUND_Y, state: "wait" as const,
      spr: scene.add.sprite(b.x, GROUND_Y, `parade_${b.kind}`, 0).setOrigin(0.5, 1).setDepth(56).setScale(0.62),
      phase: i * 1.7,
    }));
    const hedges = def.hedgehogs.map((h) => {
      const body = scene.add.rectangle(h.x, GROUND_Y - 70, 110, 140).setVisible(false);
      this.wallGroup.add(body);
      return { x: h.x, moved: false, body, g: scene.add.graphics().setDepth(55), spr: scene.add.sprite(h.x, GROUND_Y, "parade_hedge", 0).setOrigin(0.5, 1).setDepth(55).setScale(0.85) };
    });
    const doorBody = scene.add.rectangle(def.doorX, GROUND_Y - 150, 70, 300).setVisible(false);
    this.wallGroup.add(doorBody);
    this.parades.push({ def, babies, hedges, doorBody, doorG: scene.add.graphics().setDepth(54), doorOpen: false, toasted: false });
    this.hints.push({ x: def.babies[0].x - 520, y: GROUND_Y, text: "Walk by a baby - it follows you in the parade!", shown: false });
  }
  private drawBaby(b: { kind: string; x: number; y: number; spr: Phaser.GameObjects.Sprite; phase: number }, t: number, moving: boolean, dir: number) {
    const frame = moving ? Math.floor((t + b.phase * 300) / 110) % 6 : 0;
    const bob = moving ? 0 : Math.sin(t / 500 + b.phase) * 2;
    b.spr.setPosition(b.x, b.y - bob).setFrame(frame).setFlipX(dir < 0);
  }
  private drawHedge(h: { x: number; g: Phaser.GameObjects.Graphics; spr: Phaser.GameObjects.Sprite }, t: number, moved: boolean) {
    h.g.clear();
    h.g.fillStyle(0x000000, 0.2).fillEllipse(h.x, GROUND_Y + 4, 110, 15);
    const frame = moved ? Math.floor(t / 120) % 6 : 0;
    h.spr.setPosition(h.x, GROUND_Y).setFrame(frame);
    if (!moved) {
      const bob = Math.sin(t / 600) * 5;
      h.g.fillStyle(0xffffff, 0.9).fillCircle(h.x + 34, GROUND_Y - 112 + bob, 7).fillCircle(h.x + 52, GROUND_Y - 134 + bob, 10).fillCircle(h.x + 76, GROUND_Y - 160 + bob, 13);
    }
  }
  paradeState() {
    return this.parades.map((p) => ({
      babies: p.babies.map((b) => b.state),
      hedgesMoved: p.hedges.filter((h) => h.moved).length,
      doorOpen: p.doorOpen,
    }));
  }
  private updateParades(player: Player, time: number) {
    for (const p of this.parades) {
      const followers = p.babies.filter((b) => b.state === "follow");
      for (const b of p.babies) {
        if (b.state === "wait" && Math.abs(player.x - b.x) < 95 && Math.abs(player.body.bottom - GROUND_Y) < 170) {
          b.state = "follow"; Audio.sfx("spring");
          this.scene.fx("fx_spark", "hit", b.x, GROUND_Y - 60, 0.35, 0xffb8d8);
          this.scene.toast("A baby joined the parade!");
        }
      }
      // line follows Angely with spacing; far baby reappears by the line
      let leadX = player.x, leadY = Math.min(player.body.bottom, GROUND_Y);
      for (const b of followers) {
        const tx = leadX - Math.sign(player.facing || 1) * 78;
        const dx = tx - b.x;
        if (Math.abs(dx) > 900) b.x = tx;
        else b.x += Phaser.Math.Clamp(dx, -7.5, 7.5);
        b.y = GROUND_Y;
        leadX = b.x; leadY = b.y;
        void leadY;
      }
      // sing hedgehogs aside when parade is near
      for (const h of p.hedges) {
        if (!h.moved && followers.length > 0 && Math.abs(player.x - h.x) < 300) {
          h.moved = true; Audio.sfx("bridge_rise");
          this.scene.toast("The parade sings! The hedgehog rolls aside");
          this.scene.tweens.add({ targets: h, x: h.x + 340, duration: 900, ease: "Quad.easeOut" });
          const hb = h.body.body as Phaser.Physics.Arcade.StaticBody | undefined;
          h.body.setPosition(h.x + 340, GROUND_Y - 70); hb?.reset(h.x + 340, GROUND_Y - 70);
          for (const b of followers) this.scene.fx("fx_spark", "hit", b.x, GROUND_Y - 80, 0.3, 0xffe696);
        }
        this.drawHedge(h, time, h.moved);
      }
      // bring followers home
      if (followers.length && Math.abs(player.x - p.def.homeX) < 260) {
        for (const b of followers) { b.state = "home"; }
        Audio.sfx("target_hit");
        const home = p.babies.filter((b) => b.state === "home").length;
        this.scene.toast(`Babies home: ${home}/${p.babies.length}`);
        if (home === p.babies.length && !p.doorOpen) {
          p.doorOpen = true; Audio.sfx("portal_enter");
          this.scene.toast("All home! The flower door opens!");
          const db = p.doorBody.body as Phaser.Physics.Arcade.StaticBody | undefined;
          p.doorBody.setPosition(p.def.doorX, GROUND_Y + 600); db?.reset(p.def.doorX, GROUND_Y + 600);
        }
      }
      for (const b of p.babies) this.drawBaby(b, time, b.state === "follow", player.facing || 1);
      // flower door
      const dg = p.doorG; dg.clear();
      const dx = p.def.doorX, open = p.doorOpen;
      dg.lineStyle(13, 0x4a9a58, 1).beginPath().moveTo(dx - 55, GROUND_Y).lineTo(dx - 55, GROUND_Y - 240)
        .lineTo(dx + 55, GROUND_Y - 240).lineTo(dx + 55, GROUND_Y).strokePath();
      const cols = [0xff6e96, 0xffc850, 0xb88cff, 0xff966e, 0xffffff];
      for (let i = 0; i < 16; i++) {
        const fx = dx - 55 + (i % 8) * 16, fy = GROUND_Y - 240 + Math.floor(i / 8) * 26 - 8;
        dg.fillStyle(cols[i % 5], 1).fillCircle(fx, fy, open ? 13 : 10);
        dg.fillStyle(0xffe696, 1).fillCircle(fx, fy, 4);
      }
      if (!open) dg.fillStyle(0x3f8a4c, 0.55).fillRect(dx - 48, GROUND_Y - 232, 96, 232);
    }
  }
  minecartState() {
    const p = this.scene.player;
    return this.minecarts.map((c) => ({ startX: c.def.points[0].x, gaps: c.def.gaps.length, riding: !!p?.carting, cartX: p?.cartPoint ? Math.round(p.cartPoint.x) : null, speed: Math.round(p?.cartSpeed ?? 0) }));
  }
  private updateMinecarts(player: Player, time: number) {
    for (const c of this.minecarts) {
      const riding = player.carting && player.cartPoint && player.cartPoint.x >= c.def.points[0].x - 80 && player.cartPoint.x <= c.def.points[c.def.points.length - 1].x + 80;
      const pt = riding && player.cartPoint ? player.cartPoint : c.def.points[0];
      const g = c.cart; g.clear();
      const bob = riding ? Math.sin(time / 45) * 1.6 : 0;
      const x = pt.x, y = pt.y + bob;
      // crystal load
      g.fillStyle(0x9fe6ff, 1).fillTriangle(x - 30, y - 44, x - 12, y - 44, x - 21, y - 76);
      g.fillStyle(0xffd94d, 1).fillTriangle(x - 4, y - 46, x + 16, y - 46, x + 6, y - 84);
      g.fillStyle(0xff7ac8, 1).fillTriangle(x + 18, y - 44, x + 34, y - 44, x + 26, y - 70);
      // wooden bucket
      g.fillStyle(0x8a5a2b, 1).fillTriangle(x-52,y-48,x+52,y-48,x+40,y-8).fillTriangle(x-52,y-48,x+40,y-8,x-40,y-8);
      g.lineStyle(4, 0x5a3418, 1).lineBetween(x-52,y-48,x+52,y-48).lineBetween(x+52,y-48,x+40,y-8).lineBetween(x+40,y-8,x-40,y-8).lineBetween(x-40,y-8,x-52,y-48);
      g.lineStyle(3, 0x6b4423, 1).lineBetween(x - 48, y - 32, x + 48, y - 32).lineBetween(x - 18, y - 48, x - 14, y - 8).lineBetween(x + 18, y - 48, x + 14, y - 8);
      g.fillStyle(0xd8a83a, 1).fillRect(x - 54, y - 54, 108, 9);
      // wheels
      for (const wx of [x - 32, x + 32]) {
        g.fillStyle(0x2a2a3a, 1).fillCircle(wx, y - 2, 15);
        g.lineStyle(3, 0xb8b8d0, 1).strokeCircle(wx, y - 2, 15);
        const a = (riding ? pt.x / 15 : 0);
        g.lineBetween(wx - Math.cos(a) * 12, y - 2 - Math.sin(a) * 12, wx + Math.cos(a) * 12, y - 2 + Math.sin(a) * 12);
        g.fillStyle(0xffd94d, 1).fillCircle(wx, y - 2, 4);
      }
    }
  }

  /** Walkable tops for drop shadows. */
  surfaces(): Surface[] {
    const out: Surface[] = [];
    for (const w of this.walls) if (!w.broken && !w.def.hang) out.push({ x0: w.def.x - BLOCK_W / 2, x1: w.def.x + BLOCK_W / 2, y: w.def.y - w.parts.length * BLOCK_H });
    for (const c of this.crates) out.push({ x0: c.body.left, x1: c.body.right, y: c.body.top });
    for (const f of this.poundFloors) if (!f.broken) out.push({ x0: f.def.x - 80, x1: f.def.x + 80, y: f.def.y });
    for (const m of this.movers) out.push({ x0: m.body.left, x1: m.body.right, y: m.body.top });
    for (const c of this.crumbles) if (c.state !== "gone") out.push({ x0: c.x - 44, x1: c.x + 44, y: c.y });
    for (const t of this.targets) if (t.hit) for (const b of t.bridge) out.push({ x0: b.rect.x - 64, x1: b.rect.x + 64, y: b.rect.y - 14 });
    for (const v of this.vineBridges) if (v.state !== "idle") out.push({ x0: v.def.x0, x1: v.def.x0 + this.vineTip(v, this.scene.time.now), y: v.def.y });
    return out;
  }

  /** True when x is inside a standing wall (no ground spawns there). */
  blocked(x: number, margin = 60) {
    if (this.walls.some((w) => !w.broken && !w.def.hang && Math.abs(w.def.x - x) < BLOCK_W / 2 + margin)) return true;
    // F23: no enemy spawns on a seed mound or the flower anchor.
    return this.vineBridges.some((v) => Math.abs(v.def.seedX - x) < margin + 60 || Math.abs(v.def.x1 - x) < margin + 40);
  }

  /** PRUEBA ch11: true once the breakable wall near x has been smashed (used
   *  to hide the down-arrow over the underground entrance). */
  wallBrokenAt(x: number): boolean {
    return this.walls.some((w) => w.def.breakable && Math.abs(w.def.x - x) < 80 && w.broken);
  }

  // ---------------------------------------------------------------- weapons



  /** F15: crystal switch + stone door, all Phaser code (0 new sprites).
   * Hit the crystal with sword/hammer: it lights celeste, door rises with
   * dust and stays open forever (no timer). Door is 140px = jumpable, so
   * it never soft-locks the level or blocks portal/goal. */
  private addCrystalDoor(def: CrystalDoorDef) {
    const sc = this.scene;
    // Stone frame posts + lintel (decorative, no collision above slab).
    const frame = sc.add.graphics().setDepth(13.4);
    frame.fillStyle(0x3a4666, 1);
    frame.fillRect(def.doorX - 62, def.y - 210, 22, 210);
    frame.fillRect(def.doorX + 40, def.y - 210, 22, 210);
    frame.fillRect(def.doorX - 70, def.y - 232, 140, 26);
    frame.lineStyle(3, 0x8fd8ff, 0.55);
    frame.strokeRect(def.doorX - 62, def.y - 210, 22, 210);
    frame.strokeRect(def.doorX + 40, def.y - 210, 22, 210);
    // Door slab: code-drawn stone with cracks + celeste rune line.
    const slab = sc.add.graphics().setDepth(13.5);
    const drawSlab = (g: Phaser.GameObjects.Graphics) => {
      g.clear();
      g.fillStyle(0x55648c, 1).fillRect(-40, -140, 80, 140);
      g.fillStyle(0x46557a, 1).fillRect(-40, -70, 80, 6);
      g.lineStyle(3, 0x2c3757, 1).strokeRect(-40, -140, 80, 140);
      g.lineStyle(2, 0x2c3757, 0.8);
      g.lineBetween(-28, -132, -8, -96); g.lineBetween(-8, -96, -20, -60);
      g.lineBetween(24, -120, 10, -84); g.lineBetween(10, -84, 26, -40);
      g.lineStyle(4, 0x8fd8ff, 0.9).lineBetween(0, -128, 0, -18);
      g.fillStyle(0xbfeaff, 1).fillCircle(0, -72, 7);
    };
    drawSlab(slab);
    slab.setPosition(def.doorX, def.y);
    const body = sc.add.rectangle(def.doorX, def.y - 70, 80, 140).setVisible(false);
    this.wallGroup.add(body);
    // Pedestal + crystal diamond with pulsing glow.
    const ped = sc.add.graphics().setDepth(13.4);
    ped.fillStyle(0x3a4666, 1).fillRect(def.x - 26, def.y - 34, 52, 34);
    ped.fillStyle(0x55648c, 1).fillRect(def.x - 34, def.y - 44, 68, 12);
    const glow = sc.add.graphics().setDepth(13.45);
    glow.fillStyle(0x8fd8ff, 0.20).fillCircle(0, 0, 52);
    glow.fillStyle(0x8fd8ff, 0.16).fillCircle(0, 0, 36);
    glow.setPosition(def.x, def.y - 92);
    const crystal = sc.add.graphics().setDepth(13.6);
    const drawCrystal = (g: Phaser.GameObjects.Graphics, lit: boolean) => {
      g.clear();
      const pts = [new Phaser.Math.Vector2(0,-46),new Phaser.Math.Vector2(24,-8),new Phaser.Math.Vector2(0,38),new Phaser.Math.Vector2(-24,-8)];
      g.fillStyle(lit ? 0x9fe6ff : 0x4d7fa8, 1).fillPoints(pts, true);
      g.fillStyle(lit ? 0xe6fbff : 0x7fb6d9, 0.95).fillTriangle(0, -46, 24, -8, 0, -8);
      g.lineStyle(3, lit ? 0xffffff : 0xbfeaff, 0.95).strokePoints(pts, true);
      g.lineStyle(2, 0xffffff, 0.7).lineBetween(0, -46, 0, 38);
    };
    drawCrystal(crystal, false);
    crystal.setPosition(def.x, def.y - 92);
    (crystal as unknown as { __draw: typeof drawCrystal }).__draw = drawCrystal;
    sc.tweens.add({ targets: [crystal, glow], y: def.y - 100, duration: 900, yoyo: true, repeat: -1, ease: "Sine.inOut" });
    sc.tweens.add({ targets: glow, alpha: 0.45, duration: 700, yoyo: true, repeat: -1, ease: "Sine.inOut" });
    const zone = sc.add.rectangle(def.x, def.y - 90, 84, 120).setVisible(false);
    this.crystalGroup.add(zone);
    this.crystalDoors.push({ def, body, slab, crystal, glow, open: false });
    this.hints.push({ x: def.x - 460, y: def.y, text: "Hit the crystal switch!", shown: false });
  }

  /** F15 state for harness/QA. */
  crystalDoorState() {
    return this.crystalDoors.map((c) => ({ x: c.def.x, doorX: c.def.doorX, open: c.open, slabY: Math.round(c.slab.y), bodyBottom: Math.round((c.body.body as Phaser.Physics.Arcade.StaticBody).bottom) }));
  }

  /** F15: weapon hit on a crystal opens its door for good. */
  crystalAt(r: Phaser.Geom.Rectangle): boolean {
    for (const c of this.crystalDoors) {
      if (c.open) continue;
      const cr = new Phaser.Geom.Rectangle(c.def.x - 42, c.def.y - 150, 84, 120);
      if (!Phaser.Geom.Rectangle.Overlaps(r, cr)) continue;
      c.open = true;
      const draw = (c.crystal as unknown as { __draw: (g: Phaser.GameObjects.Graphics, lit: boolean) => void }).__draw;
      draw(c.crystal, true);
      this.scene.tweens.killTweensOf(c.glow);
      c.glow.setAlpha(1);
      Audio.sfx("target_hit");
      this.scene.fx("fx_spark", "hit", c.def.x, c.def.y - 92, 0.55, 0x9fe6ff);
      this.scene.toast("The stone door rises!");
      this.scene.time.delayedCall(220, () => {
        Audio.sfx("bridge_rise");
        this.scene.cameras.main.shake(420, 0.004);
        const targetY = c.def.y - 168;
        this.scene.tweens.add({
          targets: c.slab, y: targetY, duration: 850, ease: "Quad.inOut",
          onUpdate: () => {
            const sb = c.body.body as Phaser.Physics.Arcade.StaticBody;
            c.body.setPosition(c.def.doorX, c.slab.y - 70);
            sb.reset(c.def.doorX, c.slab.y - 70);
            this.scene.fx("fx_dust", "puff", c.def.doorX - 36, c.def.y, 0.28);
            this.scene.fx("fx_dust", "puff", c.def.doorX + 36, c.def.y, 0.28);
          },
          onComplete: () => {
            // Stays open: slab parked above head height, body with it.
            const sb = c.body.body as Phaser.Physics.Arcade.StaticBody;
            c.body.setPosition(c.def.doorX, targetY - 70);
            sb.reset(c.def.doorX, targetY - 70);
            this.scene.fx("fx_dust", "puff", c.def.doorX, c.def.y, 0.45);
          },
        });
      });
      return true;
    }
    return false;
  }

  /** F13: cracked floor plug flush with the ground (2 wallblock tiles).
   * Walking/jumping/hammer do nothing; only a ground pound breaks it. */
  private addPoundFloor(def: Spot) {
    const body = this.scene.add.rectangle(def.x, def.y + 35, 160, 70).setVisible(false);
    this.wallGroup.add(body);
    const parts = [-40, 40].map((dx) =>
      this.scene.add.image(def.x + dx, def.y + 35, "wallblock_heavy").setDisplaySize(86, 78).setDepth(13.5));
    const g = this.scene.add.graphics().setDepth(13.6);
    g.lineStyle(4, 0xffd36b, 0.9).strokeRect(def.x - 80, def.y + 2, 160, 66);
    this.poundFloors.push({ def, body, parts, outline: g, broken: false });
    this.hints.push({ x: def.x - 520, y: def.y, text: "Hold DOWN in the air: GROUND POUND!", shown: false });
  }

  /** F13 impact: break a marked cracked floor under Angely's feet. */
  poundAt(x: number, feetY: number): boolean {
    for (const f of this.poundFloors) {
      if (f.broken || Math.abs(x - f.def.x) > 90 || Math.abs(feetY - f.def.y) > 24) continue;
      f.broken = true;
      f.outline.destroy();
      f.body.destroy();
      this.wallGroup.refresh();
      Audio.sfx("wall_break");
      for (const part of f.parts) {
        const dirX = part.x < f.def.x ? -1 : 1;
        this.scene.tweens.add({ targets: part, x: part.x + dirX * 140, y: f.def.y + 220, angle: dirX * 160, duration: 520, ease: "Quad.in" });
        this.scene.tweens.add({ targets: part, alpha: 0, delay: 300, duration: 500, onComplete: () => part.destroy() });
      }
      this.scene.fx("fx_dust", "puff", f.def.x - 50, f.def.y, 0.45);
      this.scene.fx("fx_dust", "puff", f.def.x + 50, f.def.y, 0.45);
      return true;
    }
    return false;
  }

  /** Hammer impact: one hit breaks ONE block off the top of a cracked wall
   *  (F2 PRUEBA — was: the whole column at def.hits ?? 3). The column
   *  shrinks block by block; at 2 blocks (140px) it is jumpable (jump peaks
   *  ~165px), and the gem behind it flies to the player only when the last
   *  block breaks. */
  hammerAt(r: Phaser.Geom.Rectangle) {
    if (this.crystalAt(r)) return true;
    if (this.vineAt(r)) return true;
    if (this.crankAt(r)) return true;
    if (this.mirrorAt(r)) return true;
    let hit = false;
    for (const w of this.walls) {
      if (w.broken || !w.def.breakable) continue;
      const h = w.parts.length * BLOCK_H;
      const top = w.def.hang ? w.def.y : w.def.y - h;
      const wr = new Phaser.Geom.Rectangle(w.def.x - BLOCK_W / 2 - 20, top, BLOCK_W + 40, h);
      if (Phaser.Geom.Rectangle.Overlaps(r, wr)) {
        hit = true;
        this.breakOneBlock(w, r);
      }
    }
    return hit;
  }

  /** F2 (PRUEBA): break the top remaining block off a cracked wall — the
   *  tilemap removeTileAt equivalent (this engine has no tilemap; walls are
   *  data-driven columns). The block flies off as debris (chunks + dust +
   *  sparks, same treatment as the old whole-column break), the physics
   *  body shrinks to the blocks still standing, and the survivors advance
   *  one crack stage. No new art: wallblock_* stages + chunks + fx only. */
  private breakOneBlock(w: Wall, r: Phaser.Geom.Rectangle) {
    const dir = w.def.hang ? 1 : -1;
    const top = w.parts.pop() as Phaser.GameObjects.Image | undefined;
    if (!top) return;
    w.hits++;
    const remaining = w.parts.length;
    const blockY = top.y;
    // Impact point: hammer rect clamped onto the broken block.
    const ix = Phaser.Math.Clamp((r.left + r.right) / 2, w.def.x - BLOCK_W / 2, w.def.x + BLOCK_W / 2);
    Audio.sfx("tok");
    if (remaining === 1) Audio.sfx("crunch");
    this.scene.cameras.main.shake(remaining === 0 ? 260 : 120, remaining === 0 ? 0.012 : 0.006);
    this.scene.fx("fx_dust", "puff", ix, blockY, 0.35);
    for (let i = 0; i < 3; i++) this.scene.fx("fx_spark", "hit", ix + Phaser.Math.Between(-14, 14), blockY + Phaser.Math.Between(-14, 14), 0.22, 0xffc35a);
    // The block itself flies off as debris (v63 beat-on-the-ground: fly
    // first, fade after a 350ms delay over 650ms, ~1.0s visible).
    const dirX = this.scene.player.x < w.def.x ? 1 : -1;
    this.scene.tweens.add({
      targets: top,
      x: top.x + dirX * Phaser.Math.Between(80, 260),
      y: w.def.y + 40 + Phaser.Math.Between(0, 60),
      angle: dirX * Phaser.Math.Between(90, 300),
      duration: 450,
      ease: "Quad.in",
    });
    this.scene.tweens.add({ targets: top, alpha: 0, delay: 350, duration: 650, onComplete: () => top.destroy() });
    // Rubble chunks burst out of the broken block.
    for (let k = 0; k < 2; k++) {
      const key = `wallblock_chunk${Phaser.Math.Between(0, WALLBLOCK_CHUNKS - 1)}`;
      if (!this.scene.textures.exists(key)) continue;
      const c = this.scene.add.image(w.def.x + Phaser.Math.Between(-20, 20), blockY, key).setDepth(13.2);
      // v63: ch4 rubble reads as ice too (same 0xdfe9ff tint as the wall parts).
      if (this.chapter.id === 4) c.setTint(0xdfe9ff);
      const srcImg = this.scene.textures.get(key).getSourceImage() as HTMLImageElement;
      c.setScale(54 / Math.max(srcImg.width, srcImg.height));
      this.scene.tweens.add({
        targets: c,
        x: c.x + dirX * Phaser.Math.Between(40, 200),
        y: blockY + 50 + Phaser.Math.Between(0, 70),
        angle: dirX * Phaser.Math.Between(90, 300),
        duration: 450 + k * 60,
        ease: "Quad.in",
      });
      this.scene.tweens.add({ targets: c, alpha: 0, delay: 350, duration: 650, onComplete: () => c.destroy() });
    }
    // First hit kills the gold glint; the secret is out.
    if (w.hits === 1 && w.glint) {
      w.glintTween?.stop();
      w.glint.destroy();
      w.glint = undefined;
    }
    // Survivors advance one crack stage: hit 1 -> cracked, hit 2+ -> heavy.
    const stage = WALLBLOCK_STAGE[Math.min(w.hits, WALLBLOCK_STAGE.length - 1)];
    for (const p of w.parts) (p as Phaser.GameObjects.Image).setTexture(stage);
    // Shrink the physics body to the blocks still standing.
    w.body.destroy();
    if (remaining === 0) {
      w.broken = true;
      this.wallGroup.refresh();
      Audio.sfx("wall_break");
      this.scene.fx("fx_dust", "puff", w.def.x - 40, w.def.y, 0.4);
      this.scene.fx("fx_dust", "puff", w.def.x + 40, w.def.y, 0.4);
      // Payoff: the gem behind the wall flies to the player.
      this.scene.flyGemToPlayer(w.def.x, w.def.y - (w.def.blocks * BLOCK_H) / 2);
      return;
    }
    const h = remaining * BLOCK_H;
    const body = this.scene.add.rectangle(w.def.x, w.def.y + (dir * h) / 2, BLOCK_W, h).setVisible(false);
    this.wallGroup.add(body);
    w.body = body;
    this.wallGroup.refresh();
  }

  /** Sword against a cracked wall just clinks. */
  swordAt(r: Phaser.Geom.Rectangle) {
    if (this.crystalAt(r)) return true;
    if (this.vineAt(r)) return true;
    if (this.crankAt(r)) return true;
    if (this.mirrorAt(r)) return true;
    for (const w of this.walls) {
      if (w.broken || !w.def.breakable) continue;
      const wr = new Phaser.Geom.Rectangle(w.def.x - BLOCK_W / 2, w.def.y - w.def.blocks * BLOCK_H, BLOCK_W, w.def.blocks * BLOCK_H);
      if (Phaser.Geom.Rectangle.Overlaps(r, wr)) {
        Audio.sfx("sword_clink");
        if (!this.swordWarned) {
          this.swordWarned = true;
          this.scene.toast(this.scene.player.weapons.includes("hammer") ? "Too hard for the sword. Switch to the HAMMER!" : "Too hard for the sword!");
        }
        return true;
      }
    }
    return false;
  }

  /** Arrow vs star targets. Returns true if one was hit. */
  arrowAt(r: Phaser.Geom.Rectangle) {
    if (this.vineAt(r)) return true;
    if (this.crankAt(r)) return true;
    if (this.mirrorAt(r)) return true;
    for (const t of this.targets) {
      if (t.hit) continue;
      const tr = new Phaser.Geom.Rectangle(t.img.x - 38, t.img.y - 38, 76, 76);
      if (!Phaser.Geom.Rectangle.Overlaps(r, tr)) continue;
      t.hit = true;
      Audio.sfx("target_hit");
      this.scene.fx("fx_spark", "hit", t.img.x, t.img.y, 0.5, 0xffe27a);
      this.scene.tweens.killTweensOf(t.img);
      this.scene.tweens.add({ targets: t.img, scale: 1.5, alpha: 0, angle: 360, duration: 600, onComplete: () => t.img.destroy() });
      this.scene.time.delayedCall(350, () => {
        Audio.sfx("bridge_rise");
        this.scene.cameras.main.shake(300, 0.003);
        t.bridge.forEach((b, i) => {
          this.scene.tweens.add({ targets: b.img, y: b.y, alpha: 1, duration: 520, delay: i * 110, ease: "Back.out" });
          this.scene.time.delayedCall(i * 110 + 300, () => {
            (b.rect.body as Phaser.Physics.Arcade.StaticBody).enable = true;
          });
        });
        this.scene.toast("A bridge rises!");
      });
      return true;
    }
    return false;
  }

  // ---------------------------------------------------------------- F23 vine bridge

  /** F23: seed mound + sprout at the left edge; deck segments are one-way
   * bodies in bridgeGroup, disabled until the growing tip reaches them.
   * The seed hit zone rides crystalGroup so projectile/arrow overlaps in
   * GameScene trigger it exactly like the F15 crystal. 0 new sprites:
   * everything is code-drawn Graphics + Phaser leaf particles. */
  private addVineBridge(def: VineBridgeDef) {
    const g = this.scene.add.graphics().setDepth(13.7);
    const segW = 90;
    const n = Math.max(1, Math.ceil((def.x1 - def.x0) / segW));
    const segs: VineBridge["segs"] = [];
    for (let i = 0; i < n; i++) {
      const cx = def.x0 + (i + 0.5) * segW;
      const { body } = this.oneWayBody(cx, def.y, segW + 6, this.vineGroup);
      body.enable = false;
      segs.push({ cx, body: body as unknown as Phaser.Physics.Arcade.StaticBody });
    }
    const zone = this.scene.add.rectangle(def.seedX, def.seedY - 46, 96, 110).setVisible(false);
    this.crystalGroup.add(zone);
    const v: VineBridge = { def, g, segs, state: "idle", growStart: 0, lastLeaf: 0 };
    this.vineBridges.push(v);
    this.hints.push({ x: def.seedX - 460, y: def.seedY, text: "Hit the big seed! A vine bridge will grow", shown: false, when: () => v.state === "idle" });
  }

  /** QA state: [{x0,x1,grown,growing}] per bridge. */
  vineBridgeState() {
    return this.vineBridges.map((v) => ({ x0: v.def.x0, x1: v.def.x1, grown: v.state === "grown", growing: v.state === "growing" }));
  }

  /** Growing tip x (x0 idle, x1 grown, linear over ~2s while growing). */
  private vineTip(v: VineBridge, time: number): number {
    if (v.state === "idle") return v.def.x0;
    if (v.state === "grown") return v.def.x1;
    const k = Math.min(1, (time - v.growStart) / 2000);
    return v.def.x0 + k * (v.def.x1 - v.def.x0);
  }

  /** F23: any weapon hit on the seed starts the growth, once, forever. */
  vineAt(r: Phaser.Geom.Rectangle): boolean {
    for (const v of this.vineBridges) {
      if (v.state !== "idle") continue;
      const sr = new Phaser.Geom.Rectangle(v.def.seedX - 48, v.def.seedY - 101, 96, 110);
      if (!Phaser.Geom.Rectangle.Overlaps(r, sr)) continue;
      v.state = "growing";
      v.growStart = this.scene.time.now;
      v.lastLeaf = 0;
      Audio.sfx("target_hit");
      this.scene.fx("fx_spark", "hit", v.def.seedX, v.def.seedY - 46, 0.5, 0xb8ff9a);
      this.leafBurst(v.def.seedX, v.def.seedY - 50, 14);
      this.scene.toast("The vine bridge is growing!");
      return true;
    }
    return false;
  }

  private leafBurst(x: number, y: number, count: number) {
    const emitter = this.scene.add.particles(x, y, "dot", {
      lifespan: { min: 500, max: 1000 },
      speed: { min: 30, max: 110 },
      angle: { min: 0, max: 360 },
      scale: { start: 0.55, end: 0 },
      alpha: { start: 0.95, end: 0 },
      tint: [0x57c84d, 0x8fe06a, 0x2e7d32, 0xc6f29a],
      gravityY: 130,
      quantity: count,
    });
    emitter.setDepth(58);
    emitter.explode(count);
    this.scene.time.delayedCall(1100, () => emitter.destroy());
  }

  private updateVineBridges(time: number) {
    for (const v of this.vineBridges) {
      const d = v.def;
      if (v.state === "growing") {
        const tip = this.vineTip(v, time);
        for (const s of v.segs) if (!s.body.enable && s.cx <= tip) s.body.enable = true;
        if (time - v.lastLeaf > 110) {
          v.lastLeaf = time;
          this.leafBurst(tip, d.y - 8, 5);
        }
        if (tip >= d.x1) {
          v.state = "grown";
          for (const s of v.segs) s.body.enable = true;
          Audio.sfx("bridge_rise");
          this.leafBurst(d.x1, d.y - 30, 18);
          this.scene.fx("fx_spark", "hit", d.x1, d.y - 34, 0.55, 0xff9ad4);
          this.scene.toast("The vine bridge bloomed! Cross it");
        }
      }
      this.drawVineBridge(v, time);
    }
  }

  /** Code-drawn: mound + big seed + sprout (left), dark-green deck with
   * cream edge + leaves (grown part only), pink flower at the far end
   * (bud while growing/idle, open bloom once grown). */
  private drawVineBridge(v: VineBridge, time: number) {
    const d = v.def;
    const g = v.g;
    g.clear();
    const tip = this.vineTip(v, time);
    // Deck: thick dark-green vine band under a cream top edge at y.
    if (tip > d.x0 + 4) {
      const sag = (x: number) => Math.sin(((x - d.x0) / Math.max(1, d.x1 - d.x0)) * Math.PI) * 10;
      g.fillStyle(0x1e5631, 1);
      g.beginPath();
      g.moveTo(d.x0, d.y + 2);
      for (let x = d.x0; x <= tip; x += 30) g.lineTo(x, d.y + 2 + sag(x));
      g.lineTo(tip, d.y + 2 + sag(tip));
      for (let x = tip; x >= d.x0; x -= 30) g.lineTo(x, d.y + 30 + sag(x));
      g.closePath().fillPath();
      // Cream walkable edge.
      g.lineStyle(5, 0xfff3d6, 1);
      g.beginPath();
      g.moveTo(d.x0, d.y + 1);
      for (let x = d.x0; x <= tip; x += 30) g.lineTo(x, d.y + 1 + sag(x) * 0.35);
      g.lineTo(tip, d.y + 1 + sag(tip) * 0.35);
      g.strokePath();
      // Twisted vine strands + leaves along the deck.
      g.lineStyle(3, 0x2e7d32, 0.9);
      g.beginPath();
      for (let x = d.x0; x <= tip; x += 24) {
        const yy = d.y + 16 + sag(x) + Math.sin(x / 46) * 5;
        if (x === d.x0) g.moveTo(x, yy); else g.lineTo(x, yy);
      }
      g.strokePath();
      for (let x = d.x0 + 40; x < tip - 10; x += 78) {
        const up = Math.floor(x / 78) % 2 === 0;
        const ly = d.y + (up ? -6 : 34) + sag(x);
        g.fillStyle(up ? 0x57c84d : 0x3d9b4f, 1).fillEllipse(x, ly, 34, 15);
        g.fillStyle(0x8fe06a, 0.9).fillEllipse(x + 12, ly + (up ? 5 : -5), 22, 11);
      }
      // Growing tip bud.
      if (v.state === "growing") {
        g.fillStyle(0x8fe06a, 1).fillCircle(tip, d.y + 8, 13);
        g.fillStyle(0xff9ad4, 1).fillCircle(tip + 6, d.y - 2, 7);
      }
    }
    // Far-end anchor post + pink flower (destination marker).
    g.fillStyle(0x4a3220, 1).fillRect(d.x1 - 7, d.y - 6, 14, 44);
    const bloom = v.state === "grown" ? 1 : 0.45;
    const fx = d.x1, fy = d.y - 26;
    g.lineStyle(4, 0x2e7d32, 1).lineBetween(fx, d.y, fx, fy + 8);
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 + Math.sin(time / 600) * 0.08;
      g.fillStyle(0xff7ac8, 0.95).fillEllipse(fx + Math.cos(a) * 15 * bloom, fy + Math.sin(a) * 15 * bloom, 24 * bloom, 15 * bloom);
    }
    g.fillStyle(0xffe27a, 1).fillCircle(fx, fy, 8 * bloom + 2);
    // Seed mound + big seed + sprout (left anchor). Pulses while idle.
    const pulse = v.state === "idle" ? 1 + Math.sin(time / 280) * 0.05 : 1;
    g.fillStyle(0x4a3220, 1).fillEllipse(d.seedX, d.seedY + 2, 118, 34);
    g.fillStyle(0x5d4028, 1).fillEllipse(d.seedX, d.seedY - 4, 92, 28);
    if (v.state === "idle") {
      g.lineStyle(3, 0xb8ff9a, 0.55 + Math.sin(time / 280) * 0.3).strokeCircle(d.seedX, d.seedY - 46, 52 * pulse);
    }
    g.fillStyle(0x7a4a21, 1).fillEllipse(d.seedX, d.seedY - 44, 62 * pulse, 80 * pulse);
    g.fillStyle(0x9a6530, 1).fillEllipse(d.seedX - 10, d.seedY - 58, 34 * pulse, 48 * pulse);
    g.lineStyle(3, 0x5d3413, 0.9);
    g.beginPath().arc(d.seedX, d.seedY - 44, 22 * pulse, -1.2, 1.2, false).strokePath();
    // Sprout leaves on top.
    const sway = Math.sin(time / 420 + d.seedX) * 4;
    g.lineStyle(4, 0x2e7d32, 1).lineBetween(d.seedX, d.seedY - 82 * pulse, d.seedX + sway, d.seedY - 104);
    g.fillStyle(0x57c84d, 1).fillEllipse(d.seedX - 16 + sway, d.seedY - 106, 36, 16);
    g.fillStyle(0x8fe06a, 1).fillEllipse(d.seedX + 16 + sway, d.seedY - 112, 36, 16);
  }


  // ---------------------------------------------------------------- F29 crank bridge

  /** F29: golden crank + plank deck standing vertical at the pit edge.
   * Hit the crank (ACTION/projectile, crystalGroup pattern) and the deck
   * swings down 90 degrees over ~1.1s; hit again to raise it. Deck
   * segments are one-way bodies enabled only once flat. No timer. */
  private addCrankBridge(def: CrankBridgeDef) {
    const g = this.scene.add.graphics().setDepth(13.8);
    const segW = 90;
    const n = Math.max(1, Math.ceil((def.x1 - def.x0) / segW));
    const segs: CrankBridge["segs"] = [];
    for (let i = 0; i < n; i++) {
      const cx = def.x0 + (i + 0.5) * segW;
      const { body } = this.oneWayBody(cx, def.y, segW + 6, this.vineGroup);
      body.enable = false;
      segs.push({ cx, body: body as unknown as Phaser.Physics.Arcade.StaticBody });
    }
    const zone = this.scene.add.rectangle(def.crankX, def.y - 70, 110, 150).setVisible(false);
    this.crystalGroup.add(zone);
    const c: CrankBridge = { def, g, segs, k: 0, target: 0, startK: 0, startAt: 0, lastHit: -9999 };
    this.crankBridges.push(c);
    this.hints.push({ x: def.crankX - 520, y: def.y, text: "Hit the golden crank! The bridge swings down", shown: false, when: () => c.target === 0 });
  }

  crankState() {
    return this.crankBridges.map((c) => ({ x0: c.def.x0, x1: c.def.x1, k: +c.k.toFixed(2), down: c.k >= 0.98, up: c.k <= 0.02 }));
  }

  /** Any weapon hit on the crank toggles the bridge (600ms cooldown). */
  crankAt(r: Phaser.Geom.Rectangle): boolean {
    for (const c of this.crankBridges) {
      const cr = new Phaser.Geom.Rectangle(c.def.crankX - 55, c.def.y - 145, 110, 150);
      if (!Phaser.Geom.Rectangle.Overlaps(r, cr)) continue;
      const now = this.scene.time.now;
      if (now - c.lastHit < 600) return true;
      c.lastHit = now;
      c.startK = c.k;
      c.startAt = now;
      c.target = c.target === 1 ? 0 : 1;
      Audio.sfx("target_hit");
      this.scene.fx("fx_spark", "hit", c.def.crankX, c.def.y - 70, 0.55, 0xffd98a);
      this.leafBurst(c.def.crankX, c.def.y - 70, 10);
      this.scene.toast(c.target === 1 ? "The crank bridge swings down!" : "The crank bridge rises!");
      return true;
    }
    return false;
  }

  private updateCrankBridges(time: number) {
    for (const c of this.crankBridges) {
      if (c.k !== c.target) {
        const t = Math.min(1, (time - c.startAt) / 1100);
        const e = t * t * (3 - 2 * t); // smoothstep: heavy deck ease
        c.k = c.startK + (c.target - c.startK) * e;
        if (t >= 1) {
          c.k = c.target;
          Audio.sfx("bridge_rise");
          this.scene.cameras.main.shake(160, 0.0025);
          if (c.target === 1) this.scene.toast("Bridge down! Cross it");
        }
      }
      const flat = c.k >= 0.98;
      for (const s of c.segs) if (s.body.enable !== flat) s.body.enable = flat;
      this.drawCrankBridge(c, time);
    }
  }

  /** Detailed code-drawn deck: shaded planks with grain, iron bands,
   * side rails, pivot gear + chains, golden crank wheel with spokes. */
  private drawCrankBridge(c: CrankBridge, time: number) {
    const d = c.def, g = c.g;
    g.clear();
    const len = d.x1 - d.x0;
    const ang = -Math.PI / 2 * (1 - c.k); // -90deg vertical -> 0 flat
    const px = d.x0, py = d.y;
    const dirX = Math.cos(ang), dirY = Math.sin(ang);
    const nX = -dirY, nY = dirX; // deck normal (up when flat)
    const pt = (along: number, off: number) => ({ x: px + dirX * along + nX * off, y: py + dirY * along + nY * off });
    // Chains from far post top to deck tip (taut when flat).
    g.lineStyle(3, 0x3a3f4a, 0.85);
    const tip = pt(len - 8, 6);
    g.lineBetween(d.x1 + 6, d.y - 92, tip.x, tip.y);
    g.lineBetween(d.x0 - 6, d.y - 92, pt(10, 6).x, pt(10, 6).y);
    // Deck body: layered planks with wood shading + grain lines.
    const plank = (off0: number, off1: number, color: number, alpha = 1) => {
      const a = pt(0, off0), b = pt(len, off0), cc = pt(len, off1), e = pt(0, off1);
      g.fillStyle(color, alpha).fillPoints([a, b, cc, e] as Phaser.Math.Vector2[], true);
    };
    plank(4, -26, 0x5d3a1e);          // dark underside
    plank(4, -6, 0x8a5a2e);           // main wood
    plank(4, 0, 0xb07a3e);            // lit top edge
    plank(0, -2, 0xd9a45c);           // sun highlight strip
    g.lineStyle(2, 0x4a2c14, 0.75);
    for (let s = 46; s < len; s += 46) { const a = pt(s, 3), b = pt(s, -24); g.lineBetween(a.x, a.y, b.x, b.y); }
    g.lineStyle(1.5, 0x6e4520, 0.6);
    for (const off of [-10, -17]) { const a = pt(6, off), b = pt(len - 6, off); g.lineBetween(a.x, a.y, b.x, b.y); }
    // Iron bands + rivets.
    for (let s = 90; s < len; s += 150) {
      const a = pt(s - 7, 5), b = pt(s + 7, 5), cc = pt(s + 7, -27), e = pt(s - 7, -27);
      g.fillStyle(0x454b59, 1).fillPoints([a, b, cc, e] as Phaser.Math.Vector2[], true);
      g.fillStyle(0x9aa3b5, 1);
      for (const off of [-2, -20]) { const r = pt(s, off); g.fillCircle(r.x, r.y, 2.6); }
    }
    // Side rail posts + rope (only reads when deck is down-ish).
    if (c.k > 0.55) {
      g.lineStyle(3, 0xc9a86a, 0.9);
      const a = pt(14, 44), b = pt(len - 14, 44);
      g.lineBetween(a.x, a.y, b.x, b.y);
      g.fillStyle(0x6e4520, 1);
      for (let s = 14; s < len; s += 92) { const p0 = pt(s, 4), p1 = pt(s, 46); g.lineStyle(6, 0x6e4520, 1).lineBetween(p0.x, p0.y, p1.x, p1.y); }
    }
    // Anchor posts both sides with caps.
    for (const postX of [d.x0 - 8, d.x1 + 8]) {
      g.fillStyle(0x4a3220, 1).fillRect(postX - 9, d.y - 96, 18, 100);
      g.fillStyle(0x6e4a28, 1).fillRect(postX - 9, d.y - 96, 7, 100);
      g.fillStyle(0xffc95e, 1).fillCircle(postX, d.y - 100, 9);
      g.fillStyle(0xffe9a8, 1).fillCircle(postX - 3, d.y - 103, 3.5);
    }
    // Pivot gear at deck base.
    const gear = (cx: number, cy: number, r: number, rot: number, col: number, hi: number) => {
      g.fillStyle(col, 1);
      for (let i = 0; i < 8; i++) {
        const a = rot + (i / 8) * Math.PI * 2;
        g.fillCircle(cx + Math.cos(a) * r, cy + Math.sin(a) * r, r * 0.34);
      }
      g.fillCircle(cx, cy, r);
      g.fillStyle(hi, 1).fillCircle(cx - r * 0.3, cy - r * 0.3, r * 0.42);
      g.fillStyle(0x2a1c0e, 1).fillCircle(cx, cy, r * 0.3);
    };
    gear(px, py - 8, 24, c.k * Math.PI * 1.5, 0xb8860b, 0xffd98a);
    // Golden crank: post, wheel with spokes, handle. Pulses glow.
    const cx = d.crankX, cy = d.y - 70;
    g.fillStyle(0x4a3220, 1).fillRect(cx - 8, cy, 16, 72);
    g.fillStyle(0x6e4a28, 1).fillRect(cx - 8, cy, 6, 72);
    const pulse = 0.5 + Math.sin(time / 300) * 0.25;
    g.lineStyle(3, 0xffd98a, pulse).strokeCircle(cx, cy, 46);
    const rot = c.k * Math.PI * 4 + (c.k !== c.target ? time / 90 : 0);
    g.lineStyle(7, 0xd9a41e, 1).strokeCircle(cx, cy, 36);
    g.lineStyle(3, 0xffe9a8, 0.9).strokeCircle(cx, cy, 36);
    for (let i = 0; i < 4; i++) {
      const a = rot + (i / 4) * Math.PI * 2;
      g.lineStyle(6, 0xb8860b, 1).lineBetween(cx, cy, cx + Math.cos(a) * 36, cy + Math.sin(a) * 36);
    }
    const hx = cx + Math.cos(rot) * 48, hy = cy + Math.sin(rot) * 48;
    g.lineStyle(7, 0x8a5a2e, 1).lineBetween(cx + Math.cos(rot) * 34, cy + Math.sin(rot) * 34, hx, hy);
    g.fillStyle(0xff5a7a, 1).fillCircle(hx, hy, 10);
    g.fillStyle(0xffb8c8, 1).fillCircle(hx - 3, hy - 3, 4);
    gear(cx, cy, 13, rot, 0xd9a41e, 0xffe9a8);
  }

  /** Unhit targets in front of the archer, for gentle auto-aim. */
  aimPoints(): { x: number; y: number }[] {
    return [
      ...this.targets.filter((t) => !t.hit).map((t) => ({ x: t.img.x, y: t.img.y })),
      ...this.vineBridges.filter((v) => v.state === "idle").map((v) => ({ x: v.def.seedX, y: v.def.seedY - 46 })),
      ...this.crankBridges.map((c) => ({ x: c.def.crankX, y: c.def.y - 70 })),
    ];
  }
}

function ensureUrchinTexture(scene: Phaser.Scene) {
  if (scene.textures.exists("urchin")) return;
  const g = scene.make.graphics({}, false);
  const c = 40;
  const spikes: Phaser.Math.Vector2[] = [];
  for (let i = 0; i < 28; i++) {
    const r = i % 2 ? 22 : 38;
    const a = (i * Math.PI) / 14;
    spikes.push(new Phaser.Math.Vector2(c + Math.cos(a) * r, c + Math.sin(a) * r));
  }
  g.fillStyle(0x2a1640, 1).fillPoints(spikes, true);
  g.fillStyle(0x8a3fd1, 1).fillCircle(c, c, 21);
  g.fillStyle(0xc77dff, 1).fillCircle(c - 5, c - 6, 11);
  g.fillStyle(0xffffff, 1).fillCircle(c - 7, c - 3, 4).fillCircle(c + 7, c - 3, 4);
  g.fillStyle(0x2a1640, 1).fillCircle(c - 6, c - 2, 2).fillCircle(c + 8, c - 2, 2);
  g.generateTexture("urchin", 80, 80);
  g.destroy();
}

function ensureTargetTexture(scene: Phaser.Scene) {
  if (scene.textures.exists("target")) return;
  // v63: redrawn at 192x192 (was 96) with real volume — the old flat
  // concentric circles read as a flat sticker on the phone. Linear-gradient
  // disc (light top-left -> dark bottom-right), a bevelled star (dark offset
  // copy behind the bright star), and a gloss dot. Display scale in
  // addTarget is 0.45 so it still renders ~86px, just sharper + deeper.
  const S = 192;
  const c = S / 2;
  const g = scene.make.graphics({}, false);
  g.fillStyle(0x2a1640, 1).fillCircle(c, c, 94);
  g.fillGradientStyle(0xffe9a8, 0xffd36b, 0xffb347, 0xcc7a1a, 1).fillCircle(c, c, 88);
  g.fillStyle(0xff6f91, 1).fillCircle(c, c, 64);
  g.fillStyle(0xfff4d6, 1).fillCircle(c, c, 44);
  // Bevelled star: dark-gold offset copy, then the bright star on top.
  const star = (dx: number, dy: number, color: number) => {
    const pts: Phaser.Math.Vector2[] = [];
    for (let i = 0; i < 10; i++) {
      const r = i % 2 ? 14 : 34;
      const a = -Math.PI / 2 + (i * Math.PI) / 5;
      pts.push(new Phaser.Math.Vector2(c + dx + Math.cos(a) * r, c + dy + Math.sin(a) * r));
    }
    g.fillStyle(color, 1).fillPoints(pts, true);
  };
  star(5, 7, 0xb97a00);
  star(0, 0, 0xffb000);
  // Gloss dot, upper-left, for the rounded-volume read.
  g.fillStyle(0xffffff, 0.35).fillCircle(c - 52, c - 56, 12);
  g.lineStyle(4, 0x2a1640, 1).strokeCircle(c, c, 88);
  g.generateTexture("target", S, S);
  g.destroy();
}
