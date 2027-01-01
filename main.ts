/**
 * Curling Clash — a complete single-file curling game.
 *
 * You (red) vs. the AI (yellow). Three ends, four stones per side per end.
 * Aim with the mouse, choose spin, hold to charge power, release to throw,
 * then sweep to carry the stone further and straighten its curl.
 *
 * Build:  npx tsc main.ts --target ES2020 --module ESNext --outDir .
 * Play:   open index.html (loads the compiled main.js)
 */

type Team = "red" | "yellow";
type Phase = "aim" | "charging" | "moving" | "aiThinking" | "endOver" | "matchOver";

interface Stone {
  x: number;
  y: number;
  vx: number;
  vy: number;
  spin: number; // -1 (counter-clockwise) .. 1 (clockwise)
  team: Team;
  active: boolean;
}

interface Vec {
  x: number;
  y: number;
}

const W = 1100;
const H = 640;
const HOUSE: Vec = { x: 905, y: H / 2 };
const HOUSE_R = 118;
const STONE_R = 17;
const START: Vec = { x: 120, y: H / 2 };
const STONES_PER_END = 4;
const TOTAL_ENDS = 3;
const FRICTION = 52; // px/s^2
const SWEEP_FRICTION = 26;
const CURL = 26; // lateral accel at full spin
const MIN_THROW = 240;
const MAX_THROW = 560;

/** Score an end: the team owning the closest stone in the house scores
 *  one point for every stone closer than the opponent's best. */
export function scoreEnd(stones: Stone[]): { team: Team | null; points: number } {
  const inHouse = stones
    .filter((s) => s.active)
    .map((s) => ({ team: s.team, d: Math.hypot(s.x - HOUSE.x, s.y - HOUSE.y) }))
    .filter((s) => s.d <= HOUSE_R + STONE_R)
    .sort((a, b) => a.d - b.d);
  if (inHouse.length === 0) return { team: null, points: 0 };
  const winner = inHouse[0].team;
  const bestLoser = inHouse.find((s) => s.team !== winner);
  const limit = bestLoser ? bestLoser.d : Infinity;
  const points = inHouse.filter((s) => s.team === winner && s.d < limit).length;
  return { team: winner, points };
}

class Game {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private stones: Stone[] = [];
  private phase: Phase = "aim";
  private end = 1;
  private turn: Team = "red";
  private thrown: Record<Team, number> = { red: 0, yellow: 0 };
  private score: Record<Team, number> = { red: 0, yellow: 0 };
  private aimAngle = 0;
  private spin = 0.45;
  private power = 0;
  private powerDir = 1;
  private sweeping = false;
  private message = "Aim with the mouse. Hold mouse / Space to charge, release to throw.";
  private lastTime = 0;
  private aiTimer = 0;
  private mouse: Vec = { x: HOUSE.x, y: HOUSE.y };
  private hud: HTMLDivElement;
  private banner: HTMLDivElement;

  constructor(root: HTMLElement) {
    root.innerHTML = "";
    root.style.cssText =
      "font-family:system-ui,sans-serif;background:#0b2239;color:#eaf4ff;" +
      "display:flex;flex-direction:column;align-items:center;gap:10px;padding:16px;box-sizing:border-box;min-height:100vh";

    const title = document.createElement("h1");
    title.textContent = "🥌 Curling Clash";
    title.style.cssText = "margin:0;font-size:30px;letter-spacing:.5px";
    root.appendChild(title);

    this.hud = document.createElement("div");
    this.hud.style.cssText =
      "display:flex;gap:18px;flex-wrap:wrap;justify-content:center;font-size:16px;font-weight:600";
    root.appendChild(this.hud);

    const wrap = document.createElement("div");
    wrap.style.cssText = "position:relative;width:min(1100px,96vw)";
    this.canvas = document.createElement("canvas");
    this.canvas.width = W;
    this.canvas.height = H;
    this.canvas.style.cssText =
      "width:100%;height:auto;display:block;border-radius:14px;box-shadow:0 18px 50px rgba(0,0,0,.45);cursor:crosshair;touch-action:none";
    wrap.appendChild(this.canvas);
    this.banner = document.createElement("div");
    this.banner.style.cssText =
      "position:absolute;inset:0;display:none;align-items:center;justify-content:center;" +
      "background:rgba(4,20,38,.55);border-radius:14px;font-size:34px;font-weight:800;text-align:center;padding:20px";
    wrap.appendChild(this.banner);
    root.appendChild(wrap);

    const controls = document.createElement("div");
    controls.style.cssText = "display:flex;gap:10px;flex-wrap:wrap;justify-content:center";
    controls.appendChild(this.button("⟲ Spin − (A)", () => this.adjustSpin(-0.15)));
    controls.appendChild(this.button("⟳ Spin + (D)", () => this.adjustSpin(0.15)));
    const sweepBtn = this.button("🧹 Hold to Sweep (S)", () => undefined);
    sweepBtn.addEventListener("pointerdown", () => (this.sweeping = true));
    sweepBtn.addEventListener("pointerup", () => (this.sweeping = false));
    sweepBtn.addEventListener("pointerleave", () => (this.sweeping = false));
    controls.appendChild(sweepBtn);
    controls.appendChild(this.button("↻ New Match (R)", () => this.resetMatch()));
    root.appendChild(controls);

    const help = document.createElement("div");
    help.textContent =
      "Mouse: aim · Hold mouse/Space: charge power · Release: throw · A/D: spin · " +
      "Hold S while the stone slides: sweep (less friction, straighter line) · R: restart";
    help.style.cssText = "opacity:.85;font-size:14px;text-align:center";
    root.appendChild(help);

    const ctx = this.canvas.getContext("2d");
    if (!ctx) throw new Error("Canvas 2D is not supported in this browser.");
    this.ctx = ctx;
    this.bindInput();
    this.updateHud();
    requestAnimationFrame((t) => this.loop(t));
  }

  private button(label: string, onClick: () => void): HTMLButtonElement {
    const b = document.createElement("button");
    b.textContent = label;
    b.style.cssText =
      "background:#14508c;color:#fff;border:1px solid #4da3e8;border-radius:10px;" +
      "padding:9px 16px;font-size:15px;font-weight:600;cursor:pointer";
    b.addEventListener("click", onClick);
    return b;
  }

  private bindInput(): void {
    const toGame = (e: PointerEvent): Vec => {
      const r = this.canvas.getBoundingClientRect();
      return { x: ((e.clientX - r.left) / r.width) * W, y: ((e.clientY - r.top) / r.height) * H };
    };
    this.canvas.addEventListener("pointermove", (e) => {
      this.mouse = toGame(e);
      if (this.phase === "aim" || this.phase === "charging") {
        const raw = Math.atan2(this.mouse.y - START.y, Math.max(40, this.mouse.x - START.x));
        this.aimAngle = Math.max(-0.32, Math.min(0.32, raw));
      }
    });
    this.canvas.addEventListener("pointerdown", () => this.beginCharge());
    window.addEventListener("pointerup", () => this.releaseThrow());
    window.addEventListener("keydown", (e) => {
      const k = e.key.toLowerCase();
      if (k === " ") { e.preventDefault(); this.beginCharge(); }
      if (k === "a") this.adjustSpin(-0.15);
      if (k === "d") this.adjustSpin(0.15);
      if (k === "s") this.sweeping = true;
      if (k === "r") this.resetMatch();
      if (k === "arrowup") this.aimAngle = Math.max(-0.32, this.aimAngle - 0.01);
      if (k === "arrowdown") this.aimAngle = Math.min(0.32, this.aimAngle + 0.01);
    });
    window.addEventListener("keyup", (e) => {
      const k = e.key.toLowerCase();
      if (k === " ") this.releaseThrow();
      if (k === "s") this.sweeping = false;
    });
  }

  private adjustSpin(d: number): void {
    if (this.phase !== "aim" && this.phase !== "charging") return;
    this.spin = Math.max(-1, Math.min(1, Math.round((this.spin + d) * 100) / 100));
    this.updateHud();
  }

  private beginCharge(): void {
    if (this.phase !== "aim" || this.turn !== "red") return;
    this.phase = "charging";
    this.power = 0;
    this.powerDir = 1;
  }

  private releaseThrow(): void {
    if (this.phase !== "charging") return;
    const speed = MIN_THROW + this.power * (MAX_THROW - MIN_THROW);
    this.throwStone("red", this.aimAngle, speed, this.spin);
  }

  private throwStone(team: Team, angle: number, speed: number, spin: number): void {
    this.stones.push({
      x: START.x, y: START.y,
      vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed,
      spin, team, active: true,
    });
    this.thrown[team] += 1;
    this.phase = "moving";
    this.sweeping = false;
    this.message = team === "red"
      ? "Stone away! Hold S to sweep it home."
      : "AI stone sliding…";
    this.updateHud();
  }

  private resetMatch(): void {
    this.stones = [];
    this.end = 1;
    this.score = { red: 0, yellow: 0 };
    this.thrown = { red: 0, yellow: 0 };
    this.turn = "red";
    this.phase = "aim";
    this.banner.style.display = "none";
    this.message = "New match. Aim with the mouse, hold to charge, release to throw.";
    this.updateHud();
  }

  private nextTurn(): void {
    const done = this.thrown.red >= STONES_PER_END && this.thrown.yellow >= STONES_PER_END;
    if (done) return this.finishEnd();
    this.turn = this.turn === "red" ? "yellow" : "red";
    if (this.turn === "yellow") {
      this.phase = "aiThinking";
      this.aiTimer = 0.9;
      this.message = "AI is reading the ice…";
    } else {
      this.phase = "aim";
      this.message = `Your stone ${this.thrown.red + 1} of ${STONES_PER_END}. Aim, charge, throw.`;
    }
    this.updateHud();
  }

  private finishEnd(): void {
    const { team, points } = scoreEnd(this.stones);
    if (team) this.score[team] += points;
    const label = team
      ? `${team === "red" ? "🔴 You" : "🟡 AI"} score ${points} in end ${this.end}!`
      : `End ${this.end} is blank — no score.`;
    if (this.end >= TOTAL_ENDS) {
      this.phase = "matchOver";
      const winner = this.score.red === this.score.yellow
        ? "🤝 A draw!"
        : this.score.red > this.score.yellow ? "🏆 You win the match!" : "🤖 AI wins the match.";
      this.message = `${label} Final: You ${this.score.red} — ${this.score.yellow} AI.`;
      this.banner.textContent = `${winner}\nYou ${this.score.red} — ${this.score.yellow} AI\nPress R for a rematch`;
      this.banner.style.whiteSpace = "pre-line";
      this.banner.style.display = "flex";
    } else {
      this.phase = "endOver";
      this.aiTimer = 2.2;
      this.message = `${label} Clearing the house…`;
    }
    this.updateHud();
  }

  private startNextEnd(): void {
    this.end += 1;
    this.stones = [];
    this.thrown = { red: 0, yellow: 0 };
    // Hammer alternates: whoever did not score throws last — simplified:
    // the trailing team throws first next end.
    this.turn = this.score.red <= this.score.yellow ? "red" : "yellow";
    if (this.turn === "yellow") {
      this.phase = "aiThinking";
      this.aiTimer = 0.9;
      this.message = `End ${this.end}. AI throws first.`;
    } else {
      this.phase = "aim";
      this.message = `End ${this.end}. Your stone first.`;
    }
    this.updateHud();
  }

  /** AI: draw to the house, or take out the player's shot stone. */
  private aiThrow(): void {
    const mine = this.stones.filter((s) => s.active && s.team === "yellow");
    const theirs = this.stones
      .filter((s) => s.active && s.team === "red")
      .sort((a, b) =>
        Math.hypot(a.x - HOUSE.x, a.y - HOUSE.y) - Math.hypot(b.x - HOUSE.x, b.y - HOUSE.y));
    const shot = theirs[0];
    const shotDist = shot ? Math.hypot(shot.x - HOUSE.x, shot.y - HOUSE.y) : Infinity;
    const myBest = mine.length
      ? Math.min(...mine.map((s) => Math.hypot(s.x - HOUSE.x, s.y - HOUSE.y)))
      : Infinity;

    let target: Vec = { x: HOUSE.x + (Math.random() - 0.5) * 50, y: HOUSE.y + (Math.random() - 0.5) * 70 };
    let extraSpeed = 0;
    if (shot && shotDist < HOUSE_R && shotDist < myBest && Math.random() < 0.75) {
      target = { x: shot.x, y: shot.y }; // takeout
      extraSpeed = 95;
    }
    const dist = Math.hypot(target.x - START.x, target.y - START.y);
    // v = sqrt(2 * friction * distance) to arrive at rest; add takeout pace.
    const ideal = Math.sqrt(2 * FRICTION * dist) + extraSpeed;
    const skill = 0.028; // angular error (radians, std-ish)
    const angle = Math.atan2(target.y - START.y, target.x - START.x)
      + (Math.random() + Math.random() - 1) * skill;
    const speed = ideal * (1 + (Math.random() + Math.random() - 1) * 0.045);
    const spin = (Math.random() - 0.5) * 1.1;
    this.throwStone("yellow", angle, Math.max(MIN_THROW, Math.min(MAX_THROW + 80, speed)), spin);
  }

  private loop(t: number): void {
    const dt = Math.min(0.033, this.lastTime ? (t - this.lastTime) / 1000 : 0.016);
    this.lastTime = t;
    this.update(dt);
    this.draw();
    requestAnimationFrame((nt) => this.loop(nt));
  }

  private update(dt: number): void {
    if (this.phase === "charging") {
      this.power += this.powerDir * dt * 0.85;
      if (this.power >= 1) { this.power = 1; this.powerDir = -1; }
      if (this.power <= 0) { this.power = 0; this.powerDir = 1; }
    }
    if (this.phase === "aiThinking" || this.phase === "endOver") {
      this.aiTimer -= dt;
      if (this.aiTimer <= 0) {
        if (this.phase === "aiThinking") this.aiThrow();
        else this.startNextEnd();
      }
    }
    if (this.phase === "moving") {
      this.stepPhysics(dt);
      const anyMoving = this.stones.some(
        (s) => s.active && Math.hypot(s.vx, s.vy) > 0);
      if (!anyMoving) this.nextTurn();
    }
  }

  private stepPhysics(dt: number): void {
    const sub = 4;
    const h = dt / sub;
    for (let i = 0; i < sub; i++) {
      for (const s of this.stones) {
        if (!s.active) continue;
        const speed = Math.hypot(s.vx, s.vy);
        if (speed === 0) continue;
        const friction = this.sweeping && s.team === "red" ? SWEEP_FRICTION : FRICTION;
        // Curl: lateral acceleration, stronger as the stone slows.
        const curlScale = this.sweeping && s.team === "red" ? 0.35 : 1;
        const curl = s.spin * CURL * curlScale * Math.min(1, 160 / Math.max(60, speed));
        s.vx += (-s.vy / speed) * curl * h;
        s.vy += (s.vx / speed) * curl * h;
        const newSpeed = Math.max(0, speed - friction * h);
        if (newSpeed < 4) { s.vx = 0; s.vy = 0; }
        else { s.vx *= newSpeed / speed; s.vy *= newSpeed / speed; }
        s.x += s.vx * h;
        s.y += s.vy * h;
        // Side boards: soft bounce. Back line: stone is out of play.
        if (s.y < STONE_R + 26) { s.y = STONE_R + 26; s.vy = Math.abs(s.vy) * 0.45; }
        if (s.y > H - STONE_R - 26) { s.y = H - STONE_R - 26; s.vy = -Math.abs(s.vy) * 0.45; }
        if (s.x > W - 24 || s.x < 30) { s.active = false; s.vx = 0; s.vy = 0; }
      }
      // Stone-stone collisions (equal mass, near-elastic).
      for (let a = 0; a < this.stones.length; a++) {
        for (let b = a + 1; b < this.stones.length; b++) {
          const A = this.stones[a];
          const B = this.stones[b];
          if (!A.active || !B.active) continue;
          const dx = B.x - A.x;
          const dy = B.y - A.y;
          const d = Math.hypot(dx, dy);
          if (d === 0 || d >= STONE_R * 2) continue;
          const nx = dx / d;
          const ny = dy / d;
          const overlap = STONE_R * 2 - d;
          A.x -= (nx * overlap) / 2; A.y -= (ny * overlap) / 2;
          B.x += (nx * overlap) / 2; B.y += (ny * overlap) / 2;
          const rel = (A.vx - B.vx) * nx + (A.vy - B.vy) * ny;
          if (rel <= 0) continue;
          const impulse = rel * 0.96;
          A.vx -= impulse * nx; A.vy -= impulse * ny;
          B.vx += impulse * nx; B.vy += impulse * ny;
          const spinTransfer = 0.25;
          B.spin = Math.max(-1, Math.min(1, B.spin + A.spin * spinTransfer));
        }
      }
    }
  }

  private updateHud(): void {
    const stonesLeft = (t: Team) => "●".repeat(STONES_PER_END - this.thrown[t]) || "—";
    this.hud.innerHTML =
      `<span>End ${Math.min(this.end, TOTAL_ENDS)}/${TOTAL_ENDS}</span>` +
      `<span style="color:#ff7b72">🔴 You ${this.score.red} ${stonesLeft("red")}</span>` +
      `<span style="color:#ffd166">🟡 AI ${this.score.yellow} ${stonesLeft("yellow")}</span>` +
      `<span>Spin ${this.spin > 0 ? "+" : ""}${this.spin.toFixed(2)}</span>` +
      `<span style="font-weight:500;opacity:.92">${this.message}</span>`;
  }

  private draw(): void {
    const c = this.ctx;
    // Ice sheet.
    const grad = c.createLinearGradient(0, 0, W, 0);
    grad.addColorStop(0, "#dceefb");
    grad.addColorStop(0.55, "#eef7ff");
    grad.addColorStop(1, "#d7ebfa");
    c.fillStyle = grad;
    c.fillRect(0, 0, W, H);
    // Pebble texture.
    c.fillStyle = "rgba(120,170,220,.16)";
    for (let x = 24; x < W; x += 46) {
      for (let y = 40; y < H - 20; y += 42) {
        c.beginPath();
        c.arc(x + ((y / 42) % 2) * 18, y, 2.1, 0, Math.PI * 2);
        c.fill();
      }
    }
    // Boards.
    c.fillStyle = "#14508c";
    c.fillRect(0, 0, W, 22);
    c.fillRect(0, H - 22, W, 22);
    // Centre line, hog line, tee line, back line.
    c.strokeStyle = "rgba(20,80,140,.45)";
    c.lineWidth = 2;
    c.beginPath(); c.moveTo(40, H / 2); c.lineTo(W - 30, H / 2); c.stroke();
    c.strokeStyle = "rgba(200,40,40,.65)";
    c.lineWidth = 5;
    c.beginPath(); c.moveTo(330, 30); c.lineTo(330, H - 30); c.stroke();
    c.strokeStyle = "rgba(20,80,140,.6)";
    c.lineWidth = 3;
    c.beginPath(); c.moveTo(HOUSE.x, 30); c.lineTo(HOUSE.x, H - 30); c.stroke();
    c.beginPath(); c.moveTo(W - 40, 30); c.lineTo(W - 40, H - 30); c.stroke();
    // Hack.
    c.fillStyle = "#33475c";
    c.fillRect(START.x - 26, START.y - 5, 34, 10);
    // House rings.
    const rings: Array<[number, string]> = [
      [HOUSE_R, "#2f6fb4"], [HOUSE_R * 0.66, "#ffffff"],
      [HOUSE_R * 0.38, "#d63a35"], [HOUSE_R * 0.14, "#ffffff"],
    ];
    for (const [r, color] of rings) {
      c.fillStyle = color;
      c.beginPath(); c.arc(HOUSE.x, HOUSE.y, r, 0, Math.PI * 2); c.fill();
    }
    c.fillStyle = "#22384f";
    c.beginPath(); c.arc(HOUSE.x, HOUSE.y, 4, 0, Math.PI * 2); c.fill();

    if ((this.phase === "aim" || this.phase === "charging") && this.turn === "red") {
      this.drawAimGuide();
      this.drawStone({ x: START.x, y: START.y, vx: 0, vy: 0, spin: this.spin, team: "red", active: true });
    }
    for (const s of this.stones) if (s.active) this.drawStone(s);
    if (this.phase === "charging") this.drawPowerBar();
    if (this.sweeping && this.phase === "moving") {
      c.fillStyle = "rgba(20,80,140,.85)";
      c.font = "bold 22px system-ui";
      c.fillText("🧹 Sweeping!", 44, 58);
    }
  }

  private drawAimGuide(): void {
    const c = this.ctx;
    // Simulate the curl path at a reference pace for the guide dots.
    let x = START.x;
    let y = START.y;
    let vx = Math.cos(this.aimAngle) * 430;
    let vy = Math.sin(this.aimAngle) * 430;
    c.fillStyle = "rgba(214,58,53,.75)";
    for (let i = 0; i < 220; i++) {
      const speed = Math.hypot(vx, vy);
      if (speed < 8) break;
      const h = 1 / 60;
      const curl = this.spin * CURL * Math.min(1, 160 / Math.max(60, speed));
      vx += (-vy / speed) * curl * h;
      vy += (vx / speed) * curl * h;
      const ns = Math.max(0, speed - FRICTION * h);
      vx *= ns / speed; vy *= ns / speed;
      x += vx * h; y += vy * h;
      if (i % 7 === 0) {
        c.beginPath(); c.arc(x, y, 3.4, 0, Math.PI * 2); c.fill();
      }
    }
    c.strokeStyle = "rgba(214,58,53,.5)";
    c.lineWidth = 2;
    c.beginPath(); c.arc(x, y, STONE_R, 0, Math.PI * 2); c.stroke();
  }

  private drawPowerBar(): void {
    const c = this.ctx;
    const bw = 340;
    const bx = (W - bw) / 2;
    const by = H - 58;
    c.fillStyle = "rgba(10,35,60,.75)";
    c.beginPath(); c.roundRect(bx - 8, by - 26, bw + 16, 52, 10); c.fill();
    c.fillStyle = "#fff";
    c.font = "bold 15px system-ui";
    c.fillText("POWER", bx, by - 8);
    c.fillStyle = "#35506b";
    c.fillRect(bx, by, bw, 14);
    const hue = 120 - this.power * 120;
    c.fillStyle = `hsl(${hue} 85% 50%)`;
    c.fillRect(bx, by, bw * this.power, 14);
    // Sweet-spot marker: pace that stops near the tee.
    const teeSpeed = Math.sqrt(2 * FRICTION * (HOUSE.x - START.x));
    const teeFrac = (teeSpeed - MIN_THROW) / (MAX_THROW - MIN_THROW);
    c.fillStyle = "#fff";
    c.fillRect(bx + bw * teeFrac - 1.5, by - 4, 3, 22);
  }

  private drawStone(s: Stone): void {
    const c = this.ctx;
    // Shadow.
    c.fillStyle = "rgba(30,60,90,.28)";
    c.beginPath(); c.ellipse(s.x + 3, s.y + 5, STONE_R, STONE_R * 0.82, 0, 0, Math.PI * 2); c.fill();
    // Granite body.
    const g = c.createRadialGradient(s.x - 6, s.y - 7, 3, s.x, s.y, STONE_R);
    g.addColorStop(0, "#f4f7fa");
    g.addColorStop(0.65, "#b9c6d4");
    g.addColorStop(1, "#7e93a8");
    c.fillStyle = g;
    c.beginPath(); c.arc(s.x, s.y, STONE_R, 0, Math.PI * 2); c.fill();
    c.strokeStyle = "#5c7186";
    c.lineWidth = 1.6;
    c.stroke();
    // Coloured band + handle.
    c.fillStyle = s.team === "red" ? "#d63a35" : "#f2b705";
    c.beginPath(); c.arc(s.x, s.y, STONE_R * 0.68, 0, Math.PI * 2); c.fill();
    c.fillStyle = "#eef3f8";
    c.beginPath(); c.arc(s.x, s.y, STONE_R * 0.4, 0, Math.PI * 2); c.fill();
    c.strokeStyle = s.team === "red" ? "#a11f1c" : "#b97f02";
    c.lineWidth = 4;
    c.lineCap = "round";
    c.beginPath();
    c.moveTo(s.x - 8, s.y);
    c.quadraticCurveTo(s.x, s.y - 9, s.x + 8, s.y);
    c.stroke();
  }
}

// Boot only in a browser; importing this module in Node is side-effect free.
if (typeof document !== "undefined") {
  const root = document.getElementById("app") ?? document.body;
  new Game(root);
}
