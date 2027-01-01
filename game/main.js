/**
 * Curling Clash — a polished single-file curling game.
 *
 * You (red) vs. the AI (yellow). Three ends, four stones per side per end.
 * Aim with mouse/touch, choose spin, hold to charge power, release to throw,
 * then sweep to carry the stone further and straighten its curl.
 * Synthesized WebAudio sound, particles, animated overlays — no assets.
 *
 * Build:  npx tsc main.ts --target ES2020 --module ESNext --outDir .
 * Play:   open index.html (loads the compiled main.js)
 *
 * Revision note: hammer rule, live projected score, and sweep friction
 * were tuned after playtesting so late-end comebacks stay possible
 * without making the final stone an automatic win.
 */
const W = 1100;
const H = 640;
const HOUSE = { x: 905, y: H / 2 };
const HOUSE_R = 118;
const STONE_R = 17;
const START = { x: 120, y: H / 2 };
const STONES_PER_END = 4;
const TOTAL_ENDS = 3;
const FRICTION = 52;
const SWEEP_FRICTION = 38;
const CURL = 26;
const MIN_THROW = 240;
const MAX_THROW = 560;
/** Power 0..1 maps linearly to stopping distance (px), so the tee sits
 *  near 50% charge and release timing is forgiving. */
export function powerToSpeed(power) {
    // Clamp so stray touch/charge values can never produce NaN speeds.
    const p = Math.min(1, Math.max(0, power));
    return Math.sqrt(2 * FRICTION * (300 + p * 950));
}
export function speedToPower(speed) {
    return (speed * speed / (2 * FRICTION) - 300) / 950;
}
/** Score an end: closest stone's team scores one per stone closer than
 *  the opponent's best. */
export function scoreEnd(stones) {
    const inHouse = stones
        .filter((s) => s.active)
        .map((s) => ({ team: s.team, d: Math.hypot(s.x - HOUSE.x, s.y - HOUSE.y) }))
        .filter((s) => s.d <= HOUSE_R + STONE_R)
        .sort((a, b) => a.d - b.d);
    if (inHouse.length === 0)
        return { team: null, points: 0 };
    const winner = inHouse[0].team;
    const bestLoser = inHouse.find((s) => s.team !== winner);
    const limit = bestLoser ? bestLoser.d : Infinity;
    const points = inHouse.filter((s) => s.team === winner && s.d < limit).length;
    return { team: winner, points };
}
/** Tiny synthesized sound engine — no audio files. */
class Sound {
    constructor() {
        this.ac = null;
        this.sweepNode = null;
        this.enabled = true;
    }
    ctx() {
        if (!this.enabled)
            return null;
        try {
            if (!this.ac)
                this.ac = new (window.AudioContext || window.webkitAudioContext)();
            if (this.ac.state === "suspended")
                void this.ac.resume();
            return this.ac;
        }
        catch {
            return null;
        }
    }
    noiseBuffer(ac, secs) {
        const buf = ac.createBuffer(1, Math.floor(ac.sampleRate * secs), ac.sampleRate);
        const d = buf.getChannelData(0);
        for (let i = 0; i < d.length; i++)
            d[i] = Math.random() * 2 - 1;
        return buf;
    }
    click() { this.tone(660, 0.06, "triangle", 0.08); }
    throwWhoosh() {
        const ac = this.ctx();
        if (!ac)
            return;
        const src = ac.createBufferSource();
        src.buffer = this.noiseBuffer(ac, 0.5);
        const f = ac.createBiquadFilter();
        f.type = "bandpass";
        f.Q.value = 1.2;
        f.frequency.setValueAtTime(400, ac.currentTime);
        f.frequency.exponentialRampToValueAtTime(1800, ac.currentTime + 0.25);
        const g = ac.createGain();
        g.gain.setValueAtTime(0.0001, ac.currentTime);
        g.gain.exponentialRampToValueAtTime(0.16, ac.currentTime + 0.08);
        g.gain.exponentialRampToValueAtTime(0.0001, ac.currentTime + 0.45);
        src.connect(f).connect(g).connect(ac.destination);
        src.start();
    }
    clack(strength) {
        const ac = this.ctx();
        if (!ac)
            return;
        const v = Math.min(1, strength / 320);
        if (v < 0.04)
            return;
        // Granite-on-granite: short filtered noise burst + woody knock.
        const src = ac.createBufferSource();
        src.buffer = this.noiseBuffer(ac, 0.08);
        const f = ac.createBiquadFilter();
        f.type = "bandpass";
        f.frequency.value = 2200 + v * 1600;
        f.Q.value = 2.5;
        const g = ac.createGain();
        g.gain.setValueAtTime(0.35 * v, ac.currentTime);
        g.gain.exponentialRampToValueAtTime(0.0001, ac.currentTime + 0.09);
        src.connect(f).connect(g).connect(ac.destination);
        src.start();
        this.tone(180 + v * 120, 0.07, "sine", 0.18 * v);
    }
    setSweep(on) {
        const ac = this.ctx();
        if (!ac)
            return;
        if (on && !this.sweepNode) {
            const src = ac.createBufferSource();
            src.buffer = this.noiseBuffer(ac, 1);
            src.loop = true;
            const f = ac.createBiquadFilter();
            f.type = "highpass";
            f.frequency.value = 3000;
            const g = ac.createGain();
            g.gain.value = 0.045;
            src.connect(f).connect(g).connect(ac.destination);
            src.start();
            this.sweepNode = { src, gain: g };
        }
        else if (!on && this.sweepNode) {
            const n = this.sweepNode;
            this.sweepNode = null;
            n.gain.gain.exponentialRampToValueAtTime(0.0001, ac.currentTime + 0.12);
            setTimeout(() => { try {
                n.src.stop();
            }
            catch { /* already stopped */ } }, 180);
        }
    }
    tone(freq, secs, type, vol, delay = 0) {
        const ac = this.ctx();
        if (!ac)
            return;
        const o = ac.createOscillator();
        o.type = type;
        o.frequency.value = freq;
        const g = ac.createGain();
        const t0 = ac.currentTime + delay;
        g.gain.setValueAtTime(0.0001, t0);
        g.gain.exponentialRampToValueAtTime(vol, t0 + 0.015);
        g.gain.exponentialRampToValueAtTime(0.0001, t0 + secs);
        o.connect(g).connect(ac.destination);
        o.start(t0);
        o.stop(t0 + secs + 0.05);
    }
    score(points) {
        [523, 659, 784, 1047].slice(0, 2 + Math.min(2, points))
            .forEach((f, i) => this.tone(f, 0.28, "triangle", 0.14, i * 0.09));
    }
    fanfare(win) {
        const notes = win ? [523, 659, 784, 1047, 1319] : [392, 330, 262];
        notes.forEach((f, i) => this.tone(f, 0.4, "triangle", 0.15, i * 0.13));
    }
}
class Game {
    constructor(root) {
        this.stones = [];
        this.particles = [];
        this.phase = "menu";
        this.end = 1;
        this.turn = "red";
        this.thrown = { red: 0, yellow: 0 };
        this.score = { red: 0, yellow: 0 };
        this.displayScore = { red: 0, yellow: 0 };
        this.aimAngle = 0;
        this.spin = 0.45;
        this.power = 0;
        this.powerDir = 1;
        this.sweeping = false;
        this.message = "Welcome to Curling Clash!";
        this.lastTime = 0;
        this.clock = 0;
        this.aiTimer = 0;
        this.shake = 0;
        this.sound = new Sound();
        this.scorePop = { red: 0, yellow: 0 };
        this.lastScorer = null;
        this.totalEnds = TOTAL_ENDS;
        this.highlight = "";
        this.highlightUntil = 0;
        root.innerHTML = "";
        root.style.cssText =
            "font-family:system-ui,sans-serif;background:radial-gradient(1200px 700px at 50% -10%,#17507f,#0b2239 65%);" +
                "color:#eaf4ff;display:flex;flex-direction:column;align-items:center;gap:10px;padding:16px;box-sizing:border-box;min-height:100vh";
        const style = document.createElement("style");
        style.textContent =
            "@keyframes pop{0%{transform:scale(1)}40%{transform:scale(1.45)}100%{transform:scale(1)}}" +
                "@keyframes fadeUp{from{opacity:0;transform:translateY(16px)}to{opacity:1;transform:none}}" +
                ".cc-pop{display:inline-block;animation:pop .55s ease}" +
                ".cc-btn{transition:transform .12s,background .12s}.cc-btn:hover{transform:translateY(-1px);background:#1b64ab}" +
                ".cc-btn:active{transform:scale(.96)}";
        root.appendChild(style);
        const title = document.createElement("h1");
        title.textContent = "🥌 Curling Clash — Sweep. Smash. Steal the Button.";
        title.style.cssText = "margin:0;font-size:32px;letter-spacing:.5px;text-shadow:0 3px 14px rgba(0,0,0,.5)";
        root.appendChild(title);
        this.hud = document.createElement("div");
        this.hud.style.cssText =
            "display:flex;gap:18px;flex-wrap:wrap;justify-content:center;font-size:16px;font-weight:600;min-height:24px";
        root.appendChild(this.hud);
        const wrap = document.createElement("div");
        wrap.style.cssText = "position:relative;width:min(1100px,96vw)";
        this.canvas = document.createElement("canvas");
        this.canvas.width = W;
        this.canvas.height = H;
        this.canvas.style.cssText =
            "width:100%;height:auto;display:block;border-radius:14px;box-shadow:0 18px 50px rgba(0,0,0,.5);cursor:crosshair;touch-action:none";
        wrap.appendChild(this.canvas);
        this.overlay = document.createElement("div");
        this.overlay.style.cssText =
            "position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:14px;" +
                "background:rgba(4,20,38,.55);backdrop-filter:blur(3px);border-radius:14px;text-align:center;padding:20px;animation:fadeUp .4s ease";
        wrap.appendChild(this.overlay);
        const floatSweep = document.createElement("button");
        floatSweep.textContent = "🧹";
        floatSweep.title = "Hold to sweep (or hold S)";
        floatSweep.setAttribute("aria-label", "Hold to sweep");
        floatSweep.style.cssText =
            "position:absolute;right:14px;bottom:14px;width:76px;height:76px;border-radius:50%;" +
                "font-size:34px;background:rgba(20,80,140,.88);color:#fff;border:2px solid #7cc0f5;" +
                "cursor:pointer;touch-action:none;user-select:none;-webkit-user-select:none;box-shadow:0 8px 24px rgba(0,0,0,.4)";
        floatSweep.addEventListener("pointerdown", (e) => { e.preventDefault(); this.setSweep(true); });
        floatSweep.addEventListener("pointerup", () => this.setSweep(false));
        floatSweep.addEventListener("pointerleave", () => this.setSweep(false));
        floatSweep.addEventListener("pointercancel", () => this.setSweep(false));
        wrap.appendChild(floatSweep);
        root.appendChild(wrap);
        const controls = document.createElement("div");
        controls.style.cssText = "display:flex;gap:10px;flex-wrap:wrap;justify-content:center";
        controls.appendChild(this.button("⟲ Curl Left (A)", () => this.adjustSpin(-0.15)));
        controls.appendChild(this.button("Curl Right ⟳ (D)", () => this.adjustSpin(0.15)));
        const sweepBtn = this.button("🧹 HOLD TO SWEEP! (S)", () => undefined);
        sweepBtn.addEventListener("pointerdown", (e) => { e.preventDefault(); this.setSweep(true); });
        sweepBtn.addEventListener("pointerup", () => this.setSweep(false));
        sweepBtn.addEventListener("pointerleave", () => this.setSweep(false));
        sweepBtn.addEventListener("pointercancel", () => this.setSweep(false));
        controls.appendChild(sweepBtn);
        controls.appendChild(this.button("🔊 Sound", (b) => {
            this.sound.enabled = !this.sound.enabled;
            if (!this.sound.enabled)
                this.sound.setSweep(false);
            b.textContent = this.sound.enabled ? "🔊 Sound" : "🔇 Muted";
        }));
        controls.appendChild(this.button("↻ New Match (R)", () => this.resetMatch()));
        root.appendChild(controls);
        const help = document.createElement("div");
        help.textContent =
            "Mouse/touch: aim · Hold: charge power · Release: throw · A/D: spin · " +
                "Hold S while sliding: sweep (less friction, straighter) · R: restart";
        help.style.cssText = "opacity:.85;font-size:14px;text-align:center";
        root.appendChild(help);
        const ctx = this.canvas.getContext("2d");
        if (!ctx)
            throw new Error("Canvas 2D is not supported in this browser.");
        this.ctx = ctx;
        this.bindInput();
        this.showMenu();
        this.updateHud();
        requestAnimationFrame((t) => this.loop(t));
    }
    button(label, onClick) {
        const b = document.createElement("button");
        b.textContent = label;
        b.className = "cc-btn";
        b.style.cssText =
            "background:#14508c;color:#fff;border:1px solid #4da3e8;border-radius:10px;" +
                "padding:11px 18px;font-size:15px;font-weight:600;cursor:pointer;touch-action:none;user-select:none;-webkit-user-select:none";
        b.addEventListener("click", () => { this.sound.click(); onClick(b); });
        return b;
    }
    showMenu() {
        this.phase = "menu";
        this.overlay.innerHTML =
            `<div style="font-size:clamp(28px,6vw,44px);font-weight:900;animation:fadeUp .45s ease">🥌 Curling Clash</div>` +
                `<div style="font-size:clamp(14px,2.6vw,18px);font-style:italic;opacity:.95">Sweep. Smash. Steal the button.</div>` +
                `<div style="font-size:clamp(13px,2.4vw,16px);opacity:.92;max-width:540px;line-height:1.55">` +
                `🔴 You vs 🤖 Skipper, an AI that guards, freezes &amp; smashes your best stone out.<br>` +
                `🎯 Live curl preview · 🧹 sweep to save the shot · closest to the centre scores.</div>`;
        const quick = this.button("▶  90-Second Quick Clash (1 end)", () => this.resetMatch(1));
        quick.style.cssText += ";font-size:19px;padding:14px 30px;background:#d63a35;border-color:#ff8a80";
        this.overlay.appendChild(quick);
        const start = this.button("Full Match · 3 Ends", () => this.resetMatch(3));
        this.overlay.appendChild(start);
        this.overlay.style.display = "flex";
    }
    bindInput() {
        const toGame = (e) => {
            const r = this.canvas.getBoundingClientRect();
            return { x: ((e.clientX - r.left) / r.width) * W, y: ((e.clientY - r.top) / r.height) * H };
        };
        const aimAt = (p) => {
            if (this.phase === "aim" || this.phase === "charging") {
                const raw = Math.atan2(p.y - START.y, Math.max(40, p.x - START.x));
                this.aimAngle = Math.max(-0.32, Math.min(0.32, raw));
            }
        };
        this.canvas.addEventListener("pointermove", (e) => aimAt(toGame(e)));
        this.canvas.addEventListener("pointerdown", (e) => {
            e.preventDefault();
            this.canvas.setPointerCapture?.(e.pointerId);
            aimAt(toGame(e));
            // Touch: first tap aims; pressing and holding charges.
            this.beginCharge();
        });
        window.addEventListener("pointerup", () => this.releaseThrow());
        window.addEventListener("keydown", (e) => {
            const k = e.key.toLowerCase();
            if (k === " ") {
                e.preventDefault();
                if (this.phase === "menu" || this.phase === "matchOver")
                    this.resetMatch();
                else
                    this.beginCharge();
            }
            if (k === "a")
                this.adjustSpin(-0.15);
            if (k === "d")
                this.adjustSpin(0.15);
            if (k === "s")
                this.setSweep(true);
            if (k === "r")
                this.resetMatch();
            if (k === "arrowup")
                this.aimAngle = Math.max(-0.32, this.aimAngle - 0.008);
            if (k === "arrowdown")
                this.aimAngle = Math.min(0.32, this.aimAngle + 0.008);
        });
        window.addEventListener("keyup", (e) => {
            const k = e.key.toLowerCase();
            if (k === " ")
                this.releaseThrow();
            if (k === "s")
                this.setSweep(false);
        });
    }
    setSweep(on) {
        this.sweeping = on;
        this.sound.setSweep(on && this.phase === "moving");
    }
    adjustSpin(d) {
        if (this.phase !== "aim" && this.phase !== "charging")
            return;
        this.spin = Math.max(-1, Math.min(1, Math.round((this.spin + d) * 100) / 100));
        this.updateHud();
    }
    beginCharge() {
        if (this.phase !== "aim" || this.turn !== "red")
            return;
        this.phase = "charging";
        this.power = 0;
        this.powerDir = 1;
    }
    releaseThrow() {
        if (this.phase !== "charging")
            return;
        const speed = powerToSpeed(this.power);
        this.throwStone("red", this.aimAngle, speed, this.spin);
    }
    throwStone(team, angle, speed, spin) {
        this.stones.push({
            x: START.x, y: START.y,
            vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed,
            spin, team, active: true, angle: 0,
        });
        this.thrown[team] += 1;
        this.phase = "moving";
        this.setSweep(false);
        this.sound.throwWhoosh();
        this.burst(START.x, START.y, 14, "rgba(255,255,255,.9)", 90, 0);
        this.message = team === "red" ? "Stone away! Hold S to sweep it home." : "AI stone sliding…";
        this.updateHud();
    }
    resetMatch(ends = TOTAL_ENDS) {
        this.totalEnds = ends;
        this.stones = [];
        this.particles = [];
        this.end = 1;
        this.score = { red: 0, yellow: 0 };
        this.displayScore = { red: 0, yellow: 0 };
        this.thrown = { red: 0, yellow: 0 };
        this.lastScorer = null;
        // AI throws first in end 1 — the player holds the hammer (last stone).
        this.turn = "yellow";
        this.phase = "aiThinking";
        this.aiTimer = 1.0;
        this.overlay.style.display = "none";
        this.message = "End 1 — AI throws first, you hold the hammer. Set the tone!";
        this.updateHud();
    }
    nextTurn() {
        this.setSweep(false);
        // Per-stone highlight feedback.
        const last = this.stones[this.stones.length - 1];
        if (last) {
            const d = Math.hypot(last.x - HOUSE.x, last.y - HOUSE.y);
            if (!last.active)
                this.message = last.team === "red"
                    ? "Too much muscle — that one's gone. Ease off the power." : "AI overcooked it — stone gone!";
            else if (d < 24)
                this.message = last.team === "red"
                    ? "🎯 ON THE BUTTON! Now defend it." : "🎯 AI parks it on the button…";
            else if (d < HOUSE_R)
                this.message = last.team === "red"
                    ? "In the house. Make it count." : "AI is in the house.";
        }
        const done = this.thrown.red >= STONES_PER_END && this.thrown.yellow >= STONES_PER_END;
        if (done)
            return this.finishEnd();
        this.turn = this.turn === "red" ? "yellow" : "red";
        if (this.turn === "yellow") {
            this.phase = "aiThinking";
            this.aiTimer = 0.9;
            this.message = "AI is reading the ice…";
        }
        else {
            this.phase = "aim";
            this.message = `Your stone ${this.thrown.red + 1} of ${STONES_PER_END}. Aim, charge, throw.`;
        }
        this.updateHud();
    }
    finishEnd() {
        const { team, points } = scoreEnd(this.stones);
        if (team) {
            this.lastScorer = team;
            this.score[team] += points;
            this.scorePop[team] = 1;
            this.sound.score(points);
            const best = this.stones.filter((s) => s.active && s.team === team)
                .sort((a, b) => Math.hypot(a.x - HOUSE.x, a.y - HOUSE.y) - Math.hypot(b.x - HOUSE.x, b.y - HOUSE.y))[0];
            if (best)
                this.burst(best.x, best.y, 26, team === "red" ? "#ff7b72" : "#ffd166", 150, 60);
        }
        const label = team
            ? `${team === "red" ? "🔴 You" : "🟡 AI"} score ${points} in end ${this.end}!`
            : `End ${this.end} is blank — no score.`;
        if (this.end >= this.totalEnds && this.score.red === this.score.yellow) {
            // Sudden death: one extra end decides it.
            this.totalEnds += 1;
            this.phase = "endOver";
            this.aiTimer = 2.6;
            this.message = "⚡ Tied! Sudden-death end — winner takes the match!";
            this.sound.fanfare(true);
        }
        else if (this.end >= this.totalEnds) {
            this.phase = "matchOver";
            const win = this.score.red > this.score.yellow;
            const draw = this.score.red === this.score.yellow;
            setTimeout(() => this.sound.fanfare(win), 650);
            if (win)
                for (let i = 0; i < 5; i++)
                    this.burst(200 + i * 175, 120, 30, ["#ff7b72", "#ffd166", "#7bd88f", "#6ec1ff", "#e39bff"][i], 220, 260);
            this.message = `${label} Final: You ${this.score.red} — ${this.score.yellow} AI.`;
            this.overlay.innerHTML =
                `<div style="font-size:44px;font-weight:900;animation:fadeUp .45s ease">${draw ? "🤝 A Draw!" : win ? "🏆 You Win!" : "🤖 AI Wins"}</div>` +
                    `<div style="font-size:26px;font-weight:700">You ${this.score.red} — ${this.score.yellow} AI</div>` +
                    `<div style="opacity:.9">${label}</div>`;
            const again = this.button("↻  Rematch", () => this.resetMatch());
            again.style.cssText += ";font-size:19px;padding:13px 32px;background:#d63a35;border-color:#ff8a80";
            this.overlay.appendChild(again);
            this.overlay.style.display = "flex";
        }
        else {
            this.phase = "endOver";
            this.aiTimer = 2.4;
            this.message = `${label} Clearing the house…`;
        }
        this.updateHud();
    }
    startNextEnd() {
        this.end += 1;
        this.stones = [];
        this.thrown = { red: 0, yellow: 0 };
        // Real curling hammer rule: last end's scorer throws first,
        // so the other team holds the hammer. Blank end: unchanged.
        this.turn = this.lastScorer ?? "yellow";
        if (this.turn === "yellow") {
            this.phase = "aiThinking";
            this.aiTimer = 0.9;
            this.message = `End ${this.end}. AI throws first.`;
        }
        else {
            this.phase = "aim";
            this.message = `End ${this.end}. Your stone first.`;
        }
        this.updateHud();
    }
    /** Smarter AI: reads the house and picks takeout / draw / guard / freeze,
     *  with human-like error that shrinks when it's behind late. */
    aiThrow() {
        const dist = (s) => Math.hypot(s.x - HOUSE.x, s.y - HOUSE.y);
        const mine = this.stones.filter((s) => s.active && s.team === "yellow").sort((a, b) => dist(a) - dist(b));
        const theirs = this.stones.filter((s) => s.active && s.team === "red").sort((a, b) => dist(a) - dist(b));
        const shot = theirs[0];
        const shotDist = shot ? dist(shot) : Infinity;
        const myBest = mine.length ? dist(mine[0]) : Infinity;
        const stonesLeft = STONES_PER_END - this.thrown.yellow;
        const behind = this.score.yellow < this.score.red;
        let target = { x: HOUSE.x, y: HOUSE.y };
        let extraSpeed = 0;
        let kind = "draw";
        if (shot && shotDist < HOUSE_R && shotDist < myBest) {
            // Player is shot: take it out (more likely with stones to spare),
            // or freeze onto it when it's buried near the button.
            if (shotDist < 42 && Math.random() < 0.45) {
                kind = "freeze";
                target = { x: shot.x - STONE_R * 2 - 2, y: shot.y };
            }
            else if (Math.random() < (stonesLeft > 1 ? 0.85 : 0.65)) {
                kind = "takeout";
                target = { x: shot.x, y: shot.y };
                extraSpeed = 105;
            }
        }
        else if (mine.length && myBest < HOUSE_R * 0.7 && stonesLeft > 1 && Math.random() < 0.55) {
            // AI is shot: throw a guard in front of the house to protect it.
            kind = "guard";
            target = { x: HOUSE.x - HOUSE_R - 55 - Math.random() * 40, y: mine[0].y + (Math.random() - 0.5) * 30 };
        }
        else {
            // Draw: aim slightly off-button to build a wall / avoid own stones.
            const side = mine.length && mine[0].y < HOUSE.y ? 1 : -1;
            target = {
                x: HOUSE.x + (Math.random() - 0.5) * 56,
                y: HOUSE.y + side * (18 + Math.random() * 42) * (mine.length ? 1 : (Math.random() - 0.5) * 2),
            };
        }
        const d = Math.hypot(target.x - START.x, target.y - START.y);
        const ideal = Math.sqrt(2 * FRICTION * d) + extraSpeed;
        // Error: tighter when behind in the last end, looser early — beatable.
        const pressure = this.end >= this.totalEnds && behind ? 0.6 : 1;
        const gauss = () => (Math.random() + Math.random() + Math.random() - 1.5) / 1.5;
        const spin = Math.max(-1, Math.min(1, (target.y >= HOUSE.y ? -1 : 1) * (0.25 + Math.random() * 0.45) * (kind === "takeout" ? 0.4 : 1)));
        const baseAngle = Math.atan2(target.y - START.y, target.x - START.x);
        // Compensate for curl: simulate candidate angles, pick the one whose
        // resting point lands closest to the target, then add human error.
        let bestAngle = baseAngle, bestErr = Infinity;
        for (let off = -0.09; off <= 0.09; off += 0.01) {
            let x = START.x, y = START.y;
            let vx = Math.cos(baseAngle + off) * ideal, vy = Math.sin(baseAngle + off) * ideal;
            for (let i = 0; i < 900; i++) {
                const sp = Math.hypot(vx, vy);
                if (sp < 5)
                    break;
                const h = 1 / 120;
                const curl = spin * CURL * Math.min(1, 160 / Math.max(60, sp));
                vx += (-vy / sp) * curl * h;
                vy += (vx / sp) * curl * h;
                const ns = Math.max(0, sp - FRICTION * h);
                vx *= ns / sp;
                vy *= ns / sp;
                x += vx * h;
                y += vy * h;
                if (kind === "takeout" && Math.hypot(x - target.x, y - target.y) < STONE_R * 2)
                    break;
            }
            const err = Math.hypot(x - target.x, y - target.y);
            if (err < bestErr) {
                bestErr = err;
                bestAngle = baseAngle + off;
            }
        }
        const angle = bestAngle + gauss() * 0.02 * pressure;
        const speed = ideal * (1 + gauss() * 0.042 * pressure);
        // Spin chosen to curl toward the target line, not random.
        this.message = kind === "takeout" ? "AI goes for the takeout!" :
            kind === "guard" ? "AI throws a guard…" :
                kind === "freeze" ? "AI freezes onto your stone…" : "AI draws to the house…";
        this.throwStone("yellow", angle, Math.max(MIN_THROW, Math.min(MAX_THROW + 90, speed)), spin);
    }
    burst(x, y, n, color, speed, grav) {
        for (let i = 0; i < n; i++) {
            const a = Math.random() * Math.PI * 2;
            const v = speed * (0.3 + Math.random() * 0.9);
            this.particles.push({
                x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - grav * 0.35,
                life: 0, maxLife: 0.55 + Math.random() * 0.7,
                size: 2 + Math.random() * 3.4, color, grav,
            });
        }
    }
    loop(t) {
        const dt = Math.min(0.033, this.lastTime ? (t - this.lastTime) / 1000 : 0.016);
        this.lastTime = t;
        this.clock += dt;
        this.update(dt);
        this.draw();
        requestAnimationFrame((nt) => this.loop(nt));
    }
    update(dt) {
        if (this.phase === "charging") {
            this.power += this.powerDir * dt * 0.55;
            if (this.power >= 1) {
                this.power = 1;
                this.powerDir = -1;
            }
            if (this.power <= 0) {
                this.power = 0;
                this.powerDir = 1;
            }
        }
        if (this.phase === "aiThinking" || this.phase === "endOver") {
            this.aiTimer -= dt;
            if (this.aiTimer <= 0) {
                if (this.phase === "aiThinking")
                    this.aiThrow();
                else
                    this.startNextEnd();
            }
        }
        // Animated score count-up.
        let dirty = false;
        ["red", "yellow"].forEach((t) => {
            if (this.displayScore[t] !== this.score[t]) {
                this.displayScore[t] += Math.sign(this.score[t] - this.displayScore[t]);
                dirty = true;
            }
            if (this.scorePop[t] > 0)
                this.scorePop[t] = Math.max(0, this.scorePop[t] - dt * 1.6);
        });
        if (dirty)
            this.updateHud();
        this.shake = Math.max(0, this.shake - dt * 26);
        // Particles.
        this.particles = this.particles.filter((p) => (p.life += dt) < p.maxLife);
        for (const p of this.particles) {
            p.vy += p.grav * dt;
            p.x += p.vx * dt;
            p.y += p.vy * dt;
            p.vx *= 0.985;
        }
        if (this.phase === "moving") {
            this.stepPhysics(dt);
            // Sweep spray + stone ice trail.
            for (const s of this.stones) {
                if (!s.active)
                    continue;
                const sp = Math.hypot(s.vx, s.vy);
                if (sp > 60 && Math.random() < 0.55) {
                    this.particles.push({
                        x: s.x - (s.vx / sp) * STONE_R, y: s.y - (s.vy / sp) * STONE_R + (Math.random() - 0.5) * 14,
                        vx: -s.vx * 0.12 + (Math.random() - 0.5) * 40, vy: (Math.random() - 0.5) * 40,
                        life: 0, maxLife: 0.4 + Math.random() * 0.3,
                        size: 1.6 + Math.random() * 2.4,
                        color: this.sweeping && s.team === "red" ? "rgba(140,210,255,.95)" : "rgba(255,255,255,.75)",
                        grav: 0,
                    });
                }
            }
            const anyMoving = this.stones.some((s) => s.active && Math.hypot(s.vx, s.vy) > 0);
            if (!anyMoving)
                this.nextTurn();
        }
    }
    stepPhysics(dt) {
        const sub = 4;
        const h = dt / sub;
        for (let i = 0; i < sub; i++) {
            for (const s of this.stones) {
                if (!s.active)
                    continue;
                const speed = Math.hypot(s.vx, s.vy);
                if (speed === 0)
                    continue;
                const swept = this.sweeping && s.team === "red";
                const friction = swept ? SWEEP_FRICTION : FRICTION;
                const curl = s.spin * CURL * (swept ? 0.35 : 1) * Math.min(1, 160 / Math.max(60, speed));
                s.vx += (-s.vy / speed) * curl * h;
                s.vy += (s.vx / speed) * curl * h;
                const newSpeed = Math.max(0, speed - friction * h);
                if (newSpeed < 4) {
                    s.vx = 0;
                    s.vy = 0;
                }
                else {
                    s.vx *= newSpeed / speed;
                    s.vy *= newSpeed / speed;
                }
                s.x += s.vx * h;
                s.y += s.vy * h;
                s.angle += s.spin * h * 2.4 * Math.min(1, speed / 200);
                if (s.y < STONE_R + 26) {
                    s.y = STONE_R + 26;
                    s.vy = Math.abs(s.vy) * 0.45;
                }
                if (s.y > H - STONE_R - 26) {
                    s.y = H - STONE_R - 26;
                    s.vy = -Math.abs(s.vy) * 0.45;
                }
                if (s.x > W - 24 || s.x < 30) {
                    s.active = false;
                    s.vx = 0;
                    s.vy = 0;
                }
            }
            for (let a = 0; a < this.stones.length; a++) {
                for (let b = a + 1; b < this.stones.length; b++) {
                    const A = this.stones[a], B = this.stones[b];
                    if (!A.active || !B.active)
                        continue;
                    const dx = B.x - A.x, dy = B.y - A.y;
                    const d = Math.hypot(dx, dy);
                    if (d === 0 || d >= STONE_R * 2)
                        continue;
                    const nx = dx / d, ny = dy / d;
                    const overlap = STONE_R * 2 - d;
                    A.x -= (nx * overlap) / 2;
                    A.y -= (ny * overlap) / 2;
                    B.x += (nx * overlap) / 2;
                    B.y += (ny * overlap) / 2;
                    const rel = (A.vx - B.vx) * nx + (A.vy - B.vy) * ny;
                    if (rel <= 0)
                        continue;
                    const impulse = rel * 0.96;
                    A.vx -= impulse * nx;
                    A.vy -= impulse * ny;
                    B.vx += impulse * nx;
                    B.vy += impulse * ny;
                    B.spin = Math.max(-1, Math.min(1, B.spin + A.spin * 0.25));
                    if (rel > 45) {
                        this.sound.clack(rel);
                        this.shake = Math.min(5, rel / 70);
                        this.burst((A.x + B.x) / 2, (A.y + B.y) / 2, Math.min(18, 4 + rel / 22), "rgba(255,255,255,.95)", 130, 0);
                    }
                }
            }
        }
    }
    updateHud() {
        const stonesLeft = (t) => "●".repeat(STONES_PER_END - this.thrown[t]) || "—";
        const pop = (t) => this.scorePop[t] > 0.55 ? ' class="cc-pop"' : "";
        this.hud.innerHTML =
            `<span>End ${Math.min(this.end, this.totalEnds)}/${this.totalEnds}</span>` +
                `<span style="color:#ff7b72">🔴 You <span${pop("red")}>${this.displayScore.red}</span> ${stonesLeft("red")}</span>` +
                `<span style="color:#ffd166">🟡 AI <span${pop("yellow")}>${this.displayScore.yellow}</span> ${stonesLeft("yellow")}</span>` +
                `<span>Curl ${this.spin === 0 ? "straight" : (this.spin > 0 ? "⟳ right" : "⟲ left") + " · " + (Math.abs(this.spin) < 0.34 ? "light" : Math.abs(this.spin) < 0.7 ? "medium" : "heavy")}</span>` +
                `<span>${this.projectedLabel()}</span>` +
                `<span style="font-weight:500;opacity:.92">${this.message}</span>`;
    }
    projectedLabel() {
        if (this.phase === "menu")
            return "";
        const live = scoreEnd(this.stones);
        if (!live.team)
            return "House empty";
        return live.team === "red" ? `🔴 Scoring +${live.points}` : `🟡 Scoring +${live.points}`;
    }
    draw() {
        const c = this.ctx;
        c.save();
        if (this.shake > 0.2)
            c.translate((Math.random() - 0.5) * this.shake, (Math.random() - 0.5) * this.shake);
        // Ice sheet with depth gradient.
        const grad = c.createLinearGradient(0, 0, W, H);
        grad.addColorStop(0, "#cfe7f8");
        grad.addColorStop(0.45, "#f2f9ff");
        grad.addColorStop(1, "#c9e2f5");
        c.fillStyle = grad;
        c.fillRect(-8, -8, W + 16, H + 16);
        // Pebble texture.
        c.fillStyle = "rgba(120,170,220,.15)";
        for (let x = 24; x < W; x += 46)
            for (let y = 40; y < H - 20; y += 42) {
                c.beginPath();
                c.arc(x + ((y / 42) % 2) * 18, y, 2.1, 0, Math.PI * 2);
                c.fill();
            }
        // Moving gloss sheen sweeping across the ice.
        const gx = ((this.clock * 90) % (W + 700)) - 350;
        const gloss = c.createLinearGradient(gx - 180, 0, gx + 180, 0);
        gloss.addColorStop(0, "rgba(255,255,255,0)");
        gloss.addColorStop(0.5, `rgba(255,255,255,${this.phase === "aim" || this.phase === "charging" ? 0.06 : 0.2})`);
        gloss.addColorStop(1, "rgba(255,255,255,0)");
        c.fillStyle = gloss;
        c.save();
        c.transform(1, 0, -0.35, 1, 0, 0);
        c.fillRect(gx - 180, 0, 360, H);
        c.restore();
        // Boards with trim.
        c.fillStyle = "#14508c";
        c.fillRect(-8, -8, W + 16, 30);
        c.fillRect(-8, H - 22, W + 16, 30);
        c.fillStyle = "#4da3e8";
        c.fillRect(-8, 20, W + 16, 3);
        c.fillRect(-8, H - 23, W + 16, 3);
        // Lines.
        c.strokeStyle = "rgba(20,80,140,.4)";
        c.lineWidth = 2;
        c.beginPath();
        c.moveTo(40, H / 2);
        c.lineTo(W - 30, H / 2);
        c.stroke();
        c.strokeStyle = "rgba(200,40,40,.6)";
        c.lineWidth = 5;
        c.beginPath();
        c.moveTo(330, 30);
        c.lineTo(330, H - 30);
        c.stroke();
        c.strokeStyle = "rgba(20,80,140,.55)";
        c.lineWidth = 3;
        c.beginPath();
        c.moveTo(HOUSE.x, 30);
        c.lineTo(HOUSE.x, H - 30);
        c.stroke();
        c.beginPath();
        c.moveTo(W - 40, 30);
        c.lineTo(W - 40, H - 30);
        c.stroke();
        // Hack.
        c.fillStyle = "#33475c";
        c.beginPath();
        c.roundRect(START.x - 28, START.y - 6, 36, 12, 4);
        c.fill();
        // House rings with soft shadow + gloss.
        c.fillStyle = "rgba(30,70,110,.16)";
        c.beginPath();
        c.ellipse(HOUSE.x + 5, HOUSE.y + 8, HOUSE_R, HOUSE_R * 0.96, 0, 0, Math.PI * 2);
        c.fill();
        const rings = [
            [HOUSE_R, "#2f6fb4"], [HOUSE_R * 0.66, "#ffffff"],
            [HOUSE_R * 0.38, "#d63a35"], [HOUSE_R * 0.14, "#ffffff"],
        ];
        for (const [r, color] of rings) {
            c.fillStyle = color;
            c.beginPath();
            c.arc(HOUSE.x, HOUSE.y, r, 0, Math.PI * 2);
            c.fill();
            c.strokeStyle = "rgba(20,60,100,.18)";
            c.lineWidth = 1.5;
            c.stroke();
        }
        const hg = c.createRadialGradient(HOUSE.x - 40, HOUSE.y - 50, 10, HOUSE.x, HOUSE.y, HOUSE_R);
        hg.addColorStop(0, "rgba(255,255,255,.35)");
        hg.addColorStop(0.6, "rgba(255,255,255,0)");
        c.fillStyle = hg;
        c.beginPath();
        c.arc(HOUSE.x, HOUSE.y, HOUSE_R, 0, Math.PI * 2);
        c.fill();
        c.fillStyle = "#22384f";
        c.beginPath();
        c.arc(HOUSE.x, HOUSE.y, 4, 0, Math.PI * 2);
        c.fill();
        if ((this.phase === "aim" || this.phase === "charging") && this.turn === "red") {
            this.drawAimGuide();
            const bob = Math.sin(this.clock * 3) * 1.6;
            this.drawStone({ x: START.x, y: START.y + bob * 0.3, vx: 0, vy: 0, spin: this.spin, team: "red", active: true, angle: this.spin * 0.6 });
        }
        // Shot-stone marker: pulsing ring on whoever currently scores.
        const live = scoreEnd(this.stones);
        if (live.team && this.phase !== "menu") {
            const best = this.stones.filter((s) => s.active && s.team === live.team)
                .sort((a, b) => Math.hypot(a.x - HOUSE.x, a.y - HOUSE.y) - Math.hypot(b.x - HOUSE.x, b.y - HOUSE.y))[0];
            if (best) {
                c.strokeStyle = live.team === "red" ? "rgba(214,58,53,.85)" : "rgba(210,150,0,.9)";
                c.lineWidth = 2.6;
                c.setLineDash([6, 5]);
                c.lineDashOffset = -this.clock * 22;
                c.beginPath();
                c.arc(best.x, best.y, STONE_R + 6 + Math.sin(this.clock * 4) * 1.6, 0, Math.PI * 2);
                c.stroke();
                c.setLineDash([]);
            }
        }
        for (const s of this.stones)
            if (s.active)
                this.drawStone(s);
        // Particles above stones.
        for (const p of this.particles) {
            c.globalAlpha = Math.max(0, 1 - p.life / p.maxLife);
            c.fillStyle = p.color;
            c.beginPath();
            c.arc(p.x, p.y, p.size, 0, Math.PI * 2);
            c.fill();
        }
        c.globalAlpha = 1;
        if (this.phase === "charging")
            this.drawPowerBar();
        if (this.sweeping && this.phase === "moving") {
            c.fillStyle = "rgba(20,80,140,.9)";
            c.font = "bold 23px system-ui";
            c.fillText("🧹 Sweeping!", 44, 60);
        }
        c.restore();
    }
    /** Trajectory preview: simulates the exact physics (curl + friction),
     *  at charged power while charging, reference draw pace while aiming.
     *  Shows predicted resting spot and first-contact ghost. */
    drawAimGuide() {
        const c = this.ctx;
        const speed0 = this.phase === "charging"
            ? powerToSpeed(this.power)
            : Math.sqrt(2 * FRICTION * (HOUSE.x - START.x));
        let x = START.x, y = START.y;
        let vx = Math.cos(this.aimAngle) * speed0;
        let vy = Math.sin(this.aimAngle) * speed0;
        let contact = null;
        const others = this.stones.filter((s) => s.active);
        for (let i = 0; i < 600; i++) {
            const speed = Math.hypot(vx, vy);
            if (speed < 5)
                break;
            const h = 1 / 120;
            const curl = this.spin * CURL * Math.min(1, 160 / Math.max(60, speed));
            vx += (-vy / speed) * curl * h;
            vy += (vx / speed) * curl * h;
            const ns = Math.max(0, speed - FRICTION * h);
            vx *= ns / speed;
            vy *= ns / speed;
            x += vx * h;
            y += vy * h;
            if (i % 11 === 0) {
                const fade = 0.85 - (i / 600) * 0.55;
                c.fillStyle = `rgba(214,58,53,${fade.toFixed(2)})`;
                c.strokeStyle = "rgba(255,255,255,.85)";
                c.lineWidth = 1;
                c.beginPath();
                c.arc(x, y, 3.6 - (i / 600) * 1.6, 0, Math.PI * 2);
                c.fill();
                c.stroke();
            }
            if (!contact) {
                for (const o of others) {
                    if (Math.hypot(o.x - x, o.y - y) < STONE_R * 2) {
                        contact = { x, y };
                        break;
                    }
                }
                if (contact)
                    break;
            }
            if (x > W - 24 || y < 43 || y > H - 43)
                break;
        }
        const end = contact ?? { x, y };
        c.strokeStyle = contact ? "rgba(230,140,0,.95)" : "rgba(214,58,53,.65)";
        c.lineWidth = 2.2;
        c.setLineDash([5, 4]);
        c.beginPath();
        c.arc(end.x, end.y, STONE_R, 0, Math.PI * 2);
        c.stroke();
        c.setLineDash([]);
        if (contact) {
            c.fillStyle = "rgba(160,90,0,.95)";
            c.font = "bold 14px system-ui";
            c.fillText("contact!", end.x - 26, end.y - STONE_R - 8);
        }
    }
    drawPowerBar() {
        const c = this.ctx;
        const bw = 420, bx = (W - bw) / 2, by = H - 62;
        c.fillStyle = "rgba(10,35,60,.82)";
        c.beginPath();
        c.roundRect(bx - 12, by - 34, bw + 24, 66, 12);
        c.fill();
        c.fillStyle = "#fff";
        c.font = "bold 15px system-ui";
        c.fillText("POWER", bx, by - 14);
        const frac = (speed) => speedToPower(speed);
        // Zones: guard / draw / takeout pace bands.
        const zones = [
            [frac(Math.sqrt(2 * FRICTION * 560)), frac(Math.sqrt(2 * FRICTION * 690)), "rgba(110,193,255,.5)", "GUARD"],
            [frac(Math.sqrt(2 * FRICTION * 730)), frac(Math.sqrt(2 * FRICTION * 840)), "rgba(123,216,143,.55)", "DRAW"],
            [frac(500), 1, "rgba(255,123,114,.5)", "TAKEOUT"],
        ];
        c.fillStyle = "#2a435f";
        c.fillRect(bx, by, bw, 16);
        for (const [a, b, color, label] of zones) {
            const x0 = bx + bw * Math.max(0, a), x1 = bx + bw * Math.min(1, b);
            c.fillStyle = color;
            c.fillRect(x0, by, Math.max(0, x1 - x0), 16);
            c.fillStyle = "rgba(255,255,255,.92)";
            c.font = "bold 10px system-ui";
            c.fillText(label, x0 + 4, by + 28);
        }
        // Tick marks every 10%.
        c.fillStyle = "rgba(255,255,255,.75)";
        for (let i = 0; i <= 10; i++) {
            const tx = bx + (bw * i) / 10;
            c.fillRect(tx - 0.75, by - 4, 1.5, i % 5 === 0 ? 8 : 5);
        }
        // Fill + needle.
        const hue = 120 - this.power * 120;
        c.fillStyle = `hsla(${hue} 85% 52% / .88)`;
        c.fillRect(bx, by, bw * this.power, 16);
        const nx = bx + bw * this.power;
        c.fillStyle = "#fff";
        c.beginPath();
        c.moveTo(nx - 6, by - 8);
        c.lineTo(nx + 6, by - 8);
        c.lineTo(nx, by + 1);
        c.closePath();
        c.fill();
        c.fillRect(nx - 1.5, by, 3, 16);
        // Tee sweet-spot marker.
        const teeX = bx + bw * frac(Math.sqrt(2 * FRICTION * (HOUSE.x - START.x)));
        c.fillStyle = "#ffe082";
        c.fillRect(teeX - 1.5, by - 5, 3, 26);
        c.font = "bold 10px system-ui";
        c.fillText("TEE", teeX - 11, by - 10);
    }
    drawStone(s) {
        const c = this.ctx;
        const speed = Math.hypot(s.vx, s.vy);
        // Soft contact shadow, stretching with speed.
        c.fillStyle = "rgba(30,60,90,.26)";
        c.beginPath();
        c.ellipse(s.x + 3 - s.vx * 0.012, s.y + 6, STONE_R + speed * 0.008, STONE_R * 0.8, 0, 0, Math.PI * 2);
        c.fill();
        // Granite body.
        const g = c.createRadialGradient(s.x - 6, s.y - 7, 3, s.x, s.y, STONE_R);
        g.addColorStop(0, "#f7fafc");
        g.addColorStop(0.6, "#bccbd9");
        g.addColorStop(1, "#7b90a6");
        c.fillStyle = g;
        c.beginPath();
        c.arc(s.x, s.y, STONE_R, 0, Math.PI * 2);
        c.fill();
        c.strokeStyle = "#5c7186";
        c.lineWidth = 1.6;
        c.stroke();
        // Speckles rotate with the stone so spin is visible.
        c.save();
        c.translate(s.x, s.y);
        c.rotate(s.angle);
        c.fillStyle = "rgba(90,115,140,.55)";
        for (let i = 0; i < 7; i++) {
            const a = (i / 7) * Math.PI * 2;
            c.beginPath();
            c.arc(Math.cos(a) * STONE_R * 0.82, Math.sin(a) * STONE_R * 0.82, 1.5, 0, Math.PI * 2);
            c.fill();
        }
        c.restore();
        // Coloured band + inner disc.
        c.fillStyle = s.team === "red" ? "#d63a35" : "#f2b705";
        c.beginPath();
        c.arc(s.x, s.y, STONE_R * 0.68, 0, Math.PI * 2);
        c.fill();
        const bg = c.createRadialGradient(s.x - 4, s.y - 5, 2, s.x, s.y, STONE_R * 0.68);
        bg.addColorStop(0, "rgba(255,255,255,.4)");
        bg.addColorStop(0.55, "rgba(255,255,255,0)");
        c.fillStyle = bg;
        c.beginPath();
        c.arc(s.x, s.y, STONE_R * 0.68, 0, Math.PI * 2);
        c.fill();
        c.fillStyle = "#eef3f8";
        c.beginPath();
        c.arc(s.x, s.y, STONE_R * 0.4, 0, Math.PI * 2);
        c.fill();
        // Handle rotates with spin.
        c.save();
        c.translate(s.x, s.y);
        c.rotate(s.angle);
        c.strokeStyle = s.team === "red" ? "#a11f1c" : "#b97f02";
        c.lineWidth = 4.2;
        c.lineCap = "round";
        c.beginPath();
        c.moveTo(-8, 0);
        c.quadraticCurveTo(0, -9.5, 8, 0);
        c.stroke();
        c.restore();
        // Specular highlight.
        c.fillStyle = "rgba(255,255,255,.75)";
        c.beginPath();
        c.ellipse(s.x - 6.5, s.y - 8.5, 4.6, 2.8, -0.6, 0, Math.PI * 2);
        c.fill();
    }
}
// Boot only in a browser; importing this module in Node is side-effect free.
if (typeof document !== "undefined") {
    const root = document.getElementById("app") ?? document.body;
    new Game(root);
}
