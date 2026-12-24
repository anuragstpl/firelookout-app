// Hooks for the emulator smoke test and store screenshots.
import { core } from "./kit/core";
import { go, wait } from "./kit/ui";
import { titleScreen } from "./screens";

type W = Window & Record<string, any>;
async function until(f: () => boolean, ms = 15000) {
  const t = Date.now();
  while (Date.now() - t < ms) {
    if (f()) return true;
    await wait(100);
  }
  return false;
}
const text = () => (document.querySelector("#app .screen") as HTMLElement | null)?.innerText.slice(0, 400) ?? "";

export function installTestHooks(): void {
  const w = window as W;
  w.__g = {
    core,
    text,
    go: { title: () => go(titleScreen()) },
    /** Starts a day, waits `secs`, then turns to a burning fire and takes its bearing. */
    async lookDay(secs = 20) {
      w.__day = null;
      go(titleScreen());
      await until(() => !!document.querySelector("#btn-start"));
      (document.querySelector("#btn-start") as HTMLElement).click();
      if (!(await until(() => !!w.__day))) return "no day";
      await until(() => JSON.parse(JSON.stringify(w.__day.state())).burning > 0 && performance.now() > 0, 60000);
      await wait(secs * 1000);
      return w.__day.look();
    },
    /** Plays a day with the autopilot (reaction time in seconds); stop after `secs` if > 0. */
    async autoDay(react = 0.6, secs = 0) {
      w.__day = null;
      go(titleScreen());
      await until(() => !!document.querySelector("#btn-start"));
      (document.querySelector("#btn-start") as HTMLElement).click();
      if (!(await until(() => !!w.__day))) return "no day";
      if (react > 0) w.__day.auto(react);
      if (secs > 0) {
        await wait(secs * 1000);
        return JSON.stringify(w.__day.state());
      }
      if (!(await until(() => !!document.querySelector("#btn-next"), 400000))) return "no report: " + text();
      await wait(800);
      return text();
    },
  };
}
