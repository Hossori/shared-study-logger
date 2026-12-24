/**
 * 平面の時刻ドラム。時 0–23 と 5 分刻みの分を、スクロールスナップで選ぶ。
 * 操作中は位置を触らず、指を離してスクロールが止まったあとにループ補正と確定をする。
 */
import { useEffect, useLayoutEffect, useRef, useState } from "react";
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
const SCROLL_IDLE_MS = 140;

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
  const pointerHeldRef = useRef(false);
  const touchActiveRef = useRef(false);
  const activePointerTypeRef = useRef<string | null>(null);
  const userScrollingRef = useRef(false);
  const draggedRef = useRef(false);
  const pointerStartRef = useRef<{ x: number; y: number } | null>(null);
  const idleTimerRef = useRef<number | null>(null);
  const programmaticRef = useRef(false);
  const placedRef = useRef(false);
  const windowCleanupRef = useRef<(() => void) | null>(null);
  const settleRef = useRef<() => void>(() => {});
  const scheduleSettleRef = useRef<() => void>(() => {});
  const finishInteractionRef = useRef<() => void>(() => {});
  const [snapping, setSnapping] = useState(true);

  const clearIdleTimer = () => {
    if (idleTimerRef.current != null) {
      window.clearTimeout(idleTimerRef.current);
      idleTimerRef.current = null;
    }
  };

  const isInteracting = () =>
    interactingRef.current || pointerHeldRef.current || touchActiveRef.current;

  const detachWindowListeners = () => {
    windowCleanupRef.current?.();
    windowCleanupRef.current = null;
  };

  useEffect(() => {
    return () => {
      clearIdleTimer();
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

  useLayoutEffect(() => {
    const scroller = scrollerRef.current;
    if (!scroller) return;
    if (!placedRef.current) {
      const target =
        drumLoopScrollIndex(scrollIndex, values.length) * DRUM_ITEM_HEIGHT_PX;
      writeScrollTop(target);
      if (Math.abs(scroller.scrollTop - target) < 1) {
        placedRef.current = true;
        return;
      }
      const frame = window.requestAnimationFrame(() => {
        writeScrollTop(target);
        placedRef.current = true;
      });
      return () => window.cancelAnimationFrame(frame);
    }
    if (userScrollingRef.current || isInteracting()) return;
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
    if (!scroller || isInteracting()) return;
    clearIdleTimer();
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

  const scheduleSettle = () => {
    if (isInteracting()) return;
    clearIdleTimer();
    idleTimerRef.current = window.setTimeout(() => {
      idleTimerRef.current = null;
      settleRef.current();
    }, SCROLL_IDLE_MS);
  };

  const finishInteraction = () => {
    if (pointerHeldRef.current || touchActiveRef.current) return;
    if (!interactingRef.current) return;
    interactingRef.current = false;
    pointerStartRef.current = null;
    activePointerTypeRef.current = null;
    detachWindowListeners();
    setSnapping(true);
    scheduleSettleRef.current();
  };

  useLayoutEffect(() => {
    settleRef.current = settle;
    scheduleSettleRef.current = scheduleSettle;
    finishInteractionRef.current = finishInteraction;
  });

  const attachWindowListeners = () => {
    if (windowCleanupRef.current) return;
    const onPointerUp = () => {
      pointerHeldRef.current = false;
      finishInteractionRef.current();
    };
    const onPointerCancel = (event: PointerEvent) => {
      pointerHeldRef.current = false;
      // タッチの pointercancel はスクロール開始で飛ぶ。touchend まで操作中のままにする。
      if (event.pointerType !== "mouse") return;
      if (touchActiveRef.current) return;
      finishInteractionRef.current();
    };
    const onTouchEnd = (event: TouchEvent) => {
      touchActiveRef.current = event.touches.length > 0;
      if (event.touches.length === 0) {
        pointerHeldRef.current = false;
        finishInteractionRef.current();
      }
    };
    window.addEventListener("pointerup", onPointerUp);
    window.addEventListener("pointercancel", onPointerCancel);
    window.addEventListener("touchend", onTouchEnd);
    window.addEventListener("touchcancel", onTouchEnd);
    windowCleanupRef.current = () => {
      window.removeEventListener("pointerup", onPointerUp);
      window.removeEventListener("pointercancel", onPointerCancel);
      window.removeEventListener("touchend", onTouchEnd);
      window.removeEventListener("touchcancel", onTouchEnd);
    };
  };

  const beginInteraction = (clientX: number, clientY: number) => {
    const already = interactingRef.current;
    interactingRef.current = true;
    userScrollingRef.current = true;
    if (!already) {
      pointerStartRef.current = { x: clientX, y: clientY };
      draggedRef.current = false;
      attachWindowListeners();
    }
    clearIdleTimer();
    setSnapping(false);
  };

  const markDraggedIfMoved = (clientX: number, clientY: number) => {
    const start = pointerStartRef.current;
    if (!start) return;
    if (Math.hypot(clientX - start.x, clientY - start.y) > 8) {
      draggedRef.current = true;
    }
  };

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
          className={cn(
            "relative z-10 touch-pan-y scrollbar-none overflow-y-auto overscroll-y-contain [&::-webkit-scrollbar]:hidden",
            snapping ? "snap-y snap-mandatory" : "snap-none",
          )}
          style={{ height: DRUM_VISIBLE_COUNT * DRUM_ITEM_HEIGHT_PX }}
          onScroll={() => {
            if (programmaticRef.current || isInteracting()) return;
            userScrollingRef.current = true;
            scheduleSettle();
          }}
          onScrollEnd={() => {
            if (programmaticRef.current || isInteracting()) return;
            settle();
          }}
          onPointerDown={(event) => {
            pointerHeldRef.current = true;
            activePointerTypeRef.current = event.pointerType;
            beginInteraction(event.clientX, event.clientY);
          }}
          onPointerMove={(event) => {
            markDraggedIfMoved(event.clientX, event.clientY);
          }}
          onPointerUp={() => {
            pointerHeldRef.current = false;
            finishInteraction();
          }}
          onPointerCancel={(event) => {
            pointerHeldRef.current = false;
            // タッチの pointercancel はスクロール開始で飛ぶ。touchend まで操作中のままにする。
            if (event.pointerType !== "mouse") return;
            if (touchActiveRef.current) return;
            finishInteraction();
          }}
          onTouchStart={(event) => {
            touchActiveRef.current = event.touches.length > 0;
            const touch = event.changedTouches[0] ?? event.touches[0];
            if (!touch) return;
            beginInteraction(touch.clientX, touch.clientY);
          }}
          onTouchMove={(event) => {
            const touch = event.touches[0];
            if (!touch) return;
            markDraggedIfMoved(touch.clientX, touch.clientY);
          }}
          onTouchEnd={(event) => {
            touchActiveRef.current = event.touches.length > 0;
            if (event.touches.length === 0) {
              pointerHeldRef.current = false;
              finishInteraction();
            }
          }}
          onTouchCancel={(event) => {
            touchActiveRef.current = event.touches.length > 0;
            if (event.touches.length === 0) {
              pointerHeldRef.current = false;
              finishInteraction();
            }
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
                  aria-selected={selected}
                  aria-label={formatLabel(item)}
                  className={cn(
                    "flex w-full snap-center items-center justify-center text-sm tabular-nums",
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
