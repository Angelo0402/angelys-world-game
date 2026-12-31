import Phaser from "phaser";
import { AUDIO_FILES } from "../audio/manifest";
import { BACKDROPS, PROPS, SPRITES, type SpriteKey } from "./sprites.gen";
import { queueHudIcons } from "../ui/gameHudArt";

/** Breakable-wall block stages + rubble chunks (approved ChatGPT sprites,
 *  cut from green, installed as .webp next to the chapter props). Loaded
 *  explicitly here instead of PROPS so sprites.gen.ts stays generator-owned. */
const WALLBLOCK_FILES: Record<string, string> = {
  wallblock_intact: "assets/runtime/props/wallblock_intact.webp",
  wallblock_cracked: "assets/runtime/props/wallblock_cracked.webp",
  wallblock_heavy: "assets/runtime/props/wallblock_heavy.webp",
};
for (let i = 0; i < 12; i++) WALLBLOCK_FILES[`wallblock_chunk${i}`] = `assets/runtime/props/wallblock_chunk${i}.webp`;

// v61: ch1 ambient butterflies cut from Angelo's forest sheet (not a
// spritesheet prop -- loaded explicitly, same pattern as WALLBLOCK_FILES).
const BUTTERFLY_FILES: Record<string, string> = {
  atmo_butterfly_yellow: "assets/runtime/atmo_butterfly_yellow.webp",
  atmo_butterfly_pink: "assets/runtime/atmo_butterfly_pink.webp",
};

// bg11 (ch11 Graveyard, Option A, approved 2026-11-13). Loaded explicitly
// here, same pattern as WALLBLOCK_FILES, so sprites.gen.ts stays
// generator-owned. Sky is opaque JPEG; mid/fg are WebP (alpha preserved,
// ~3x smaller than PNG at these sizes).
const CH20_FILES: Record<string, string> = {
  bg20: "assets/runtime/backdrops/bg20.jpg",
  splash20: "assets/runtime/backdrops/splash20.jpg",
  ground_20: "assets/runtime/props/ground_20.webp",
  plat_l_20: "assets/runtime/props/plat_l_20.webp",
  plat_m_20: "assets/runtime/props/plat_m_20.webp",
  plat_s_20: "assets/runtime/props/plat_s_20.webp",
  spikes_20: "assets/runtime/props/spikes_20.webp",
};
// Chapter 20 parade animals: ChatGPT strips (Angelo 2026-12-30), animals
// extracted 6 frames each, Angely removed. Loaded as spritesheets.
const PARADE_SHEETS: Record<string, { file: string; frameWidth: number; frameHeight: number }> = {
  parade_duck: { file: "assets/runtime/parade_duck.webp", frameWidth: 102, frameHeight: 125 },
  parade_bunny: { file: "assets/runtime/parade_bunny.webp", frameWidth: 139, frameHeight: 145 },
  parade_kitty: { file: "assets/runtime/parade_kitty.webp", frameWidth: 142, frameHeight: 137 },
  parade_hedge: { file: "assets/runtime/parade_hedge.webp", frameWidth: 139, frameHeight: 118 },
};
const CH21_FILES: Record<string, string> = {
  bg21: "assets/runtime/backdrops/bg21.jpg",
  splash21: "assets/runtime/backdrops/splash21.jpg",
  ground_21: "assets/runtime/props/ground_21.webp",
  plat_l_21: "assets/runtime/props/plat_l_21.webp",
  plat_m_21: "assets/runtime/props/plat_m_21.webp",
  plat_s_21: "assets/runtime/props/plat_s_21.webp",
  spikes_21: "assets/runtime/props/spikes_21.webp",
};
const BG11_FILES: Record<string, string> = {
  bg11_sky: "assets/runtime/backdrops/bg11_sky.jpg",
  bg11_mid: "assets/runtime/backdrops/bg11_mid.webp",
  bg11_fg: "assets/runtime/backdrops/bg11_fg.webp",
  // v102: underworld cave backdrop + transparent foreground rocks (approved
  // 2026-11-17). PNG: the fg layer needs real alpha; the cave scene is
  // opaque but stays PNG to avoid a lossy re-encode of approved art.
  bg11_underworld: "assets/runtime/backdrops/bg11_underworld.png",
  bg11_underworld_fg: "assets/runtime/backdrops/bg11_underworld_fg.png",
  // splash11 (2026-12-15): ch11 own loading/thumbnail (bg11_sky + fg band),
  // replaces the splash10 placeholder Angelo flagged.
  splash11: "assets/runtime/backdrops/splash11.jpg",
};

// ch11 chest + coin (v93, approved 2026-11-15): real ChatGPT art, replacing
// the code-drawn stand-ins. Loaded explicitly here, same pattern as
// WALLBLOCK_FILES, so sprites.gen.ts stays generator-owned. Keys "chest" /
// "coin" match the GameScene texture keys; ensureChestTexture /
// ensureCoinTexture in GameScene remain as fallbacks if the files ever
// fail to load.
const CH11_FILES: Record<string, string> = {
  chest: "assets/runtime/props/chest_11.png",
  coin: "assets/runtime/props/coin_11.png",
};

// v94 PRUEBA: reactive HUD portraits (Angelo 2026-11-15, approved) —
// ChatGPT art, same Angely in all 4 states. Loaded explicitly here, same
// pattern as CH11_FILES, so sprites.gen.ts stays generator-owned.
const HUD_PORTRAIT_FILES: Record<string, string> = {
  hud_portrait_neutral: "assets/runtime/hud_portrait_neutral.png",
  hud_portrait_hurt: "assets/runtime/hud_portrait_hurt.png",
  hud_portrait_scared: "assets/runtime/hud_portrait_scared.png",
  hud_portrait_happy: "assets/runtime/hud_portrait_happy.png",
};

// v106 PRUEBA (2026-11-24, Angelo: pixelfx effects in every chapter):
// pixelfx v0.3.1 effects exported as sprite sheets with the repo's own
// render tool (`node tools/render.mjs <id> --sheet --bg none --no-actor
// --fps 10`). Only the needed sheets are vendored — never the whole library.
// Keys are pfx_<name>. frameWidth/Height are the effect's native canvas
// size from `tools/list.mjs` (verified against each sheet's JSON).
// All sheets are native scale (the game renders linear-filtered; overlays
// are atmospheric so softness is fine, accents are small). Overlays are
// displayed 4x as ADD-blend sky layers.
const PIXELFX_SHEETS: Record<string, { file: string; frameWidth: number; frameHeight: number }> = {
  // Full-screen weather overlays (320x180, 1x).
  pfx_fireflies: { file: "assets/runtime/pixelfx/fireflies.png", frameWidth: 320, frameHeight: 180 },
  pfx_fog: { file: "assets/runtime/pixelfx/fog.png", frameWidth: 320, frameHeight: 180 },
  pfx_snow: { file: "assets/runtime/pixelfx/snow.png", frameWidth: 320, frameHeight: 180 },
  pfx_aurora: { file: "assets/runtime/pixelfx/aurora.png", frameWidth: 320, frameHeight: 180 },
  pfx_storm: { file: "assets/runtime/pixelfx/storm.png", frameWidth: 320, frameHeight: 180 },
  pfx_god_rays: { file: "assets/runtime/pixelfx/god-rays.png", frameWidth: 320, frameHeight: 180 },
  pfx_cherry_blossoms: { file: "assets/runtime/pixelfx/cherry-blossoms.png", frameWidth: 320, frameHeight: 180 },
  pfx_shooting_stars: { file: "assets/runtime/pixelfx/shooting-stars.png", frameWidth: 320, frameHeight: 180 },
  // Ambient accents (native dims).
  pfx_butterfly: { file: "assets/runtime/pixelfx/butterfly.png", frameWidth: 128, frameHeight: 88 },
  pfx_ghost: { file: "assets/runtime/pixelfx/ghost.png", frameWidth: 96, frameHeight: 100 },
  pfx_wisp: { file: "assets/runtime/pixelfx/wisp.png", frameWidth: 128, frameHeight: 104 },
  pfx_jellyfish: { file: "assets/runtime/pixelfx/jellyfish.png", frameWidth: 96, frameHeight: 120 },
  pfx_fish_school: { file: "assets/runtime/pixelfx/fish-school.png", frameWidth: 136, frameHeight: 80 },
  pfx_brazier: { file: "assets/runtime/pixelfx/brazier.png", frameWidth: 112, frameHeight: 148 },
  pfx_campfire: { file: "assets/runtime/pixelfx/campfire.png", frameWidth: 128, frameHeight: 128 },
  pfx_torch: { file: "assets/runtime/pixelfx/torch.png", frameWidth: 72, frameHeight: 120 },
  pfx_fire_tornado: { file: "assets/runtime/pixelfx/fire-tornado.png", frameWidth: 120, frameHeight: 152 },
  pfx_ice_crystal: { file: "assets/runtime/pixelfx/ice-crystal.png", frameWidth: 96, frameHeight: 100 },
  pfx_shadow_flames: { file: "assets/runtime/pixelfx/shadow-flames.png", frameWidth: 104, frameHeight: 112 },
  pfx_necro_skulls: { file: "assets/runtime/pixelfx/necro-skulls.png", frameWidth: 136, frameHeight: 116 },
  pfx_void_orb: { file: "assets/runtime/pixelfx/void-orb.png", frameWidth: 168, frameHeight: 160 },
  pfx_storm_cloud: { file: "assets/runtime/pixelfx/storm-cloud.png", frameWidth: 168, frameHeight: 176 },
  pfx_ball_lightning: { file: "assets/runtime/pixelfx/ball-lightning.png", frameWidth: 136, frameHeight: 104 },
  pfx_bubbles: { file: "assets/runtime/pixelfx/bubbles.png", frameWidth: 104, frameHeight: 112 },
  pfx_tornado: { file: "assets/runtime/pixelfx/tornado.png", frameWidth: 196, frameHeight: 168 },
  pfx_power_star: { file: "assets/runtime/pixelfx/power-star.png", frameWidth: 88, frameHeight: 84 },
  pfx_gem_spin: { file: "assets/runtime/pixelfx/gem-spin.png", frameWidth: 64, frameHeight: 64 },
  pfx_arcane_orb: { file: "assets/runtime/pixelfx/arcane-orb.png", frameWidth: 136, frameHeight: 112 },
  pfx_rune_circle: { file: "assets/runtime/pixelfx/rune-circle.png", frameWidth: 136, frameHeight: 100 },
};

export function queueAssets(load: Phaser.Loader.LoaderPlugin) {
  queueHudIcons(load);
  for (const [key, url] of Object.entries(BACKDROPS)) load.image(key, url);
  for (const [key, file] of Object.entries(BG11_FILES)) load.image(key, file);
  for (const [key, file] of Object.entries(CH20_FILES)) load.image(key, file);
  for (const [key, file] of Object.entries(CH21_FILES)) load.image(key, file);
  for (const [key, meta] of Object.entries(PARADE_SHEETS)) load.spritesheet(key, meta.file, { frameWidth: meta.frameWidth, frameHeight: meta.frameHeight });
  for (const [key, file] of Object.entries(CH11_FILES)) load.image(key, file);
  for (const [key, file] of Object.entries(HUD_PORTRAIT_FILES)) load.image(key, file);
  for (const [key, meta] of Object.entries(SPRITES)) {
    load.spritesheet(key, meta.file, { frameWidth: meta.frameWidth, frameHeight: meta.frameHeight });
  }
  for (const [key, meta] of Object.entries(PROPS)) load.image(key, meta.file);
  for (const [key, file] of Object.entries(WALLBLOCK_FILES)) load.image(key, file);
  for (const [key, file] of Object.entries(BUTTERFLY_FILES)) load.image(key, file);
  for (const [key, meta] of Object.entries(PIXELFX_SHEETS)) {
    load.spritesheet(key, meta.file, { frameWidth: meta.frameWidth, frameHeight: meta.frameHeight });
  }
  for (const [key, file] of Object.entries(AUDIO_FILES)) load.audio(key, `assets/audio/${file}`);
}


export function createAnimations(anims: Phaser.Animations.AnimationManager) {
  for (const [sheet, meta] of Object.entries(SPRITES)) {
    for (const [name, a] of Object.entries(meta.anims)) {
      const key = `${sheet}:${name}`;
      if (anims.exists(key)) continue;
      anims.create({
        key,
        frames: anims.generateFrameNumbers(sheet, { start: a.start, end: a.end }),
        // Defs mix two conventions: most sheets use `fps`, but 69 anims
        // (crystalveil, veil_form2, sovereign2, crystal_imp, crystal_golem,
        // crystal_cage_new) use `frameRate`. Reading only `fps` left those
        // anims with msPerFrame NaN — their frames never advanced, so the
        // Final Boss slid around as a frozen statue. Read both.
        frameRate: (a as { fps?: number; frameRate?: number }).fps
          ?? (a as { fps?: number; frameRate?: number }).frameRate,
        repeat: a.repeat,
      });
    }
  }
}

/** Applies the sheet's feet/center anchor so sprite.x/y is the logical position. */
export function applyOrigin(sprite: Phaser.GameObjects.Sprite, sheet: SpriteKey) {
  const m = SPRITES[sheet];
  sprite.setOrigin(m.originX, m.originY);
}

/** Scale that makes the sheet's idle (or first) animation `px` tall on screen. */
export function scaleForHeight(sheet: SpriteKey, px: number, anim?: string) {
  const anims = SPRITES[sheet].anims as Record<string, { h: number }>;
  const a = anims[anim ?? Object.keys(anims)[0]];
  return px / a.h;
}

export function buildSharedTextures(scene: Phaser.Scene) {
  if (!scene.textures.exists("dot")) {
    const g = scene.make.graphics({ x: 0, y: 0 }, false);
    g.fillStyle(0xffffff, 1).fillCircle(8, 8, 8);
    g.generateTexture("dot", 16, 16);
    g.clear();
    g.fillStyle(0x000000, 1).fillEllipse(32, 10, 64, 20);
    g.generateTexture("shadow", 64, 20);
    g.destroy();
  }
  if (!scene.textures.exists("bubble")) {
    const tex = scene.textures.createCanvas("bubble", 32, 32)!;
    const ctx = tex.getContext();
    const fill = ctx.createRadialGradient(13, 12, 1, 16, 16, 15);
    fill.addColorStop(0, "rgba(255,255,255,0.35)");
    fill.addColorStop(0.7, "rgba(190,240,255,0.12)");
    fill.addColorStop(1, "rgba(190,240,255,0.5)");
    ctx.fillStyle = fill;
    ctx.beginPath();
    ctx.arc(16, 16, 14, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "rgba(235,252,255,0.95)";
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.fillStyle = "rgba(255,255,255,0.95)";
    ctx.beginPath();
    ctx.ellipse(11, 10, 4, 2.6, -0.6, 0, Math.PI * 2);
    ctx.fill();
    tex.refresh();
  }
  if (!scene.textures.exists("glow")) {
    const tex = scene.textures.createCanvas("glow", 128, 128)!;
    const ctx = tex.getContext();
    const grad = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
    grad.addColorStop(0, "rgba(255,255,255,1)");
    grad.addColorStop(0.35, "rgba(255,255,255,0.55)");
    grad.addColorStop(1, "rgba(255,255,255,0)");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 128, 128);
    tex.refresh();
  }
  if (!scene.textures.exists("heal_plus")) {
    // White plus (tinted mint at spawn) for the heal burst — v80.
    const g = scene.make.graphics({ x: 0, y: 0 }, false);
    g.fillStyle(0xffffff, 1);
    g.fillRoundedRect(12, 2, 8, 28, 4);
    g.fillRoundedRect(2, 12, 28, 8, 4);
    g.generateTexture("heal_plus", 32, 32);
    g.destroy();
  }
  if (!scene.textures.exists("vignette")) {
    const tex = scene.textures.createCanvas("vignette", 256, 144)!;
    const ctx = tex.getContext();
    const g = ctx.createRadialGradient(128, 72, 46, 128, 72, 150);
    g.addColorStop(0, "rgba(0,0,0,0)");
    g.addColorStop(0.52, "rgba(0,0,0,0)");
    g.addColorStop(1, "rgba(6,3,14,0.78)");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 256, 144);
    tex.refresh();
  }
}

/** Boss-encounter feel textures (2026-10-26 package): all procedural, no
 *  image assets. Created lazily-safe: each guarded by textures.exists. */
export function buildFeelTextures(scene: Phaser.Scene) {
  const t = scene.textures;
  if (!t.exists("feel_spike")) {
    // Ice shard, point up, base at the bottom (sprite origin 0.5,1 grows it
    // out of the ground when scaleY tweens 0 -> 1).
    const tex = t.createCanvas("feel_spike", 64, 128)!;
    const ctx = tex.getContext();
    const grad = ctx.createLinearGradient(0, 0, 0, 128);
    grad.addColorStop(0, "rgba(255,255,255,0.95)");
    grad.addColorStop(0.45, "rgba(190,230,255,0.9)");
    grad.addColorStop(1, "rgba(150,120,255,0.85)");
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.moveTo(32, 2);
    ctx.lineTo(52, 70);
    ctx.lineTo(44, 126);
    ctx.lineTo(20, 126);
    ctx.lineTo(12, 70);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = "rgba(255,255,255,0.9)";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(32, 8);
    ctx.lineTo(30, 110);
    ctx.stroke();
    tex.refresh();
  }
  if (!t.exists("feel_crack")) {
    // Frost crack lines on the ground: telegraph for an incoming spike.
    const tex = t.createCanvas("feel_crack", 96, 48)!;
    const ctx = tex.getContext();
    ctx.strokeStyle = "rgba(200,240,255,0.95)";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(6, 24);
    ctx.lineTo(48, 20);
    ctx.lineTo(90, 26);
    ctx.moveTo(48, 20);
    ctx.lineTo(38, 8);
    ctx.moveTo(48, 20);
    ctx.lineTo(58, 36);
    ctx.moveTo(30, 22);
    ctx.lineTo(24, 34);
    ctx.stroke();
    tex.refresh();
  }
  if (!t.exists("feel_frost")) {
    // Soft lingering frost patch left behind by a shattered spike.
    const tex = t.createCanvas("feel_frost", 96, 48)!;
    const ctx = tex.getContext();
    const g = ctx.createRadialGradient(48, 24, 2, 48, 24, 46);
    g.addColorStop(0, "rgba(210,240,255,0.55)");
    g.addColorStop(1, "rgba(210,240,255,0)");
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.ellipse(48, 24, 46, 20, 0, 0, Math.PI * 2);
    ctx.fill();
    tex.refresh();
  }
  if (!t.exists("feel_ring")) {
    // Ground shockwave ring: expanded flat (scaleY < scaleX at use).
    const tex = t.createCanvas("feel_ring", 128, 128)!;
    const ctx = tex.getContext();
    ctx.strokeStyle = "rgba(255,255,255,0.95)";
    ctx.lineWidth = 9;
    ctx.beginPath();
    ctx.arc(64, 64, 52, 0, Math.PI * 2);
    ctx.stroke();
    ctx.strokeStyle = "rgba(255,255,255,0.45)";
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(64, 64, 40, 0, Math.PI * 2);
    ctx.stroke();
    tex.refresh();
  }
  if (!t.exists("feel_crystal")) {
    // Small diamond icon for the boss-bar phase checkpoint.
    const tex = t.createCanvas("feel_crystal", 32, 32)!;
    const ctx = tex.getContext();
    ctx.fillStyle = "rgba(255,255,255,1)";
    ctx.beginPath();
    ctx.moveTo(16, 2);
    ctx.lineTo(30, 16);
    ctx.lineTo(16, 30);
    ctx.lineTo(2, 16);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = "rgba(197,155,255,1)";
    ctx.beginPath();
    ctx.moveTo(16, 8);
    ctx.lineTo(24, 16);
    ctx.lineTo(16, 24);
    ctx.lineTo(8, 16);
    ctx.closePath();
    ctx.fill();
    tex.refresh();
  }
  if (!t.exists("feel_streak")) {
    // Horizontal wind streak for dash presentation (BossFeel): bright violet
    // core fading to transparent at both ends, tinted per boss at use.
    const tex = t.createCanvas("feel_streak", 160, 24)!;
    const ctx = tex.getContext();
    const grad = ctx.createLinearGradient(0, 0, 160, 0);
    grad.addColorStop(0, "rgba(255,255,255,0)");
    grad.addColorStop(0.35, "rgba(255,255,255,0.9)");
    grad.addColorStop(0.65, "rgba(255,255,255,0.9)");
    grad.addColorStop(1, "rgba(255,255,255,0)");
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.ellipse(80, 12, 78, 7, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "rgba(255,255,255,0.95)";
    ctx.beginPath();
    ctx.ellipse(80, 12, 60, 2.5, 0, 0, Math.PI * 2);
    ctx.fill();
    tex.refresh();
  }
}
