import { useEffect, useRef, useState } from "react";
import { SlideArrow } from "./icons";

const THUMB = 48;
const PAD = 0;
const COMPLETE_AT = 0.96;
const RELEASE_AT = 0.9;

/**
 * Interactive slide-to-confirm control (after iPhone's slide to unlock), in the wallet's two
 * colours: drag the thumb all the way from left to right to trigger `onComplete`. A plain tap
 * nudges the thumb slightly instead of firing.
 */
export function SlideToUse({ label, doneLabel, disabled = false, onComplete }: {
  label: string;
  doneLabel: string;
  disabled?: boolean;
  onComplete: () => void;
}) {
  const track = useRef<HTMLDivElement>(null);
  const [x, setX] = useState(0);
  const [maxX, setMaxX] = useState(0);
  const [dragging, setDragging] = useState(false);
  const [hinting, setHinting] = useState(false);
  const doneRef = useRef(false);
  const xRef = useRef(0);
  const nudgeTimer = useRef<number | undefined>(undefined);
  const drag = useRef<{ id: number; startX: number; moved: boolean } | undefined>(undefined);

  const setThumb = (next: number) => {
    xRef.current = next;
    setX(next);
  };

  useEffect(() => {
    const el = track.current;
    if (!el) return;
    const measure = () => setMaxX(Math.max(0, el.clientWidth - THUMB - PAD * 2 - 2)); // 2px border
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Reset when re-enabled (e.g., switching to another ticket or after stamping clears).
  useEffect(() => {
    if (!disabled) {
      doneRef.current = false;
      setThumb(0);
      setDragging(false);
    }
    return () => clearTimeout(nudgeTimer.current);
  }, [disabled]);

  const progress = maxX > 0 ? Math.min(1, Math.max(0, x / maxX)) : 0;

  const complete = () => {
    if (doneRef.current) return;
    doneRef.current = true;
    clearTimeout(nudgeTimer.current);
    setDragging(false);
    setThumb(maxX);
    navigator.vibrate?.(15);
    onComplete();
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

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (disabled || doneRef.current) return;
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
    if (maxX > 0 && next / maxX >= COMPLETE_AT) {
      drag.current = undefined;
      complete();
    }
  };

  const finish = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    e.stopPropagation();
    drag.current = undefined;
    if (doneRef.current) return;
    setDragging(false);
    if (maxX > 0 && xRef.current / maxX >= RELEASE_AT) complete();
    else if (!d.moved) nudge();
    else setThumb(0);
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (disabled || doneRef.current) return;
    if (e.key === "ArrowRight" || e.key === "End") {
      e.preventDefault();
      complete();
    }
  };

  const fillW = disabled ? "100%" : `${THUMB + PAD + x}px`;
  const thumbX = disabled ? maxX : x;

  return (
    <div
      ref={track}
      className={`slide-track${dragging ? " dragging" : ""}${disabled ? " done" : ""}${hinting ? " hinting" : ""}`}
      role="slider"
      tabIndex={disabled ? -1 : 0}
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={disabled ? 100 : Math.round(progress * 100)}
      aria-disabled={disabled}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={finish}
      onPointerCancel={finish}
      onKeyDown={onKeyDown}
    >
      <div className="slide-fill" style={{ width: fillW }} aria-hidden />
      <span className="slide-label" style={{ opacity: disabled ? 0 : Math.max(0, 1 - progress * 2.5) }}>
        {label}
      </span>
      <span className="slide-label done-label" style={{ opacity: disabled ? 1 : 0 }}>
        {doneLabel}
      </span>
      <div className="slide-thumb" style={{ transform: `translateX(${thumbX}px)` }} aria-hidden>
        <SlideArrow size={18} />
      </div>
    </div>
  );
}
