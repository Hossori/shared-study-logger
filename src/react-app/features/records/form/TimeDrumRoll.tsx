/**
 * 平面の時刻ドラム。時 0–23 と 5 分刻みの分を、指の移動で選ぶ。
 * 操作中は位置を触らず、離したあとにループ補正と行への確定をする。
 */
import { useEffect, useLayoutEffect, useRef } from "react";
import { cn } from "@/lib/utils";
import {
  DRUM_HOURS,
  DRUM_ITEM_HEIGHT_PX,
  DRUM_LOOP_COPIES,
  DRUM_MINUTES,
  DRUM_VISIBLE_COUNT,
  drumLogicalIndexFromScroll,
  drumLoopScrollIndex,
  drumLoopShiftScrollTop,
  drumSnapScrollTop,
  drumValueIndex,
  nearestDrumMinute,
} from "./timeDrumRollUtils";

const DRUM_PAD_PX = ((DRUM_VISIBLE_COUNT - 1) / 2) * DRUM_ITEM_HEIGHT_PX;
const INERTIA_STOP_PX_PER_MS = 0.05;
const INERTIA_FRICTION = 0.952;
const INERTIA_MAX_PX_PER_MS = 2.6;
const VELOCITY_WINDOW_MS = 90;
const VELOCITY_PAUSE_MS = 80;

interface TimeDrumRollProps {
  idPrefix: string;
  hour: number;
  minute: number;
  onHourChange: (hour: number) => void;
  onMinuteChange: (minute: number) => void;
}

interface DrumColumnProps {
  label: string;
  idPrefix: string;
  values: readonly number[];
  value: number;
  scrollIndex: number;
  formatLabel: (value: number) => string;
  onSelect: (value: number) => void;
}

interface DragState {
  pointerId: number | null;
  startY: number;
  startScroll: number;
  lastY: number;
  lastT: number;
  samples: { t: number; y: number }[];
}

function DrumColumn({
  label,
  idPrefix,
  values,
  value,
  scrollIndex,
  formatLabel,
  onSelect,
}: DrumColumnProps) {
  const scrollerRef = useRef<HTMLDivElement>(null);
  const interactingRef = useRef(false);
  const touchActiveRef = useRef(false);
  const userScrollingRef = useRef(false);
  const draggedRef = useRef(false);
  const dragRef = useRef<DragState | null>(null);
  const inertiaFrameRef = useRef<number | null>(null);
  const programmaticRef = useRef(false);
  const placedRef = useRef(false);
  const windowCleanupRef = useRef<(() => void) | null>(null);
  const settleRef = useRef<() => void>(() => {});
  const moveDragRef = useRef<(clientY: number) => void>(() => {});
  const endDragRef = useRef<() => void>(() => {});
  const applyUserScrollRef = useRef<(next: number) => void>(() => {});

  const stopInertia = () => {
    if (inertiaFrameRef.current != null) {
      window.cancelAnimationFrame(inertiaFrameRef.current);
      inertiaFrameRef.current = null;
    }
  };

  const detachWindowListeners = () => {
    windowCleanupRef.current?.();
    windowCleanupRef.current = null;
  };

  useEffect(() => {
    return () => {
      stopInertia();
      detachWindowListeners();
    };
  }, []);

  const writeScrollTop = (next: number) => {
    const scroller = scrollerRef.current;
    if (!scroller) return;
    if (Math.abs(scroller.scrollTop - next) < 0.5) return;
    programmaticRef.current = true;
    scroller.scrollTop = next;
    window.requestAnimationFrame(() => {
      programmaticRef.current = false;
    });
  };

  const applyUserScroll = (next: number) => {
    const scroller = scrollerRef.current;
    if (!scroller) return;
    let top = next;
    const shifted = drumLoopShiftScrollTop(
      top,
      DRUM_ITEM_HEIGHT_PX,
      values.length,
    );
    if (shifted != null) {
      const drag = dragRef.current;
      if (drag) drag.startScroll += shifted - top;
      top = shifted;
    }
    scroller.scrollTop = top;
  };

  useLayoutEffect(() => {
    const scroller = scrollerRef.current;
    if (!scroller) return;
    if (!placedRef.current) {
      const target =
        drumLoopScrollIndex(scrollIndex, values.length) * DRUM_ITEM_HEIGHT_PX;
      let frames = 0;
      let frame = 0;
      const place = () => {
        const node = scrollerRef.current;
        if (!node) return;
        writeScrollTop(target);
        if (Math.abs(node.scrollTop - target) < 1) {
          placedRef.current = true;
          return;
        }
        frames += 1;
        if (frames < 30) frame = window.requestAnimationFrame(place);
      };
      place();
      const refocus = window.requestAnimationFrame(() => {
        place();
      });
      return () => {
        window.cancelAnimationFrame(frame);
        window.cancelAnimationFrame(refocus);
      };
    }
    if (userScrollingRef.current || interactingRef.current) return;
    const logical = drumLogicalIndexFromScroll(
      scroller.scrollTop,
      DRUM_ITEM_HEIGHT_PX,
      values.length,
    );
    if (logical === scrollIndex) return;
    writeScrollTop(
      drumLoopScrollIndex(scrollIndex, values.length) * DRUM_ITEM_HEIGHT_PX,
    );
  }, [scrollIndex, values.length]);

  const settle = () => {
    const scroller = scrollerRef.current;
    if (!scroller || interactingRef.current || touchActiveRef.current) return;
    stopInertia();
    let top = scroller.scrollTop;
    const shifted = drumLoopShiftScrollTop(
      top,
      DRUM_ITEM_HEIGHT_PX,
      values.length,
    );
    if (shifted != null) top = shifted;
    top = drumSnapScrollTop(top, DRUM_ITEM_HEIGHT_PX);
    const shiftedAgain = drumLoopShiftScrollTop(
      top,
      DRUM_ITEM_HEIGHT_PX,
      values.length,
    );
    if (shiftedAgain != null) top = shiftedAgain;
    writeScrollTop(top);
    userScrollingRef.current = false;
    const next =
      values[
        drumLogicalIndexFromScroll(top, DRUM_ITEM_HEIGHT_PX, values.length)
      ];
    if (next === undefined || next === value) return;
    onSelect(next);
  };

  const startInertia = (velocity: number) => {
    stopInertia();
    let currentVelocity = velocity;
    let lastT = performance.now();
    const step = (now: number) => {
      const scroller = scrollerRef.current;
      if (!scroller || interactingRef.current || touchActiveRef.current) {
        inertiaFrameRef.current = null;
        return;
      }
      const dt = Math.min(32, now - lastT);
      lastT = now;
      currentVelocity *= INERTIA_FRICTION ** (dt / 16);
      applyUserScroll(scroller.scrollTop + currentVelocity * dt);
      if (Math.abs(currentVelocity) < INERTIA_STOP_PX_PER_MS) {
        inertiaFrameRef.current = null;
        settleRef.current();
        return;
      }
      inertiaFrameRef.current = window.requestAnimationFrame(step);
    };
    inertiaFrameRef.current = window.requestAnimationFrame(step);
  };

  const releaseVelocity = (drag: DragState, now: number) => {
    const recent = drag.samples.filter(
      (sample) => now - sample.t <= VELOCITY_WINDOW_MS,
    );
    const first = recent[0];
    const last = recent[recent.length - 1];
    if (!first || !last || last.t - first.t < 8) return 0;
    if (now - last.t > VELOCITY_PAUSE_MS) return 0;
    const velocity = -(last.y - first.y) / (last.t - first.t);
    return Math.max(
      -INERTIA_MAX_PX_PER_MS,
      Math.min(INERTIA_MAX_PX_PER_MS, velocity),
    );
  };

  const moveDrag = (clientY: number) => {
    const drag = dragRef.current;
    if (!drag || !interactingRef.current) return;
    const now = performance.now();
    const dy = clientY - drag.startY;
    if (Math.abs(dy) > 8) draggedRef.current = true;
    applyUserScroll(drag.startScroll - dy);
    if (clientY === drag.lastY && now - drag.lastT < 4) return;
    drag.lastY = clientY;
    drag.lastT = now;
    drag.samples.push({ t: now, y: clientY });
    drag.samples = drag.samples.filter(
      (sample) => now - sample.t <= VELOCITY_WINDOW_MS,
    );
  };

  const endDrag = () => {
    if (!interactingRef.current) return;
    const dragged = draggedRef.current;
    const drag = dragRef.current;
    const velocity = drag ? releaseVelocity(drag, performance.now()) : 0;
    interactingRef.current = false;
    touchActiveRef.current = false;
    dragRef.current = null;
    detachWindowListeners();
    if (dragged && Math.abs(velocity) >= INERTIA_STOP_PX_PER_MS) {
      userScrollingRef.current = true;
      startInertia(velocity);
      return;
    }
    if (dragged) {
      settleRef.current();
      return;
    }
    // タップ選択の click より後に揃え、クリック位置を上書きしない。
    window.setTimeout(() => {
      settleRef.current();
    }, 0);
  };

  useLayoutEffect(() => {
    settleRef.current = settle;
    moveDragRef.current = moveDrag;
    endDragRef.current = endDrag;
    applyUserScrollRef.current = applyUserScroll;
  });

  const attachWindowListeners = () => {
    if (windowCleanupRef.current) return;
    const onPointerMove = (event: PointerEvent) => {
      const drag = dragRef.current;
      if (!drag || drag.pointerId !== event.pointerId) return;
      moveDragRef.current(event.clientY);
    };
    const onPointerUp = (event: PointerEvent) => {
      const drag = dragRef.current;
      if (!drag || drag.pointerId !== event.pointerId) return;
      if (event.pointerType !== "mouse" && touchActiveRef.current) return;
      endDragRef.current();
    };
    const onTouchMove = (event: TouchEvent) => {
      if (!interactingRef.current) return;
      const touch = event.touches[0];
      if (!touch) return;
      if (event.cancelable) event.preventDefault();
      moveDragRef.current(touch.clientY);
    };
    const onTouchEnd = (event: TouchEvent) => {
      touchActiveRef.current = event.touches.length > 0;
      if (event.touches.length === 0) endDragRef.current();
    };
    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("pointerup", onPointerUp);
    window.addEventListener("touchmove", onTouchMove, { passive: false });
    window.addEventListener("touchend", onTouchEnd);
    window.addEventListener("touchcancel", onTouchEnd);
    windowCleanupRef.current = () => {
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerup", onPointerUp);
      window.removeEventListener("touchmove", onTouchMove);
      window.removeEventListener("touchend", onTouchEnd);
      window.removeEventListener("touchcancel", onTouchEnd);
    };
  };

  const beginDrag = (
    clientY: number,
    pointerId: number | null,
    fromTouch: boolean,
  ) => {
    const scroller = scrollerRef.current;
    if (!scroller) return;
    stopInertia();
    interactingRef.current = true;
    userScrollingRef.current = true;
    if (fromTouch) touchActiveRef.current = true;
    draggedRef.current = false;
    dragRef.current = {
      pointerId,
      startY: clientY,
      startScroll: scroller.scrollTop,
      lastY: clientY,
      lastT: performance.now(),
      samples: [{ t: performance.now(), y: clientY }],
    };
    attachWindowListeners();
  };

  useEffect(() => {
    const scroller = scrollerRef.current;
    if (!scroller) return;
    const onTouchMove = (event: TouchEvent) => {
      if (!interactingRef.current) return;
      if (event.cancelable) event.preventDefault();
    };
    let wheelTimer: number | null = null;
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      stopInertia();
      userScrollingRef.current = true;
      applyUserScrollRef.current(scroller.scrollTop + event.deltaY);
      if (wheelTimer != null) window.clearTimeout(wheelTimer);
      wheelTimer = window.setTimeout(() => {
        wheelTimer = null;
        settleRef.current();
      }, 140);
    };
    scroller.addEventListener("touchmove", onTouchMove, { passive: false });
    scroller.addEventListener("wheel", onWheel, { passive: false });
    return () => {
      if (wheelTimer != null) window.clearTimeout(wheelTimer);
      scroller.removeEventListener("touchmove", onTouchMove);
      scroller.removeEventListener("wheel", onWheel);
    };
  }, [values.length]);

  return (
    <div className="flex w-14 flex-col gap-1">
      <p className="text-muted-foreground text-center text-xs">{label}</p>
      <div className="relative">
        <div
          aria-hidden
          className="bg-accent pointer-events-none absolute inset-x-0 z-0 rounded-md"
          style={{ top: DRUM_PAD_PX, height: DRUM_ITEM_HEIGHT_PX }}
        />
        <div
          ref={scrollerRef}
          role="listbox"
          aria-label={label}
          className="relative z-10 touch-none scrollbar-none overflow-y-auto overscroll-y-contain select-none [&::-webkit-scrollbar]:hidden"
          style={{ height: DRUM_VISIBLE_COUNT * DRUM_ITEM_HEIGHT_PX }}
          onPointerDown={(event) => {
            if (event.button !== 0 || !event.isPrimary) return;
            beginDrag(
              event.clientY,
              event.pointerId,
              event.pointerType !== "mouse",
            );
          }}
          onPointerMove={(event) => {
            const drag = dragRef.current;
            if (!drag || drag.pointerId !== event.pointerId) return;
            moveDrag(event.clientY);
          }}
          onPointerUp={(event) => {
            const drag = dragRef.current;
            if (!drag || drag.pointerId !== event.pointerId) return;
            if (event.pointerType !== "mouse" && touchActiveRef.current) return;
            endDrag();
          }}
          onPointerCancel={(event) => {
            // タッチの pointercancel はブラウザがスクロールを奪うときに飛ぶ。touchend まで操作を続ける。
            if (event.pointerType !== "mouse") return;
            endDrag();
          }}
          onTouchStart={(event) => {
            const touch = event.changedTouches[0] ?? event.touches[0];
            if (!touch) return;
            if (interactingRef.current) {
              touchActiveRef.current = true;
              return;
            }
            beginDrag(touch.clientY, null, true);
          }}
          onKeyDown={(event) => {
            if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
            event.preventDefault();
            const delta = event.key === "ArrowUp" ? -1 : 1;
            const nextIndex =
              (scrollIndex + delta + values.length) % values.length;
            const next = values[nextIndex];
            if (next === undefined || next === value) return;
            onSelect(next);
          }}
        >
          <div aria-hidden style={{ height: DRUM_PAD_PX }} />
          {Array.from({ length: DRUM_LOOP_COPIES }, (_, copy) =>
            values.map((item) => {
              const isMiddleCopy = copy === 1;
              const selected = isMiddleCopy && item === value;
              return (
                <button
                  key={`${copy}-${item}`}
                  type="button"
                  id={isMiddleCopy ? `${idPrefix}-${item}` : undefined}
                  role="option"
                  tabIndex={isMiddleCopy ? 0 : -1}
                  aria-hidden={!isMiddleCopy}
                  aria-selected={selected}
                  aria-label={formatLabel(item)}
                  className={cn(
                    "flex w-full items-center justify-center text-sm tabular-nums",
                    item === value
                      ? "text-foreground font-medium"
                      : "text-muted-foreground",
                  )}
                  style={{ height: DRUM_ITEM_HEIGHT_PX }}
                  onClick={(event) => {
                    if (draggedRef.current) {
                      event.preventDefault();
                      event.stopPropagation();
                      return;
                    }
                    stopInertia();
                    const loopIndex = Math.round(
                      (event.currentTarget.offsetTop - DRUM_PAD_PX) /
                        DRUM_ITEM_HEIGHT_PX,
                    );
                    writeScrollTop(loopIndex * DRUM_ITEM_HEIGHT_PX);
                    onSelect(item);
                  }}
                >
                  {String(item).padStart(2, "0")}
                </button>
              );
            }),
          ).flat()}
          <div aria-hidden style={{ height: DRUM_PAD_PX }} />
        </div>
      </div>
    </div>
  );
}

export default function TimeDrumRoll({
  idPrefix,
  hour,
  minute,
  onHourChange,
  onMinuteChange,
}: TimeDrumRollProps) {
  return (
    <div className="flex items-end justify-center gap-2">
      <DrumColumn
        label="時"
        idPrefix={`${idPrefix}-hour`}
        values={DRUM_HOURS}
        value={hour}
        scrollIndex={drumValueIndex(DRUM_HOURS, hour)}
        formatLabel={(item) => `${item}時`}
        onSelect={onHourChange}
      />
      <DrumColumn
        label="分"
        idPrefix={`${idPrefix}-minute`}
        values={DRUM_MINUTES}
        value={minute}
        scrollIndex={drumValueIndex(DRUM_MINUTES, nearestDrumMinute(minute))}
        formatLabel={(item) => `${String(item).padStart(2, "0")}分`}
        onSelect={onMinuteChange}
      />
    </div>
  );
}
