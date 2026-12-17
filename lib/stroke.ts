// Stroking ("petting") an avatar: tells a slide from a tap, finds the zone under the hand, and fills a per-zone
// "tickle meter" so that stroking a ticklish spot long enough sets off that spot's reaction clip.
// Pure logic (no DOM), so it can be unit-tested directly.

import type { PlayerAction, Region } from "./types";

/** How a zone responds to stroking. */
export type ZoneKind = "ticklish" | "gentle" | "sensitive";

const TICKLISH = /underarm|ribs|stomach|foot|neck/;
// The chest and groin zones: the hand may pass over them, but they never deform or build up a reaction.
const SENSITIVE = /breast|bikini|groin/;

/** "14-right-ribs" -> "ticklish". */
export function zoneKind(actionId: string): ZoneKind {
  const name = actionId.replace(/^\d+-/, "");
  if (SENSITIVE.test(name)) return "sensitive";
  if (TICKLISH.test(name)) return "ticklish";
  return "gentle";
}

const inRegion = (region: Region | Region[], x: number, y: number) =>
  [region].flat().some((r) => (r.shape === "rect" ? x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h : inPolygon(r.points, x, y)));

function inPolygon(points: [number, number][], x: number, y: number): boolean {
  let inside = false;
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    const [xi, yi] = points[i];
    const [xj, yj] = points[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** The zone at (x, y), both in percent of the frame (0-100), or undefined off the body. */
export const zoneAt = (actions: PlayerAction[], x: number, y: number): PlayerAction | undefined => actions.find((a) => inRegion(a.region, x, y));

export const SLIDE_PX = 10; // a finger that moves further than this is stroking, not tapping
export const METER_FULL = 60; // hand travel over one ticklish zone, in percent of the frame width, that sets it off
const METER_DECAY = 10; // per second (percent of the frame width): stop stroking and the meter drains
const COOLDOWN_MS = 2600; // after a reaction, roughly one clip long, before the next can build up

export type StrokeEvent = { type: "react"; action: PlayerAction } | { type: "nudge"; action: PlayerAction; level: number };

/**
 * Feed it the hand's position (frame percent) as it moves; it reports when ticklish spots have been stroked enough
 * to react ("react", with the spot under the hand), and when the meter passes halfway ("nudge", for a haptic tick).
 * All ticklish spots share one meter: scrubbing across the belly crosses ribs, stomach and ribs again, and that is
 * one tickle, not three.
 */
export class TickleMeter {
  private meter = 0;
  private last: { x: number; y: number; t: number } | null = null;
  private quietUntil = 0;
  private actions: PlayerAction[];
  private aspect: number;

  /** `aspect` = frame height / width, so up-down and side-to-side strokes count the same on screen. */
  constructor(actions: PlayerAction[], aspect = 1) {
    this.actions = actions;
    this.aspect = aspect;
  }

  reset() {
    this.last = null;
  }

  move(x: number, y: number, t: number): StrokeEvent | null {
    const prev = this.last;
    this.last = { x, y, t };
    if (!prev) return null;
    const dt = Math.max(0, (t - prev.t) / 1000);
    this.meter = Math.max(0, this.meter - METER_DECAY * dt);
    if (t < this.quietUntil) return null;
    // A stroke segment counts if it starts or ends on a ticklish spot, so scrubbing across a narrow spot (the ribs
    // are only a few percent wide) builds up even though part of the hand's path is just outside it.
    const here = zoneAt(this.actions, x, y);
    const ticklish = (a?: PlayerAction) => !!a && !a.locked && zoneKind(a.id) === "ticklish";
    const action = ticklish(here) ? here! : ticklish(zoneAt(this.actions, prev.x, prev.y)) ? zoneAt(this.actions, prev.x, prev.y)! : null;
    if (!action) return null;
    const before = this.meter;
    this.meter += Math.hypot(x - prev.x, (y - prev.y) * this.aspect);
    if (this.meter >= METER_FULL) {
      this.meter = 0;
      this.quietUntil = t + COOLDOWN_MS;
      return { type: "react", action };
    }
    return before < METER_FULL / 2 && this.meter >= METER_FULL / 2 ? { type: "nudge", action, level: this.meter / METER_FULL } : null;
  }

  /** How full the meter is, 0..1. */
  level(): number {
    return this.meter / METER_FULL;
  }
}
