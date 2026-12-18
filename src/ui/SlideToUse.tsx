import { useEffect, useRef, useState } from "react";
import { SlideArrow, SlideCheck } from "./icons";

const THUMB = 48;
const RELEASE_AT = 0.9;

/**
 * Interactive slide-to-confirm control (after iPhone's slide to unlock), in the wallet's two
 * colours:
 * - Drag the thumb to the right edge to enter the confirm zone (haptic + checkmark cue).
 * - Reaching the end alone does NOT confirm — lift your finger/pointer while armed to commit.
 * - Dragging back out cancels before release; a plain tap nudges the thumb gently.
 * - A dual-layer clipped label keeps the text cleanly readable & inverted inside the solid fill bar.
 */
export function SlideToUse({ label, doneLabel, disabled = false, onComplete }: {
  label: string;
  doneLabel: string;
  disabled?: boolean;
  onComplete: () => void;
}) {
  const track = useRef<HTMLDivElement>(null);
  const [x, setX] = useState(0);
  const [trackW, setTrackW] = useState(0);
  const [maxX, setMaxX] = useState(0);
  const [dragging, setDragging] = useState(false);
  const [hinting, setHinting] = useState(false);
  const [armed, setArmed] = useState(false);
  const [done, setDone] = useState(false);
  const doneRef = useRef(false);
  const armedRef = useRef(false);
  const xRef = useRef(0);
  const nudgeTimer = useRef<number | undefined>(undefined);
  const drag = useRef<{ id: number; startX: number; moved: boolean } | undefined>(undefined);

  const locked = disabled || done;

  const setThumb = (next: number) => {
    xRef.current = next;
    setX(next);
  };

  useEffect(() => {
    const el = track.current;
    if (!el) return;
    const measure = () => {
      const w = el.clientWidth;
      setTrackW(w);
      setMaxX(Math.max(0, w - THUMB));
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Reset when re-enabled (e.g. if a caller un-disables it).
  useEffect(() => {
    if (!disabled) {
      doneRef.current = false;
      armedRef.current = false;
      setDone(false);
      setArmed(false);
      setThumb(0);
      setDragging(false);
    }
    return () => clearTimeout(nudgeTimer.current);
  }, [disabled]);

  const progress = maxX > 0 ? Math.min(1, Math.max(0, x / maxX)) : 0;

  const complete = () => {
    if (doneRef.current) return;
    doneRef.current = true;
    armedRef.current = false;
    clearTimeout(nudgeTimer.current);
    setDragging(false);
    setArmed(false);
    setDone(true);
    setThumb(maxX);
    navigator.vibrate?.([10, 28, 16]);
    onComplete();
  };

  const reset = () => {
    armedRef.current = false;
    setArmed(false);
    setDragging(false);
    setThumb(0);
  };

  const nudge = () => {
    clearTimeout(nudgeTimer.current);
    setHinting(true);
    setThumb(Math.min(12, maxX));
    nudgeTimer.current = window.setTimeout(() => {
      if (!doneRef.current && !drag.current) setThumb(0);
      setHinting(false);
    }, 180);
  };

  const updateArmed = (nextX: number) => {
    const nowArmed = maxX > 0 && nextX / maxX >= RELEASE_AT;
    if (nowArmed !== armedRef.current) {
      armedRef.current = nowArmed;
      setArmed(nowArmed);
      if (nowArmed) navigator.vibrate?.(12);
    }
  };

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (locked || doneRef.current) return;
    if (e.pointerType === "mouse" && e.button !== 0) return;
    e.stopPropagation();
    clearTimeout(nudgeTimer.current);
    const el = e.currentTarget;
    el.setPointerCapture?.(e.pointerId);
    drag.current = { id: e.pointerId, startX: e.clientX - xRef.current, moved: false };
    setHinting(false);
    setDragging(true);
  };

  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d || d.id !== e.pointerId || doneRef.current) return;
    e.stopPropagation();
    const next = Math.max(0, Math.min(maxX, e.clientX - d.startX));
    if (next > 4) d.moved = true;
    setThumb(next);
    // Do NOT confirm on move — only signal that the confirm zone was reached.
    updateArmed(next);
  };

  const onPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    e.stopPropagation();
    drag.current = undefined;
    if (doneRef.current) return;
    if (maxX > 0 && xRef.current / maxX >= RELEASE_AT) complete();
    else if (!d.moved) {
      setDragging(false);
      nudge();
    } else reset();
  };

  const onPointerCancel = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    e.stopPropagation();
    drag.current = undefined;
    if (!doneRef.current) reset();
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (locked || doneRef.current) return;
    if (e.key === "ArrowRight" || e.key === "End") {
      e.preventDefault();
      complete();
    }
  };

  const fillW = locked ? "100%" : `${THUMB + x}px`;
  const clipW = locked ? 0 : x;
  const thumbX = locked ? maxX : x;

  return (
    <div
      ref={track}
      className={`slide-track${dragging ? " dragging" : ""}${armed ? " armed" : ""}${locked ? " done" : ""}${hinting ? " hinting" : ""}`}
      role="slider"
      tabIndex={locked ? -1 : 0}
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={locked ? 100 : Math.round(progress * 100)}
      aria-disabled={locked}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerCancel}
      onKeyDown={onKeyDown}
    >
      {/* Base label (ink on paper) */}
      <span className="slide-label" style={{ opacity: locked ? 0 : 1 }}>
        {label}
      </span>
      {/* Expanding solid fill bar */}
      <div className="slide-fill" style={{ width: fillW }} aria-hidden />
      {/* Inverted label clipped cleanly to the filled track behind the thumb */}
      {!locked && (
        <div className="slide-fill-clip" style={{ width: `${clipW}px` }} aria-hidden>
          <span className="slide-label inverted" style={{ width: trackW || "100%" }}>
            {label}
          </span>
        </div>
      )}
      <span className="slide-label done-label" style={{ opacity: locked ? 1 : 0 }}>
        {doneLabel}
      </span>
      <div className="slide-thumb" style={{ transform: `translateX(${thumbX}px)` }} aria-hidden>
        {armed || locked ? <SlideCheck size={18} /> : <SlideArrow size={18} />}
      </div>
    </div>
  );
}
