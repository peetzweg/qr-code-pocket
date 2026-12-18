import { animate, motion, useMotionValue, useReducedMotion, useTransform, type MotionValue } from "motion/react";
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";

export interface PagerSection<T extends string = string> {
  id: T;
  tabLabel: string;
  title: string;
  subtitle: string;
  content: ReactNode;
}

const SPRING = { type: "spring", stiffness: 380, damping: 36, mass: 0.9 } as const;
const SLOP = 8;
const SNAP_DIST = 0.28;
const SNAP_VEL = 0.85; // pages per second (~335 px/s on a 393px phone)

interface TabRect {
  left: number;
  width: number;
}

function interpRect(p: number, rects: TabRect[]): TabRect {
  if (!rects.length) return { left: 0, width: 0 };
  const c = Math.max(0, Math.min(rects.length - 1, p));
  const i = Math.floor(c);
  const j = Math.min(rects.length - 1, Math.ceil(c));
  const t = c - i;
  return {
    left: rects[i].left + (rects[j].left - rects[i].left) * t,
    width: rects[i].width + (rects[j].width - rects[i].width) * t,
  };
}

function ParallaxItem({ index, progress, travel, active, className = "", children }: {
  index: number;
  progress: MotionValue<number>;
  travel: number;
  active: boolean;
  className?: string;
  children: ReactNode;
}) {
  const x = useTransform(progress, (p) => (index - p) * travel);
  const opacity = useTransform(progress, (p) => Math.max(0, 1 - Math.abs(index - p) * 2.2));
  return (
    <motion.span className={`stack-item${active ? " active" : ""} ${className}`} style={{ x, opacity }} aria-hidden={!active}>
      {children}
    </motion.span>
  );
}

/**
 * Physically based horizontal section pager:
 * - Tracks your finger 1:1 with rubber-band resistance at the edges.
 * - Snaps cleanly to the adjacent section using distance + release velocity (never loose scrolling).
 * - Links the heading, subtitle, and tab underline indicator directly to the same progress MotionValue.
 * - Yields immediately to vertical scrolling, open-ticket swipes, and held card reordering.
 */
export function SectionPager<T extends string>({
  masthead,
  sections,
  active,
  disabled,
  onChange,
}: {
  masthead: ReactNode;
  sections: PagerSection<T>[];
  active: T;
  disabled: boolean;
  onChange: (id: T) => void;
}) {
  const reduce = useReducedMotion();
  const mainRef = useRef<HTMLElement>(null);
  const pagerRef = useRef<HTMLDivElement>(null);
  const tabsRef = useRef<HTMLElement>(null);
  const btnRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const [rects, setRects] = useState<TabRect[]>([]);

  const count = sections.length;
  const activeIndex = Math.max(0, sections.findIndex((s) => s.id === active));
  const progress = useMotionValue(activeIndex);
  const animRef = useRef<ReturnType<typeof animate> | undefined>(undefined);
  const targetRef = useRef<number>(activeIndex);
  const prevCount = useRef(count);
  const prevIndex = useRef(activeIndex);
  const swallowClick = useRef(false);

  const trackX = useTransform(progress, (p) => `${count ? -(p * 100) / count : 0}%`);
  const indicatorX = useTransform(progress, (p) => interpRect(p, rects).left);
  const indicatorW = useTransform(progress, (p) => interpRect(p, rects).width);

  const setSwiping = useCallback((on: boolean) => {
    pagerRef.current?.classList.toggle("is-swiping", on);
  }, []);

  const snapTo = useCallback(
    (target: number, velocity = 0) => {
      const idx = Math.max(0, Math.min(sections.length - 1, target));
      targetRef.current = idx;
      animRef.current?.stop();
      if (reduce) {
        progress.set(idx);
        setSwiping(false);
        return;
      }
      setSwiping(true);
      animRef.current = animate(progress, idx, {
        ...SPRING,
        velocity,
        onComplete: () => {
          setSwiping(false);
        },
      });
    },
    [progress, reduce, sections.length, setSwiping],
  );

  // Sync MotionValue when `active` changes from outside (import, restore) or tab count changes.
  useEffect(() => {
    const countChanged = prevCount.current !== count;
    const indexChanged = prevIndex.current !== activeIndex;
    prevCount.current = count;
    prevIndex.current = activeIndex;
    if (countChanged && Math.abs(progress.get() - activeIndex) > 0.01) {
      targetRef.current = activeIndex;
      progress.set(activeIndex);
      setSwiping(false);
    } else if (indexChanged && targetRef.current !== activeIndex) {
      snapTo(activeIndex);
    }
  }, [activeIndex, count, progress, snapTo, setSwiping]);

  // Measure tab button positions for the sliding underline indicator.
  const tabKey = sections.map((s) => `${s.id}:${s.tabLabel}`).join("|");
  useLayoutEffect(() => {
    const nav = tabsRef.current;
    if (!nav || count <= 1) return setRects([]);
    const measure = () => {
      const next = sections.map((_, i) => {
        const b = btnRefs.current[i];
        return b ? { left: b.offsetLeft, width: b.offsetWidth } : { left: 0, width: 0 };
      });
      setRects((prev) => (prev.length === next.length && prev.every((r, i) => r.left === next[i].left && r.width === next[i].width) ? prev : next));
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(nav);
    return () => ro.disconnect();
  }, [count, tabKey]); // eslint-disable-line react-hooks/exhaustive-deps

  // Horizontal swipe gesture on `.main` (touch + mouse).
  const latest = useRef({ activeIndex, sections, disabled, onChange, snapTo });
  latest.current = { activeIndex, sections, disabled, onChange, snapTo };

  useEffect(() => {
    const main = mainRef.current;
    if (!main) return;
    let start: { x: number; y: number; startP: number; baseIdx: number; w: number; axis?: "x" | "y"; samples: { dx: number; t: number }[] } | undefined;

    const blocked = (t: EventTarget | null) =>
      !(t instanceof HTMLElement) || !!t.closest("input, textarea, select, [data-no-drag], .tabs, .masthead, .slide-track");

    const begin = (x: number, y: number, target: EventTarget | null) => {
      const { disabled, sections, activeIndex } = latest.current;
      if (disabled || sections.length <= 1 || blocked(target)) return;
      animRef.current?.stop();
      swallowClick.current = false;
      const w = pagerRef.current?.clientWidth || main.clientWidth || innerWidth;
      start = { x, y, startP: progress.get(), baseIdx: activeIndex, w, samples: [{ dx: 0, t: performance.now() }] };
    };

    const move = (x: number, y: number, e: Event) => {
      if (!start) return;
      // Yield if an inner handler (like long-press card drag) already claimed the event.
      if (e.defaultPrevented) {
        start = undefined;
        return;
      }
      const dx = x - start.x;
      const dy = y - start.y;
      if (!start.axis) {
        if (Math.hypot(dx, dy) < SLOP) return;
        start.axis = Math.abs(dx) > Math.abs(dy) ? "x" : "y";
        if (start.axis === "y") {
          start = undefined;
          return;
        }
        setSwiping(true);
        swallowClick.current = true;
      }
      if (e.cancelable) e.preventDefault();
      const maxIdx = latest.current.sections.length - 1;
      const raw = start.startP - dx / start.w;
      const p = raw < 0 ? raw * 0.25 : raw > maxIdx ? maxIdx + (raw - maxIdx) * 0.25 : raw;
      progress.set(p);
      const now = performance.now();
      start.samples.push({ dx, t: now });
      while (start.samples.length > 2 && now - start.samples[0].t > 100) start.samples.shift();
    };

    const end = () => {
      if (!start) return;
      const s = start;
      start = undefined;
      if (s.axis !== "x") return;
      const { sections, onChange, snapTo } = latest.current;
      const maxIdx = sections.length - 1;
      const last = s.samples[s.samples.length - 1];
      const first = s.samples[0];
      const dt = Math.max(16, performance.now() - first.t) / 1000;
      const vx = -((last.dx - first.dx) / s.w) / dt; // positive = advancing rightwards
      const frac = -last.dx / s.w;

      // Move at most one adjacent section per swipe so every gesture snaps intentionally.
      let target = s.baseIdx;
      if (vx > SNAP_VEL || frac > SNAP_DIST) target = Math.min(maxIdx, s.baseIdx + 1);
      else if (vx < -SNAP_VEL || frac < -SNAP_DIST) target = Math.max(0, s.baseIdx - 1);

      if (target !== s.baseIdx) {
        onChange(sections[target].id);
        navigator.vibrate?.(6);
      }
      snapTo(target, vx);
    };

    const onTouchStart = (e: TouchEvent) => {
      if (e.touches.length !== 1) return void (start = undefined);
      begin(e.touches[0].clientX, e.touches[0].clientY, e.target);
    };
    const onTouchMove = (e: TouchEvent) => move(e.touches[0].clientX, e.touches[0].clientY, e);
    const onPointerDown = (e: PointerEvent) => {
      if (e.pointerType !== "mouse" || e.button !== 0) return;
      begin(e.clientX, e.clientY, e.target);
      const mm = (ev: PointerEvent) => move(ev.clientX, ev.clientY, ev);
      const up = () => {
        end();
        removeEventListener("pointermove", mm);
        removeEventListener("pointerup", up);
        removeEventListener("pointercancel", up);
      };
      addEventListener("pointermove", mm);
      addEventListener("pointerup", up);
      addEventListener("pointercancel", up);
    };
    const onClickCapture = (e: MouseEvent) => {
      if (!swallowClick.current) return;
      swallowClick.current = false;
      e.stopPropagation();
      e.preventDefault();
    };

    main.addEventListener("touchstart", onTouchStart, { passive: true });
    main.addEventListener("touchmove", onTouchMove, { passive: false });
    main.addEventListener("touchend", end);
    main.addEventListener("touchcancel", end);
    main.addEventListener("pointerdown", onPointerDown);
    main.addEventListener("click", onClickCapture, true);
    return () => {
      main.removeEventListener("touchstart", onTouchStart);
      main.removeEventListener("touchmove", onTouchMove);
      main.removeEventListener("touchend", end);
      main.removeEventListener("touchcancel", end);
      main.removeEventListener("pointerdown", onPointerDown);
      main.removeEventListener("click", onClickCapture, true);
    };
  }, [progress, setSwiping]);

  const selectTab = (i: number) => {
    const id = sections[i].id;
    if (i === activeIndex) {
      snapTo(i);
      return;
    }
    onChange(id);
    snapTo(i);
  };

  return (
    <main className="main" ref={mainRef}>
      <header className="header">
        {masthead}
        <h1 className="title serif stack-box">
          {sections.map((s, i) => (
            <ParallaxItem key={s.id} index={i} progress={progress} travel={44} active={i === activeIndex}>
              {s.title}
            </ParallaxItem>
          ))}
        </h1>
        <p className="subtitle stack-box">
          {sections.map((s, i) => (
            <ParallaxItem key={s.id} index={i} progress={progress} travel={18} active={i === activeIndex}>
              {s.subtitle}
            </ParallaxItem>
          ))}
        </p>
        {count > 1 && (
          <nav className="tabs" ref={tabsRef} role="tablist">
            {sections.map((s, i) => (
              <button
                key={s.id}
                ref={(el) => { btnRefs.current[i] = el; }}
                role="tab"
                aria-selected={i === activeIndex}
                className={i === activeIndex ? "on" : ""}
                onClick={() => selectTab(i)}
              >
                {s.tabLabel}
              </button>
            ))}
            {rects.length === count && (
              <motion.span className="tab-indicator" aria-hidden style={{ x: indicatorX, width: indicatorW }} />
            )}
          </nav>
        )}
      </header>

      <div className={`pager${disabled ? " locked" : ""}`} ref={pagerRef}>
        <motion.div
          className="pager-track"
          style={{ width: `${Math.max(1, count) * 100}%`, x: count > 1 ? trackX : 0 }}
        >
          {sections.map((s, i) => (
            <div
              key={s.id}
              className={`pager-pane${i === activeIndex ? " active" : " inactive"}`}
              style={{ flex: `0 0 ${100 / Math.max(1, count)}%` }}
              aria-hidden={i !== activeIndex}
            >
              {s.content}
            </div>
          ))}
        </motion.div>
      </div>
    </main>
  );
}
