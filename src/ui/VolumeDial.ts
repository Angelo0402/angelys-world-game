import Phaser from "phaser";
import { Audio } from "../audio/AudioManager";
import { FONT } from "../config";
import { Button } from "./Button";

/** F4 (PRUEBA): music volume dial for the title menu.
 *
 *  [MÚSICA] [−] [====●————] [+] 5%
 *
 *  Dragging or tapping the track sets the level live (the title music is
 *  playing, so he hears it change immediately) and the value persists in
 *  the save (musicVol, default 0.05 = the v89 mix Angelo chose). The −/+
 *  buttons step 5% and are plain Buttons, so gamepad (PadMenu) can use
 *  them too; the track itself is touch/mouse only. No new art: code-drawn
 *  shapes in the menu's gold/purple style. The MUSIC on/off toggle in
 *  pause is untouched — the dial sets the level, the toggle still mutes. */
export class VolumeDial extends Phaser.GameObjects.Container {
  private readonly trackW = 168;
  private readonly trackH = 10;
  private readonly knobR = 13;
  private fill: Phaser.GameObjects.Graphics;
  private knob: Phaser.GameObjects.Graphics;
  private pct: Phaser.GameObjects.Text;
  private dragging = false;

  /** The −/+ step buttons, for PadMenu nav (gamepad can adjust too). */
  readonly minus: Button;
  readonly plus: Button;

  constructor(scene: Phaser.Scene, x: number, y: number) {
    super(scene, x, y);
    const half = this.trackW / 2;

    const label = scene.add
      .text(-half - 108, 0, "MÚSICA", {
        fontFamily: FONT, fontSize: "16px", fontStyle: "bold",
        color: "#ffe08a", stroke: "#120c28", strokeThickness: 4,
      })
      .setOrigin(0.5);

    // Track background (drawn once) + fill/knob (redrawn per level).
    const bg = scene.add.graphics();
    bg.fillStyle(0x241640, 0.95).fillRoundedRect(-half, -this.trackH / 2, this.trackW, this.trackH, 5);
    bg.lineStyle(2, 0x5a5470, 1).strokeRoundedRect(-half, -this.trackH / 2, this.trackW, this.trackH, 5);
    this.fill = scene.add.graphics();
    this.knob = scene.add.graphics();

    this.pct = scene.add
      .text(half + 76, 0, "", {
        fontFamily: FONT, fontSize: "16px", fontStyle: "bold",
        color: "#ffe08a", stroke: "#120c28", strokeThickness: 4,
      })
      .setOrigin(0.5);

    this.minus = new Button(scene, 0, 0, "−", () => this.step(-0.05), { width: 34, height: 34, fontSize: 20, color: 0x5a3a8a });
    this.plus = new Button(scene, 0, 0, "+", () => this.step(0.05), { width: 34, height: 34, fontSize: 20, color: 0x5a3a8a });
    this.add([label, bg, this.fill, this.knob, this.pct, this.minus, this.plus]);
    this.minus.setPosition(-half - 34, 0);
    this.plus.setPosition(half + 34, 0);
    this.setSize(half * 2 + 220, 46);

    // Tap or drag on the track (and knob): the zone is wider than the
    // track so a finger lands it easily on a phone.
    const zone = scene.add.zone(0, 0, this.trackW + this.knobR * 2 + 8, 46).setInteractive({ useHandCursor: true });
    this.add(zone);
    zone.on("pointerdown", (p: Phaser.Input.Pointer) => {
      this.dragging = true;
      this.setFromPointer(p);
    });
    scene.input.on("pointermove", (p: Phaser.Input.Pointer) => {
      if (this.dragging) this.setFromPointer(p);
    });
    scene.input.on("pointerup", () => {
      this.dragging = false;
    });
    scene.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      this.dragging = false;
    });
    scene.add.existing(this);
    this.redraw();
  }

  private step(d: number) {
    Audio.setMusicVolume(Math.round((Audio.musicVolume + d) * 100) / 100);
    this.redraw();
  }

  private setFromPointer(p: Phaser.Input.Pointer) {
    const half = this.trackW / 2;
    // World x of the track's left edge: container x is in scene coords and
    // the title camera does not scroll, so worldX lines up with it.
    const frac = Phaser.Math.Clamp((p.worldX - (this.x - half)) / this.trackW, 0, 1);
    Audio.setMusicVolume(Math.round(frac * 100) / 100);
    this.redraw();
  }

  private redraw() {
    const v = Audio.musicVolume;
    const half = this.trackW / 2;
    const kx = -half + v * this.trackW;
    this.fill.clear();
    if (v > 0) {
      this.fill.fillStyle(0xffd36b, 1).fillRoundedRect(-half, -this.trackH / 2, Math.max(this.trackH, v * this.trackW), this.trackH, 5);
    }
    this.knob.clear();
    this.knob.fillStyle(0xffd36b, 1).fillCircle(kx, 0, this.knobR);
    this.knob.lineStyle(3, 0x2a1640, 1).strokeCircle(kx, 0, this.knobR);
    this.knob.fillStyle(0xffffff, 0.85).fillCircle(kx - 4, -4, 3);
    this.pct.setText(`${Math.round(v * 100)}%`);
  }
}
