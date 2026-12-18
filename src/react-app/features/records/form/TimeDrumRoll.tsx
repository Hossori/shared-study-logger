/**
 * 平面の時刻ドラム。時 0–23 と 5 分刻みの分を、スクロールスナップで選ぶ。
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
  drumValueIndex,
  nearestDrumMinute,
} from "./timeDrumRollUtils";

const DRUM_PAD_PX = ((DRUM_VISIBLE_COUNT - 1) / 2) * DRUM_ITEM_HEIGHT_PX;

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
  const ignoreScrollRef = useRef(true);
  const touchedRef = useRef(false);
  const draggedRef = useRef(false);
  const pointerStartRef = useRef<{ x: number; y: number } | null>(null);
  const generationRef = useRef(0);
  const settleTimerRef = useRef<number | null>(null);
  const [centeredIndex, setCenteredIndex] = useState<number | null>(null);
  const [trackedScrollIndex, setTrackedScrollIndex] = useState(scrollIndex);
  if (trackedScrollIndex !== scrollIndex) {
    setTrackedScrollIndex(scrollIndex);
    setCenteredIndex(null);
  }
  const shownIndex = centeredIndex ?? scrollIndex;

  useEffect(() => {
    return () => {
      if (settleTimerRef.current != null) {
        window.clearTimeout(settleTimerRef.current);
      }
    };
  }, []);

  useLayoutEffect(() => {
    const scroller = scrollerRef.current;
    if (!scroller) return;
    const target =
      drumLoopScrollIndex(scrollIndex, values.length) * DRUM_ITEM_HEIGHT_PX;
    if (Math.abs(scroller.scrollTop - target) < 1) {
      ignoreScrollRef.current = false;
      return;
    }
    ignoreScrollRef.current = true;
    const generation = generationRef.current + 1;
    generationRef.current = generation;
    scroller.scrollTop = target;
    const release = () => {
      if (generationRef.current !== generation) return;
      ignoreScrollRef.current = false;
    };
    scroller.addEventListener("scrollend", release, { once: true });
    const timeout = window.setTimeout(release, 120);
    return () => {
      window.clearTimeout(timeout);
      scroller.removeEventListener("scrollend", release);
    };
  }, [scrollIndex, values.length]);

  const commitCentered = () => {
    const scroller = scrollerRef.current;
    if (!scroller || ignoreScrollRef.current || !touchedRef.current) return;
    const next =
      values[
        drumLogicalIndexFromScroll(
          scroller.scrollTop,
          DRUM_ITEM_HEIGHT_PX,
          values.length,
        )
      ];
    if (next === undefined || next === value) return;
    onSelect(next);
  };

  const handleScroll = () => {
    const scroller = scrollerRef.current;
    if (!scroller) return;
    const shifted = drumLoopShiftScrollTop(
      scroller.scrollTop,
      DRUM_ITEM_HEIGHT_PX,
      values.length,
    );
    if (shifted != null) {
      scroller.scrollTop = shifted;
    }
    setCenteredIndex(
      drumLogicalIndexFromScroll(
        scroller.scrollTop,
        DRUM_ITEM_HEIGHT_PX,
        values.length,
      ),
    );
    if (settleTimerRef.current != null) {
      window.clearTimeout(settleTimerRef.current);
    }
    settleTimerRef.current = window.setTimeout(() => {
      settleTimerRef.current = null;
      commitCentered();
    }, 80);
  };

  const handleScrollEnd = () => {
    if (settleTimerRef.current != null) {
      window.clearTimeout(settleTimerRef.current);
      settleTimerRef.current = null;
    }
    commitCentered();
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
          className="relative z-10 touch-pan-y snap-y snap-mandatory [scrollbar-width:none] overflow-y-auto overscroll-y-contain [&::-webkit-scrollbar]:hidden"
          style={{ height: DRUM_VISIBLE_COUNT * DRUM_ITEM_HEIGHT_PX }}
          onScroll={handleScroll}
          onScrollEnd={handleScrollEnd}
          onPointerDown={(event) => {
            touchedRef.current = true;
            ignoreScrollRef.current = false;
            pointerStartRef.current = { x: event.clientX, y: event.clientY };
            draggedRef.current = false;
          }}
          onPointerMove={(event) => {
            const start = pointerStartRef.current;
            if (!start) return;
            if (
              Math.hypot(event.clientX - start.x, event.clientY - start.y) > 8
            ) {
              draggedRef.current = true;
            }
          }}
          onKeyDown={(event) => {
            if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
            event.preventDefault();
            touchedRef.current = true;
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
            values.map((item, index) => {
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
                    index === shownIndex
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
                    touchedRef.current = true;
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
      <span className="text-muted-foreground pb-3 text-lg">:</span>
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
