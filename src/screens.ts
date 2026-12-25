// Fire Lookout: title, the day in the tower (pan the panorama, tap smoke for a bearing, send
// a crew), the daily report with its map, the season report, settings.
import titleSvg from "./title.svg.txt?raw";
import { afterRound } from "./kit/adplan";
import { core } from "./kit/core";
import { icon } from "./kit/icons";
import { Loop, Stage, rr } from "./kit/loop";
import { keepAwake, rewardedReady, showRewarded } from "./kit/native";
import { askIfDue, noteGoodMoment } from "./kit/review";
import { settingsScreen } from "./kit/settings";
import { sfx, vibrate } from "./kit/sound";
import { go, h, sheet, svg, toast, type Screen } from "./kit/ui";

interface Fire {
  at: number;
  bearing: number;
  dist: number;
  grow: number;
}
interface Crew {
  kind: "ground" | "heli" | "air";
  name: string;
  note: string;
  cap: number;
  setup: number;
  per_km: number;
  reload: number;
}
interface Day {
  day: number;
  season: number;
  day_in_season: number;
  weather: string;
  wind_dir: number;
  wind_kmh: number;
  duration: number;
  start_clock: number;
  fires: Fire[];
  crews: Crew[];
  hints: boolean;
}
interface State {
  day: number;
  season: number;
  dayInSeason: number;
  seasonDays: number;
  fires: number;
  out: number;
  lostHa: number;
  saved: number;
  fastest: number | null;
  spareHeli: boolean;
  streak: number;
  bestStreak: number;
}
interface Report {
  day: number;
  dayInSeason: number;
  season: number;
  fires: number;
  out: number;
  spread: number;
  lostHa: number;
  fastest: number | null;
  daySaved: number;
  seasonSaved: number;
  passed: boolean;
  stars: number;
  note: string;
  nextDay: number;
  nextInSeason: number;
  seasonDone: boolean;
}
interface MapFire {
  bearing: number;
  dist: number;
  out: boolean;
  lost: number;
}

const err = (e: unknown) => toast(String((e as Error).message || e));
const TAGS = { ground: ["CREW", "#C43F19"], heli: ["HELI", "#3B6FB6"], air: ["AIR", "#7A5A9E"] } as const;
const COMPASS = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"];
const WORDS = ["north", "north-east", "east", "south-east", "south", "south-west", "west", "north-west"];
const norm = (b: number) => ((b % 360) + 360) % 360;
const diff = (a: number, b: number) => ((a - b + 540) % 360) - 180;
const point = (b: number) => Math.round(norm(b) / 45) % 8;
const mmss = (s: number) => `${Math.floor(s / 60)}:${String(Math.max(0, Math.floor(s % 60))).padStart(2, "0")}`;
const R = (d: number) => (d * Math.PI) / 180;

// ---- Title -----------------------------------------------------------------------------

export function titleScreen(): Screen {
  let root: HTMLElement;
  return {
    banner: true,
    render() {
      root = h("div", { class: "screen", style: { paddingTop: "0" } });
      return root;
    },
    async mounted() {
      const st = await core<State>("state").catch(() => null);
      root.append(
        h("div", { class: "title-art", style: { position: "relative" } }, svg(titleSvg), h("button", { class: "icon-btn", "aria-label": "Settings", html: icon.gear, style: { position: "absolute", right: "16px", top: "calc(var(--top) + 12px)" }, onclick: () => go(settings()) })),
        h("div", { class: "eyebrow", style: { marginTop: "14px" } }, st && st.season > 1 ? `Season ${st.season} · day ${st.dayInSeason}` : `Summer season · day ${st?.dayInSeason ?? 1}`),
        h("h1", { class: "big-title", style: { marginTop: "6px" } }, "Fire Lookout"),
        h("p", { class: "muted", style: { fontSize: "17px", marginTop: "8px" } }, "Watch the ridges from your tower. Spot smoke early, take a bearing, send the right crew."),
        h("div", { class: "spacer" }),
        h("div", { class: "col" }, h("button", { class: "btn primary wide", id: "btn-start", onclick: () => (sfx.tap(), startDay()) }, "Climb the tower"), h("button", { class: "btn wide", onclick: () => go(seasonScreen()) }, "Season report")),
      );
    },
    back: () => false,
  };
}

function settings(): Screen {
  return settingsScreen({
    about: "Fire Lookout is a game about spotting wildfires from a lookout tower and sending crews to put them out. It is free and shows ads from Google AdMob.",
    privacy: "anuragstpl.github.io/firelookout/privacy",
    onReset: async () => void (await core("reset")),
    back: () => go(titleScreen()),
    backIcon: icon.back,
  });
}

async function startDay(): Promise<void> {
  try {
    go(dayScreen(await core<Day>("start")));
  } catch (e) {
    err(e);
  }
}

// ---- Terrain: periodic in bearing so the panorama wraps all the way round -----------------

const wave = (b: number, parts: Array<[number, number, number]>) => parts.reduce((s, [k, a, p]) => s + a * Math.sin(R(b) * k + p), 0);
const farH = (b: number) => wave(b, [[3, 0.5, 1], [7, 0.3, 2], [13, 0.15, 0.5], [23, 0.06, 3]]);
const midH = (b: number) => wave(b, [[2, 0.4, 4], [5, 0.35, 1.3], [11, 0.2, 2.2], [29, 0.05, 1]]);
const treeH = (b: number) => {
  const k = Math.floor(norm(b) / 1.6);
  const x = Math.sin(k * 12.9898) * 43758.5453;
  return 0.6 + (x - Math.floor(x)) * 0.6 + 0.4 * Math.sin(R(b) * 4 + 1);
};

// ---- The day ---------------------------------------------------------------------------

interface FireRun {
  f: Fire;
  level: number;
  started: boolean;
  out: boolean;
  outAt: number;
  escaped: boolean;
  lost: number;
  spotted: boolean;
  reachedFull: boolean;
}
interface Job {
  fire: number;
  phase: "out" | "back" | "reload";
  t: number;
}

export function dayScreen(d: Day): Screen {
  const fov = 100;
  let yaw = d.fires[0] ? norm(d.fires[0].bearing + (d.hints ? 8 : 70)) : 0;
  let clock = 0;
  let ended = false;
  let paused = false;
  let fastest = -1;
  const fires: FireRun[] = d.fires.map((f) => ({ f, level: 1, started: false, out: false, outAt: 0, escaped: false, lost: 0, spotted: false, reachedFull: false }));
  const jobs: Array<Job | null> = d.crews.map(() => null);
  let picked: number | null = null;
  let crewSel: number | null = null;
  let stage: Stage;
  let loop: Loop;
  let drag: { x: number; yaw: number; moved: number } | null = null;
  const els: Record<string, HTMLElement> = {};
  const windTo = norm(d.wind_dir + 180);

  const live = (r: FireRun) => r.started && !r.out && !r.escaped;
  const travel = (c: Crew, f: Fire) => c.setup + f.dist * c.per_km;
  const ready = (k: number) => jobs[k] === null;

  const geo = () => {
    const w = stage.w;
    const hh = stage.h - 28;
    const ppd = w / fov;
    const sx = (b: number) => w / 2 + diff(b, yaw) * ppd;
    const bAt = (x: number) => norm(yaw + (x - w / 2) / ppd);
    const farY = (b: number) => hh * 0.46 - farH(b) * hh * 0.09;
    const midY = (b: number) => hh * 0.62 - midH(b) * hh * 0.06;
    const treeY = (b: number) => hh * 0.86 - treeH(b) * hh * 0.08;
    const baseY = (f: Fire) => {
      const t = Math.min(1, Math.max(0, (f.dist - 2) / 9));
      return midY(f.bearing) + 10 + (farY(f.bearing) + 6 - midY(f.bearing) - 10) * t;
    };
    const scale = (f: Fire) => 1.35 - Math.min(1, (f.dist - 2) / 9) * 0.75;
    return { w, hh, ppd, sx, bAt, farY, midY, treeY, baseY, scale };
  };

  const column = (r: FireRun, g: ReturnType<typeof geo>) => {
    const s = g.scale(r.f);
    const size = Math.min(5, Math.floor(r.level));
    return { x: g.sx(r.f.bearing), y: g.baseY(r.f), hgt: (44 + size * 22) * s, wid: (7 + size * 4) * s };
  };

  // -- input
  const down = (e: PointerEvent) => {
    if (ended || paused) return;
    (e.target as HTMLElement).setPointerCapture?.(e.pointerId);
    drag = { x: e.clientX, yaw, moved: 0 };
  };
  const move = (e: PointerEvent) => {
    if (!drag) return;
    const dx = e.clientX - drag.x;
    drag.moved = Math.max(drag.moved, Math.abs(dx));
    yaw = norm(drag.yaw - dx / (stage.w / fov));
    if (drag.moved > 8) els.hint.style.opacity = "0";
  };
  const up = (e: PointerEvent) => {
    if (!drag) return;
    const moved = drag.moved;
    drag = null;
    if (moved > 8) return;
    const p = stage.at(e);
    const g = geo();
    let best = -1;
    let bd = 1e9;
    fires.forEach((r, i) => {
      if (!live(r)) return;
      const c = column(r, g);
      const dx = Math.abs(p.x - c.x);
      if (dx < Math.max(24, c.wid * 1.6) && p.y > c.y - c.hgt - 14 && p.y < c.y + 24 && dx < bd) ((bd = dx), (best = i));
    });
    if (best < 0) {
      toast("No smoke there");
      return;
    }
    pick(best);
  };

  const pick = (i: number) => {
    const r = fires[i];
    picked = i;
    els.hint.style.opacity = "0";
    if (!r.spotted) {
      r.spotted = true;
      const t = clock - r.f.at;
      if (fastest < 0 || t < fastest) fastest = t;
    }
    sfx.tick();
    vibrate(12);
    if (crewSel === null || !ready(crewSel)) crewSel = null;
    redraw();
  };

  const dispatchCrew = () => {
    if (picked === null || crewSel === null) return;
    const r = fires[picked];
    if (!live(r)) return toast("That fire is already out");
    if (!ready(crewSel)) return;
    jobs[crewSel] = { fire: picked, phase: "out", t: travel(d.crews[crewSel], r.f) };
    sfx.whoosh();
    crewSel = null;
    redraw();
  };

  // -- readouts and crews
  const title = () => {
    if (picked !== null && live(fires[picked])) {
      const f = fires[picked].f;
      return `Smoke on the ${WORDS[point(f.bearing)]} ${f.dist > 7 ? "ridge" : f.dist > 4 ? "slopes" : "valley floor"}`;
    }
    const n = fires.filter((r) => live(r) && r.spotted).length;
    return n ? `${n} fire${n > 1 ? "s" : ""} burning` : "Watching the ridges";
  };
  const crewState = (k: number): [string, string] => {
    const j = jobs[k];
    if (!j) return ["Ready", "var(--good)"];
    if (j.phase === "out") return [`On the way · ${mmss(j.t)}`, "#B8541F"];
    if (j.phase === "back") return ["Heading back", "#B8541F"];
    return [`Ready in ${Math.ceil(j.t)} s`, "#B8541F"];
  };
  const redraw = () => {
    const m = d.start_clock + Math.floor(clock / 6);
    els.eyebrow.textContent = `Day ${d.day_in_season} · ${Math.floor(m / 60)}:${String(m % 60).padStart(2, "0")} · ${d.weather}`.toUpperCase();
    els.title.textContent = title();
    const f = picked !== null && live(fires[picked]) ? fires[picked] : null;
    els.bearing.textContent = f ? `${Math.round(f.f.bearing)}°` : "—";
    els.dist.textContent = f ? `~${Math.round(f.f.dist)} km` : "—";
    els.crews.replaceChildren(
      ...d.crews.map((c, k) => {
        const [st, col] = crewState(k);
        const [tag, tc] = TAGS[c.kind];
        return h(
          "button",
          { class: `crew ${crewSel === k ? "sel" : ""}`, disabled: ready(k) ? undefined : true, onclick: () => ((crewSel = k), sfx.soft(), redraw()) },
          h("span", { class: "tag", style: { background: tc } }, tag),
          h("div", { style: { minWidth: "0" } }, h("b", {}, c.name), h("small", {}, c.note)),
          h("span", { class: "st", style: { color: col } }, st),
        );
      }),
    );
    const btn = els.go as HTMLButtonElement;
    if (!f) {
      btn.textContent = "Tap smoke to take a bearing";
      btn.disabled = true;
    } else if (crewSel === null) {
      btn.textContent = "Pick a crew to send";
      btn.disabled = true;
    } else {
      const c = d.crews[crewSel];
      btn.textContent = `Send ${c.kind === "ground" ? "ground crew" : c.kind === "heli" ? "helicopter" : "water bomber"} to ${Math.round(f.f.bearing)}°`;
      btn.disabled = false;
    }
  };

  // -- simulation
  const end = async () => {
    if (ended) return;
    ended = true;
    loop.stop();
    keepAwake(false);
    const out = fires.filter((r) => r.out).length;
    const spread = fires.filter((r) => r.reachedFull && !r.out).length;
    const lost = fires.reduce((s, r) => s + r.lost, 0);
    const map: MapFire[] = fires.map((r) => ({ bearing: r.f.bearing, dist: r.f.dist, out: r.out, lost: r.lost }));
    try {
      const rep = await core<Report>("finish", { out, spread, lost_ha: lost, fastest: fastest >= 0 ? fastest : null });
      await afterRound();
      go(reportScreen(rep, map));
    } catch (e) {
      err(e);
      go(titleScreen());
    }
  };

  let lastUi = 0;
  const step = (dt: number) => {
    if (paused || ended) return draw();
    clock += dt;
    fires.forEach((r) => {
      if (!r.started && clock >= r.f.at) {
        r.started = true;
        if (d.hints && picked === null) els.hint.style.opacity = "1";
      }
      if (!live(r)) return;
      r.level += dt / r.f.grow;
      if (r.level >= 5) {
        r.level = 5;
        if (!r.reachedFull) {
          r.reachedFull = true;
          sfx.bad();
          vibrate(30);
        }
        r.lost += dt / 3;
        if (r.lost >= 10) {
          r.lost = 10;
          r.escaped = true;
        }
      }
    });
    jobs.forEach((j, k) => {
      if (!j) return;
      j.t -= dt;
      if (j.t > 0) return;
      const c = d.crews[k];
      const r = fires[j.fire];
      if (j.phase === "out") {
        if (live(r)) {
          if (r.level < c.cap + 1) {
            r.out = true;
            r.outAt = clock;
            sfx.good();
            vibrate(15);
          } else {
            r.level = Math.max(1, r.level - c.cap);
            sfx.thud();
          }
        }
        jobs[k] = { fire: j.fire, phase: "back", t: r.f.dist * c.per_km };
      } else if (j.phase === "back") jobs[k] = { fire: j.fire, phase: "reload", t: c.reload };
      else jobs[k] = null;
    });
    if (clock - lastUi > 0.25) {
      lastUi = clock;
      redraw();
    }
    const allStarted = fires.every((r) => r.started);
    if ((allStarted && !fires.some(live) && clock > d.fires[d.fires.length - 1].at + 3) || clock > d.duration + 40) void end();
    draw();
  };

  const draw = () => {
    const c = stage.ctx;
    const g = geo();
    const W = g.w;
    // sky
    const sky = c.createLinearGradient(0, 0, 0, g.hh * 0.6);
    sky.addColorStop(0, "#F2A65E");
    sky.addColorStop(1, "#F8D9A8");
    c.fillStyle = sky;
    c.fillRect(0, 0, W, stage.h);
    // the sun sits in the west
    const sunX = g.sx(255);
    if (sunX > -60 && sunX < W + 60) {
      c.fillStyle = "rgba(255,240,200,0.85)";
      c.beginPath();
      c.arc(sunX, g.hh * 0.3, 26, 0, Math.PI * 2);
      c.fill();
    }
    const ridge = (fy: (b: number) => number, color: string, stepPx = 4) => {
      c.fillStyle = color;
      c.beginPath();
      c.moveTo(0, g.hh);
      for (let x = 0; x <= W + stepPx; x += stepPx) c.lineTo(x, fy(g.bAt(x)));
      c.lineTo(W, g.hh);
      c.closePath();
      c.fill();
    };
    // a few soft clouds, fixed in the sky
    c.fillStyle = "rgba(255,248,235,0.55)";
    for (const [cb, cyf, cw] of [[30, 0.14, 70], [140, 0.22, 50], [215, 0.1, 90], [300, 0.18, 60]] as const) {
      const x = g.sx(cb);
      if (x < -120 || x > W + 120) continue;
      const y = g.hh * cyf;
      c.beginPath();
      c.ellipse(x, y, cw, 11, 0, 0, Math.PI * 2);
      c.ellipse(x - cw * 0.3, y - 8, cw * 0.45, 12, 0, 0, Math.PI * 2);
      c.ellipse(x + cw * 0.25, y - 6, cw * 0.4, 10, 0, 0, Math.PI * 2);
      c.fill();
    }
    ridge(g.farY, "#C98E78");
    // far smoke sits behind the middle hills, near smoke in front
    const live2 = fires.map((r, i) => ({ r, i })).filter(({ r }) => live(r) || (r.out && clock - r.outAt < 3));
    const drawSmoke = ({ r, i }: { r: FireRun; i: number }) => {
      const col = column(r, g);
      if (col.x < -80 || col.x > W + 80) return;
      const drift = Math.sin(R(windTo - r.f.bearing)) * (0.4 + d.wind_kmh / 30);
      const steam = r.out;
      const alpha = steam ? Math.max(0, 1 - (clock - r.outAt) / 3) : 1;
      const n = 12;
      for (let k = 0; k < n; k++) {
        const ph = (k / n + clock * 0.12) % 1;
        const yy = col.y - ph * col.hgt;
        const xx = col.x + drift * Math.pow(ph, 1.4) * col.hgt * 0.5 + Math.sin(ph * 6 + i) * col.wid * 0.25;
        const rad = col.wid * (0.6 + ph * 1.3);
        c.fillStyle = steam ? `rgba(255,255,255,${0.45 * (1 - ph) * alpha})` : `rgba(104,92,84,${0.42 * (1 - ph * 0.8)})`;
        c.beginPath();
        c.arc(xx, yy, rad, 0, Math.PI * 2);
        c.fill();
      }
      if (!steam && r.level >= 3) {
        const fl = 0.7 + 0.3 * Math.sin(clock * 18 + i);
        c.fillStyle = `rgba(255,120,30,${0.55 * fl})`;
        c.beginPath();
        c.ellipse(col.x, col.y, col.wid * (r.level - 1.5), col.wid * 0.7, 0, 0, Math.PI * 2);
        c.fill();
      }
      if (picked === i && live(r)) {
        const cy = col.y - col.hgt * 0.3;
        c.strokeStyle = "#2B1D14";
        c.lineWidth = 2;
        c.beginPath();
        c.arc(col.x, cy, 22, 0, Math.PI * 2);
        c.moveTo(col.x - 32, cy);
        c.lineTo(col.x - 12, cy);
        c.moveTo(col.x + 12, cy);
        c.lineTo(col.x + 32, cy);
        c.moveTo(col.x, cy - 32);
        c.lineTo(col.x, cy - 12);
        c.moveTo(col.x, cy + 12);
        c.lineTo(col.x, cy + 32);
        c.stroke();
        c.fillStyle = "#D9481F";
        c.beginPath();
        c.arc(col.x, col.y, 4, 0, Math.PI * 2);
        c.fill();
      }
    };
    live2.filter(({ r }) => r.f.dist > 6).forEach(drawSmoke);
    ridge(g.midY, "#7C9A5A");
    live2.filter(({ r }) => r.f.dist <= 6).forEach(drawSmoke);
    // forest
    c.fillStyle = "#3F5A35";
    c.beginPath();
    c.moveTo(0, g.hh);
    for (let x = -10; x <= W + 10; x += 6) {
      const b = g.bAt(x);
      const ty = g.treeY(b);
      c.lineTo(x, ty + 10);
      c.lineTo(x + 3, ty);
    }
    c.lineTo(W + 10, g.hh);
    c.closePath();
    c.fill();
    // compass strip
    c.fillStyle = "#2B1D14";
    c.fillRect(0, g.hh, W, stage.h - g.hh);
    c.textAlign = "center";
    c.textBaseline = "middle";
    const first = Math.ceil(g.bAt(0) / 15) * 15;
    for (let k = 0; k < fov / 15 + 2; k++) {
      const b = norm(first + k * 15);
      const x = g.sx(b);
      if (x < -20 || x > W + 20) continue;
      const card = b % 45 === 0;
      c.fillStyle = card ? "#F2A65E" : "#E9DCC4";
      c.font = `${card ? 800 : 600} 12px "Archivo", sans-serif`;
      c.fillText(card ? `${COMPASS[b / 45]} ${b}°` : `${b}°`, x, g.hh + 14);
    }
    // crews out and known fires on the strip
    jobs.forEach((j, k) => {
      if (!j || j.phase !== "out") return;
      const x = g.sx(fires[j.fire].f.bearing);
      if (x < 0 || x > W) return;
      c.fillStyle = TAGS[d.crews[k].kind][1];
      c.beginPath();
      c.arc(x + (k - 1) * 9, g.hh + 3, 4, 0, Math.PI * 2);
      c.fill();
    });
    // smoke out of view: a nudge at the edge once it has burned a while (always on the first days)
    fires.forEach((r) => {
      if (!live(r)) return;
      const x = g.sx(r.f.bearing);
      if (x > 0 && x < W) return;
      if (!d.hints && !r.spotted && clock - r.f.at < 10) return;
      const left = diff(r.f.bearing, yaw) < 0;
      const ex = left ? 14 : W - 14;
      const ey = g.hh * 0.38;
      const pulse = 0.6 + 0.4 * Math.sin(clock * 6);
      c.fillStyle = `rgba(196,63,25,${pulse})`;
      c.beginPath();
      c.moveTo(ex + (left ? -6 : 6), ey);
      c.lineTo(ex + (left ? 8 : -8), ey - 12);
      c.lineTo(ex + (left ? 8 : -8), ey + 12);
      c.closePath();
      c.fill();
    });
  };

  const leave = () => {
    paused = true;
    void sheet(h("div", { class: "col" }, h("h2", {}, "Climb down?"), h("p", { class: "muted" }, "Today ends now and starts again next time.")), [
      { label: "Keep watching", value: "stay", kind: "primary" },
      { label: "Climb down", value: "stop" },
    ]).then((v) => {
      if (v === "stop") {
        ended = true;
        loop.stop();
        keepAwake(false);
        go(titleScreen());
      } else paused = false;
    });
    return true;
  };

  return {
    banner: false,
    render() {
      els.eyebrow = h("div", { class: "eyebrow" }, "");
      els.title = h("div", { style: { fontWeight: "800", fontSize: "21px", lineHeight: "1.1" } }, "Watching the ridges");
      els.hint = h("div", { class: "hint", style: { opacity: d.hints ? "1" : "0" } }, "Drag to look around · tap the smoke");
      els.bearing = h("b", {}, "—");
      els.dist = h("b", {}, "—");
      els.crews = h("div", { class: "crews" });
      els.go = h("button", { class: "btn primary wide", id: "btn-send", onclick: dispatchCrew }, "");
      const windArrow = `<svg width="18" height="18" viewBox="0 0 24 24" style="transform:rotate(${windTo - 90}deg)"><path d="M4 12h14M13 6l6 6-6 6" stroke="#2B1D14" stroke-width="2.6" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
      return h(
        "div",
        { class: "screen play" },
        h("div", { class: "hud" }, h("button", { class: "icon-btn", "aria-label": "Pause", html: icon.pause, onclick: leave }), h("div", { class: "grow" }, els.eyebrow, els.title)),
        h("div", { class: "view", onpointerdown: down, onpointermove: move, onpointerup: up, onpointercancel: () => (drag = null) }, h("canvas", { "aria-label": "The view from the tower" }), els.hint),
        h(
          "div",
          { class: "readouts" },
          h("div", { class: "readout" }, h("span", {}, "Bearing"), els.bearing),
          h("div", { class: "readout" }, h("span", {}, "Distance"), els.dist),
          h("div", { class: "readout" }, h("span", {}, "Wind"), h("b", { html: `${windArrow} ${COMPASS[point(d.wind_dir)]} ${d.wind_kmh}` })),
        ),
        els.crews,
        els.go,
      );
    },
    mounted(root) {
      stage = new Stage(root.querySelector("canvas")!, () => draw());
      keepAwake(true);
      redraw();
      loop = new Loop(step);
      loop.start();
      (window as unknown as Record<string, unknown>).__day = {
        state: () => ({ clock, out: fires.filter((r) => r.out).length, burning: fires.filter(live).length, lost: Math.round(fires.reduce((s, r) => s + r.lost, 0)), ended }),
        // for screenshots: turn to the first burning fire, take its bearing and pick a crew
        look: () => {
          const i = fires.findIndex(live);
          if (i < 0) return -1;
          yaw = norm(fires[i].f.bearing + 8);
          pick(i);
          const k = d.crews.findIndex((c, j) => ready(j) && c.cap >= fires[i].level);
          crewSel = k >= 0 ? k : null;
          redraw();
          return i;
        },
        // autopilot: look at the worst fire, take its bearing, send the smallest crew that can do it
        auto: (react = 0.6) => {
          const tick = () => {
            if (ended) return;
            if (!paused) {
              const need = fires
                .map((r, i) => ({ r, i, sent: jobs.reduce((s, j, k) => s + (j && j.phase === "out" && j.fire === i ? d.crews[k].cap : 0), 0) }))
                .filter(({ r, i, sent }) => live(r) && sent < r.level + 0.6 && (r.spotted || clock - r.f.at >= 2 + (i % 4) * 1.5))
                .sort((a, b) => b.r.level - a.r.level);
              if (need.length) {
                const { r, i, sent } = need[0];
                yaw = norm(r.f.bearing + 6);
                if (picked !== i) pick(i);
                const left = r.level + 0.6 - sent;
                const free = d.crews.map((c, k) => ({ c, k })).filter(({ k }) => ready(k));
                const fit = free.filter(({ c }) => c.cap >= left).sort((a, b) => a.c.cap - b.c.cap || travel(a.c, r.f) - travel(b.c, r.f))[0] ?? free.sort((a, b) => b.c.cap - a.c.cap)[0];
                if (fit) {
                  crewSel = fit.k;
                  dispatchCrew();
                }
              }
            }
            setTimeout(tick, react * 1000);
          };
          tick();
        },
      };
    },
    leave() {
      loop?.stop();
      stage?.dispose();
    },
    back: leave,
  };
}

// ---- Report ----------------------------------------------------------------------------

function stat(v: string | number, label: string) {
  return h("div", { class: "stat" }, h("b", {}, String(v)), h("span", {}, label));
}

function drawMap(canvas: HTMLCanvasElement, map: MapFire[]): void {
  const st: Stage = new Stage(canvas, () => paint());
  const paint = () => paintMap(st, map);
  paint();
}

function paintMap(st: Stage, map: MapFire[]): void {
  const c = st.ctx;
  const { w, h: hh } = st;
  c.clearRect(0, 0, w, hh);
  c.fillStyle = "#8BA463";
  c.fillRect(0, 0, w, hh);
  c.fillStyle = "#7A955A";
  for (const [x, y, r] of [[0.1, 0.2, 34], [0.85, 0.3, 44], [0.25, 0.75, 30], [0.6, 0.8, 36], [0.45, 0.15, 22]] as const) {
    c.beginPath();
    c.arc(x * w, y * hh, r, 0, Math.PI * 2);
    c.fill();
  }
  c.strokeStyle = "#6CB4DD";
  c.lineWidth = 6;
  c.beginPath();
  c.moveTo(0, hh * 0.55);
  c.bezierCurveTo(w * 0.3, hh * 0.4, w * 0.6, hh * 0.65, w, hh * 0.45);
  c.stroke();
  const cx = w / 2;
  const cy = hh / 2;
  const sc = Math.min(w, hh) / 2 / 12;
  c.strokeStyle = "rgba(43,29,20,0.35)";
  c.setLineDash([4, 5]);
  c.lineWidth = 1.5;
  for (const km of [4, 8]) {
    c.beginPath();
    c.arc(cx, cy, km * sc, 0, Math.PI * 2);
    c.stroke();
  }
  c.setLineDash([]);
  for (const f of map) {
    const x = cx + Math.sin(R(f.bearing)) * f.dist * sc;
    const y = cy - Math.cos(R(f.bearing)) * f.dist * sc;
    if (f.lost > 0.5) {
      c.fillStyle = "rgba(90,40,20,0.55)";
      c.beginPath();
      c.arc(x, y, 6 + f.lost * 1.6, 0, Math.PI * 2);
      c.fill();
    }
    c.fillStyle = f.out ? "#4A3424" : "#C43F19";
    c.beginPath();
    c.arc(x, y, 11, 0, Math.PI * 2);
    c.fill();
    c.strokeStyle = "#fff";
    c.lineWidth = 2.5;
    c.beginPath();
    if (f.out) {
      c.moveTo(x - 5, y);
      c.lineTo(x - 1.5, y + 4);
      c.lineTo(x + 5, y - 4);
    } else {
      c.moveTo(x - 4, y - 4);
      c.lineTo(x + 4, y + 4);
      c.moveTo(x + 4, y - 4);
      c.lineTo(x - 4, y + 4);
    }
    c.stroke();
  }
  c.fillStyle = "#8A5A3A";
  c.strokeStyle = "#2B1D14";
  c.lineWidth = 2;
  rr(c, cx - 8, cy - 8, 16, 16, 2);
  c.fill();
  c.stroke();
}

export function reportScreen(r: Report, map: MapFire[]): Screen {
  let spare = false;
  let root: HTMLElement;
  const headline = r.out === r.fires ? `${r.out} fire${r.out > 1 ? "s" : ""} out before they spread` : r.passed ? `${r.out} of ${r.fires} fires out` : "The forest had a hard day";
  const draw = () => {
    const btnSpare = h("button", {
      class: "btn reward wide",
      html: `${icon.ad} Watch an ad: a spare helicopter tomorrow`,
      onclick: async () => {
        if (!rewardedReady()) return toast("No ad is ready yet. Try again in a moment.");
        if (await showRewarded()) {
          try {
            await core("spare_heli");
            spare = true;
            sfx.coin();
            toast("A spare helicopter is booked for tomorrow");
            draw();
          } catch (e) {
            err(e);
          }
        }
      },
    });
    const canvas = h("canvas", { "aria-label": "Map of today's fires" }) as HTMLCanvasElement;
    root.replaceChildren(
      h("div", { class: "eyebrow" }, `Daily report · day ${r.dayInSeason}`),
      h("h1", { style: { fontSize: "32px", lineHeight: "1.05", margin: "4px 0 12px" } }, headline),
      h("div", { class: "mapbox" }, canvas),
      h("div", { class: "stats", style: { marginTop: "12px" } }, stat(`${r.lostHa} ha`, "forest lost"), stat(r.fastest == null ? "—" : `${r.fastest} s`, "fastest spot"), stat(`${r.seasonSaved}%`, "season saved")),
      h("div", { class: "note", style: { marginTop: "12px" } }, h("b", {}, "Ranger's note"), h("span", { class: "muted" }, r.note)),
      h("div", { class: "spacer" }),
      h("div", { class: "col" }, spare ? "" : btnSpare, h("button", { class: "btn primary wide", id: "btn-next", onclick: () => startDay() }, r.passed ? (r.seasonDone ? `Season ${r.season + 1}, day 1` : `Day ${r.nextInSeason}`) : `Try day ${r.dayInSeason} again`), h("button", { class: "btn wide", onclick: () => go(titleScreen()) }, "Climb down")),
    );
    requestAnimationFrame(() => drawMap(canvas, map));
  };
  return {
    banner: true,
    render() {
      root = h("div", { class: "screen" });
      return root;
    },
    mounted() {
      draw();
      if (r.passed) {
        sfx.great();
        if (r.stars === 3) noteGoodMoment();
        askIfDue(5);
      }
    },
    back: () => (go(titleScreen()), true),
  };
}

export function seasonScreen(): Screen {
  let root: HTMLElement;
  return {
    banner: true,
    render() {
      root = h("div", { class: "screen" });
      return root;
    },
    async mounted() {
      const st = await core<State>("state");
      root.append(
        h("div", { class: "row", style: { marginBottom: "12px" } }, h("button", { class: "icon-btn", "aria-label": "Back", html: icon.back, onclick: () => go(titleScreen()) }), h("h2", { class: "grow" }, "Season report")),
        h("div", { class: "card" }, h("div", { class: "eyebrow" }, `Season ${st.season}`), h("h2", { style: { marginTop: "4px" } }, `Day ${st.dayInSeason} of ${st.seasonDays}`), h("p", { class: "muted" }, st.fires ? `${st.out} of ${st.fires} fires put out so far.` : "No fires yet. Climb the tower to start the season.")),
        h("div", { class: "stats", style: { marginTop: "12px" } }, stat(`${st.saved}%`, "forest saved"), stat(`${st.lostHa} ha`, "forest lost"), stat(st.fastest == null ? "—" : `${st.fastest} s`, "fastest spot")),
        h("div", { class: "stats", style: { marginTop: "8px" } }, stat(st.streak, "perfect days in a row"), stat(st.bestStreak, "best run")),
        h("div", { class: "note", style: { marginTop: "14px" } }, h("b", {}, "How it works"), h("span", { class: "muted" }, "Drag the view to look around. Tap smoke to take its bearing, pick a crew and send it. Ground crews handle small fires, helicopters are fast, water bombers can stop anything but take time to reload. A fire that grows too big spreads and burns forest.")),
      );
    },
    back: () => (go(titleScreen()), true),
  };
}
