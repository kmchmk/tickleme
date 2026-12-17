import { test } from "node:test";
import assert from "node:assert/strict";
import { TickleMeter, METER_FULL, zoneAt, zoneKind } from "../lib/stroke.ts";
import type { PlayerAction } from "../lib/types.ts";

const act = (id: string, x: number, y: number, w: number, h: number, locked?: "taps"): PlayerAction => ({
  id,
  label: id,
  key: id,
  outline: "",
  region: { shape: "rect", x, y, w, h },
  ...(locked ? { locked } : {}),
});

const RIBS = act("14-right-ribs", 30, 40, 20, 10);
const CHEEK = act("02-right-cheek", 40, 10, 10, 5);
const BREAST = act("23-right-breast", 30, 30, 20, 8, "taps");
const ACTIONS = [RIBS, CHEEK, BREAST];

test("zone kinds come from the zone name", () => {
  assert.equal(zoneKind("14-right-ribs"), "ticklish");
  assert.equal(zoneKind("11-right-underarm"), "ticklish");
  assert.equal(zoneKind("21-right-foot"), "ticklish");
  assert.equal(zoneKind("16-stomach"), "ticklish");
  assert.equal(zoneKind("01-forehead"), "gentle");
  assert.equal(zoneKind("02-right-cheek"), "gentle");
  assert.equal(zoneKind("23-right-breast"), "sensitive");
  assert.equal(zoneKind("25-bikini-bottom"), "sensitive");
});

test("zoneAt finds the zone under the hand, and nothing off the body", () => {
  assert.equal(zoneAt(ACTIONS, 35, 45)?.id, RIBS.id);
  assert.equal(zoneAt(ACTIONS, 45, 12)?.id, CHEEK.id);
  assert.equal(zoneAt(ACTIONS, 5, 95), undefined);
});

/** Strokes back and forth across the ribs zone; returns the events seen. */
function strokeRibs(m: TickleMeter, passes: number, t0 = 0) {
  const events = [];
  let t = t0;
  for (let p = 0; p < passes; p++) {
    for (let i = 0; i <= 10; i++) {
      const x = p % 2 ? 48 - i * 1.6 : 32 + i * 1.6;
      const e = m.move(x, 45, (t += 16));
      if (e) events.push(e);
    }
  }
  return { events, t };
}

test("stroking a ticklish zone builds up and sets off its reaction once", () => {
  const m = new TickleMeter(ACTIONS);
  const { events } = strokeRibs(m, Math.ceil(METER_FULL / 16) + 1);
  const reacts = events.filter((e) => e.type === "react");
  assert.equal(reacts.length, 1);
  assert.equal(reacts[0].action.id, RIBS.id);
  assert.ok(events.some((e) => e.type === "nudge"), "a halfway nudge comes first");
});

test("after a reaction there is a cooldown before the next", () => {
  const m = new TickleMeter(ACTIONS);
  const first = strokeRibs(m, 6);
  assert.equal(first.events.filter((e) => e.type === "react").length, 1);
  const soon = strokeRibs(m, 6, first.t);
  assert.equal(soon.events.filter((e) => e.type === "react").length, 0, "no second reaction within the cooldown");
  const later = strokeRibs(m, 6, soon.t + 3000);
  assert.equal(later.events.filter((e) => e.type === "react").length, 1);
});

test("gentle and sensitive zones never react, however long they are stroked", () => {
  const m = new TickleMeter(ACTIONS);
  let t = 0;
  for (let i = 0; i < 400; i++) {
    assert.equal(m.move(40 + (i % 2) * 8, 33, (t += 16)), null); // breast (sensitive, locked)
    assert.equal(m.move(41 + (i % 2) * 8, 12, (t += 16)), null); // cheek (gentle)
  }
});

test("the meter drains when stroking stops", () => {
  const m = new TickleMeter(ACTIONS);
  strokeRibs(m, 2);
  const before = m.level();
  assert.ok(before > 0.2);
  m.move(35, 45, 10_000); // much later, no movement
  assert.ok(m.level() < before);
});

test("scrubbing across a narrow ticklish zone (half the path outside it) still builds up", () => {
  const narrow = act("15-left-ribs", 50, 40, 4, 12); // 4% wide, like the real ribs zones
  const m = new TickleMeter([narrow], 1.5);
  let t = 0;
  let reacted = false;
  for (let pass = 0; pass < 40 && !reacted; pass++) {
    for (let i = 0; i <= 6; i++) {
      const x = pass % 2 ? 57 - i * 1.5 : 48 + i * 1.5; // from 48% to 57%: overshoots the zone on both sides
      if (m.move(x, 46, (t += 16))?.type === "react") reacted = true;
    }
  }
  assert.ok(reacted);
});

test("up-down strokes count as much on screen as side-to-side ones (aspect ratio)", () => {
  const tall = new TickleMeter(ACTIONS, 1.5);
  tall.move(35, 42, 0);
  tall.move(35, 46, 16); // 4% of the height = 6% of the width on a 2:3 frame
  assert.ok(Math.abs(tall.level() * METER_FULL - 6) < 0.5);
});

test("ticklish spots share one meter: scrubbing across ribs and stomach counts as one tickle", () => {
  const stomach = act("16-stomach", 50, 40, 10, 10);
  const m = new TickleMeter([RIBS, stomach]);
  let t = 0;
  const seen = [];
  for (let pass = 0; pass < 8; pass++) {
    for (let i = 0; i <= 10; i++) {
      const x = pass % 2 ? 58 - i * 2.6 : 32 + i * 2.6; // 32% -> 58%: ribs then stomach
      const e = m.move(x, 45, (t += 16));
      if (e?.type === "react") seen.push(e.action.id);
    }
  }
  assert.equal(seen.length, 1);
});
