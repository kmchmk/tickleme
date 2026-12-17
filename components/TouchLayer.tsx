"use client";

import { useEffect, useRef, useState } from "react";
import { SkinWarp } from "@/lib/skin-warp";
import { SLIDE_PX, TickleMeter, zoneAt, zoneKind } from "@/lib/stroke";
import type { PlayerAction, PlayerManifest, Region } from "@/lib/types";
import Hand, { HAND_TIP } from "./Hand";

type Ripple = { id: number; x: number; y: number; label?: string };

const regionPath = (region: Region | Region[]) =>
  [region]
    .flat()
    .map((r) => (r.shape === "rect" ? `M${r.x},${r.y}h${r.w}v${r.h}h${-r.w}z` : `M${r.points.map((p) => p.join(",")).join("L")}z`))
    .join("");

/** Centre of a zone in frame percent (area-weighted over its rectangles). */
const regionCenter = (region: Region | Region[]): [number, number] => {
  let sx = 0,
    sy = 0,
    sa = 0;
  for (const r of [region].flat()) {
    if (r.shape !== "rect") continue;
    sx += (r.x + r.w / 2) * r.w * r.h;
    sy += (r.y + r.h / 2) * r.w * r.h;
    sa += r.w * r.h;
  }
  return sa ? [sx / sa, sy / sa] : [50, 50];
};

/** "Kick (left leg)" -> "Kick" */
const shortLabel = (label: string) => label.replace(/\s*\(.*\)\s*$/, "");

const TOUCH_LIFT = 52; // px: on a touchscreen the hand touches this far above the finger, so the finger doesn't hide it
const MAX_DRAG_PX = 7; // how far the skin is pulled along with the hand, at most

const vibrate = (ms: number) => {
  try {
    navigator.vibrate?.(ms);
  } catch {
    /* not allowed here (iPhone, desktop): no haptics */
  }
};

interface Stroke {
  pointer: number;
  x0: number; // where the finger went down (client px)
  y0: number;
  lift: number; // TOUCH_LIFT for touch, 0 for a mouse or pen
  stroking: boolean;
  lastX: number; // last contact point (client px)
  lastY: number;
}

/**
 * The touchable areas over the avatar: an exact, gap-free partition of the body (one zone per area), a ripple where
 * the finger landed, and — while "Show touch spots" is on — dashed outlines and padlocks on the paid areas.
 *
 * A TAP plays that spot's clip. A SLIDE strokes instead: a hand follows the finger, the skin under it gives a little
 * (lib/skin-warp.ts), and stroking a ticklish spot long enough sets off its clip (lib/stroke.ts). The chest and groin
 * zones never deform or react to stroking.
 */
export default function TouchLayer({
  manifest,
  showHints,
  onPlay,
  onLocked,
  surface,
}: {
  manifest: PlayerManifest;
  showHints: boolean;
  onPlay: (action: PlayerAction) => void;
  onLocked: (action: PlayerAction) => void;
  /** What is on screen right now, for the skin under the hand. */
  surface?: () => HTMLVideoElement | HTMLImageElement | null;
}) {
  const [ripples, setRipples] = useState<Ripple[]>([]);
  const rippleId = useRef(0);
  const svg = useRef<SVGSVGElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const hand = useRef<HTMLDivElement>(null);
  const warp = useRef<SkinWarp | null>(null);
  const meter = useRef(new TickleMeter(manifest.actions, 1 / (manifest.aspectRatio || 0.667)));
  const stroke = useRef<Stroke | null>(null);
  // Skin spring state: where the hand is (0..1), how far the skin is pulled and pressed, and the pull it springs to.
  const skin = useRef({ x: 0.5, y: 0.5, dragX: 0, dragY: 0, toX: 0, toY: 0, press: 0, tilt: 0 });
  const frameReq = useRef(0);
  const latest = useRef({ onPlay, surface });
  latest.current = { onPlay, surface };
  const latestActions = useRef(manifest.actions);
  latestActions.current = manifest.actions;

  const addRipple = (x: number, y: number, label?: string) => {
    const ripple = { id: ++rippleId.current, x, y, label };
    setRipples((r) => [...r.slice(-4), ripple]);
    setTimeout(() => setRipples((r) => r.filter((p) => p.id !== ripple.id)), 900);
  };

  // A new outfit: new zones for the meter, and a new mask for where the skin may move.
  useEffect(() => {
    meter.current = new TickleMeter(manifest.actions, 1 / (manifest.aspectRatio || 0.667));
    warp.current?.setMask(manifest.actions.filter((a) => zoneKind(a.id) !== "sensitive").map((a) => a.region));
  }, [manifest]);

  useEffect(() => {
    const c = canvas.current;
    if (!c) return;
    const setup = () => {
      const w = SkinWarp.create(c);
      warp.current = w;
      w?.setMask(latestActions.current.filter((a) => zoneKind(a.id) !== "sensitive").map((a) => a.region));
    };
    setup();
    // The system can drop a WebGL context (backgrounded tab, GPU reset); set the skin up again when it comes back.
    const lost = (e: Event) => {
      e.preventDefault();
      warp.current = null;
    };
    c.addEventListener("webglcontextlost", lost);
    c.addEventListener("webglcontextrestored", setup);
    return () => {
      cancelAnimationFrame(frameReq.current);
      c.removeEventListener("webglcontextlost", lost);
      c.removeEventListener("webglcontextrestored", setup);
      warp.current?.dispose();
      warp.current = null;
    };
  }, []);

  /** Animates the skin (and keeps redrawing the live video under the hand) until it has settled after the stroke. */
  const animate = () => {
    cancelAnimationFrame(frameReq.current);
    const step = () => {
      const k = skin.current;
      const active = !!stroke.current?.stroking;
      k.press += ((active ? 1 : 0) - k.press) * (active ? 0.16 : 0.12);
      k.toX *= 0.86;
      k.toY *= 0.86;
      k.dragX += (k.toX - k.dragX) * 0.3;
      k.dragY += (k.toY - k.dragY) * 0.3;
      const box = svg.current?.getBoundingClientRect();
      const radius = Math.max(26, Math.min(70, (box?.width ?? 300) * 0.11));
      warp.current?.draw(latest.current.surface?.() ?? null, { x: k.x, y: k.y, dragX: k.dragX, dragY: k.dragY, press: k.press }, radius);
      if (active || k.press > 0.01 || Math.abs(k.dragX) + Math.abs(k.dragY) > 0.0005) frameReq.current = requestAnimationFrame(step);
      else warp.current?.clear();
    };
    frameReq.current = requestAnimationFrame(step);
  };

  /** Puts the hand's fingertips on the contact point, tilted a little with the movement. */
  const placeHand = (cx: number, cy: number, box: DOMRect, dx: number) => {
    const el = hand.current;
    if (!el) return;
    const k = skin.current;
    k.tilt += (Math.max(-14, Math.min(14, dx * 1.5)) - k.tilt) * 0.25;
    const w = el.offsetWidth;
    const h = el.offsetHeight;
    el.style.transform = `translate(${cx - box.left - w * HAND_TIP.x}px, ${cy - box.top - h * HAND_TIP.y}px) rotate(${-12 + k.tilt}deg)`;
    el.style.transformOrigin = `${HAND_TIP.x * 100}% ${HAND_TIP.y * 100}%`;
  };

  const onDown = (e: React.PointerEvent<SVGSVGElement>) => {
    if (e.pointerType === "mouse" && e.button !== 0) return;
    if (stroke.current) return; // one finger at a time
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      /* fine without capture */
    }
    const lift = e.pointerType === "touch" ? TOUCH_LIFT : 0;
    stroke.current = { pointer: e.pointerId, x0: e.clientX, y0: e.clientY, lift, stroking: false, lastX: e.clientX, lastY: e.clientY - lift };
  };

  const onMove = (e: React.PointerEvent<SVGSVGElement>) => {
    const s = stroke.current;
    if (!s || s.pointer !== e.pointerId) return;
    const box = e.currentTarget.getBoundingClientRect();
    if (!s.stroking) {
      if (Math.hypot(e.clientX - s.x0, e.clientY - s.y0) < SLIDE_PX) return;
      s.stroking = true; // a slide: from here on this is a stroke, not a tap
      meter.current.reset();
      hand.current?.classList.add("stroke-hand--on");
      animate();
    }
    // The contact point: above the finger on touchscreens, kept inside the frame.
    const cx = Math.max(box.left, Math.min(box.right, e.clientX));
    const cy = Math.max(box.top, Math.min(box.bottom, e.clientY - s.lift));
    const dx = cx - s.lastX;
    const dy = cy - s.lastY;
    s.lastX = cx;
    s.lastY = cy;
    const px = ((cx - box.left) / box.width) * 100;
    const py = ((cy - box.top) / box.height) * 100;

    const k = skin.current;
    k.x = px / 100;
    k.y = py / 100;
    const pull = (v: number, size: number) => Math.max(-MAX_DRAG_PX, Math.min(MAX_DRAG_PX, v * 0.6)) / size;
    k.toX = pull(dx, box.width);
    k.toY = pull(dy, box.height);
    placeHand(cx, cy, box, dx);

    const zone = zoneAt(manifest.actions, px, py);
    hand.current?.classList.toggle("stroke-hand--tickle", !!zone && zoneKind(zone.id) === "ticklish");
    const ev = meter.current.move(px, py, e.timeStamp || performance.now());
    if (ev?.type === "nudge") vibrate(6);
    if (ev?.type === "react") {
      vibrate(18);
      addRipple(px, py, shortLabel(ev.action.label));
      latest.current.onPlay(ev.action);
    }
  };

  const endStroke = () => {
    stroke.current = null;
    hand.current?.classList.remove("stroke-hand--on", "stroke-hand--tickle");
    meter.current.reset();
  };

  const onUp = (e: React.PointerEvent<SVGSVGElement>) => {
    const s = stroke.current;
    if (!s || s.pointer !== e.pointerId) return;
    const wasStroke = s.stroking;
    endStroke();
    if (wasStroke) return; // the skin springs back on its own
    // A tap: the spot under the finger plays its clip (or asks to unlock it).
    const box = e.currentTarget.getBoundingClientRect();
    const x = ((e.clientX - box.left) / box.width) * 100;
    const y = ((e.clientY - box.top) / box.height) * 100;
    const id = (document.elementFromPoint(e.clientX, e.clientY) as Element | null)?.closest("[data-action]")?.getAttribute("data-action");
    const action = manifest.actions.find((a) => a.id === id) ?? zoneAt(manifest.actions, x, y);
    addRipple(x, y, action && !action.locked ? shortLabel(action.label) : undefined);
    if (!action) return;
    if (action.locked) onLocked(action);
    else onPlay(action);
  };

  return (
    <>
      <canvas ref={canvas} className="skin-warp" aria-hidden />
      <svg
        ref={svg}
        viewBox="0 0 100 100"
        preserveAspectRatio="none"
        className="player-hits"
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerCancel={endStroke}
        onLostPointerCapture={() => stroke.current?.stroking && endStroke()}
        role="group"
        aria-label={`Touch ${manifest.name}. Tap a spot for a reaction, or slide to tickle.`}
      >
        {manifest.actions.map((a) => (
          <path key={a.id} data-action={a.id} d={regionPath(a.region)} className="hit" shapeRendering="crispEdges">
            <title>{a.label}</title>
          </path>
        ))}
        {showHints &&
          manifest.actions.map((a) => (
            <path key={`o-${a.id}`} d={a.outline} className={`hit-outline ${a.locked ? "hit-outline--locked" : ""}`} vectorEffect="non-scaling-stroke" />
          ))}
      </svg>

      {/* Padlocks only show while "Show touch spots" is on; before that a locked spot looks like any other. */}
      {showHints && (
        <div className="hint-dots" aria-hidden>
          {manifest.actions
            .filter((a) => a.locked)
            .map((a) => {
              const [x, y] = regionCenter(a.region);
              return (
                <span key={a.id} className="lock-dot" style={{ left: `${x}%`, top: `${y}%` }}>
                  <svg viewBox="0 0 24 24">
                    <rect x="5" y="11" width="14" height="9" rx="2" />
                    <path d="M8 11V8a4 4 0 0 1 8 0v3" />
                  </svg>
                </span>
              );
            })}
        </div>
      )}

      <Hand handRef={hand} />

      <div className="ripples" aria-hidden>
        {ripples.map((r) => (
          <span key={r.id} className="ripple" style={{ left: `${r.x}%`, top: `${r.y}%` }}>
            {r.label && <span className="ripple-label">{r.label}!</span>}
          </span>
        ))}
      </div>
    </>
  );
}
