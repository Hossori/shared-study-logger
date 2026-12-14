/**
 * 任意の学習日時。親フィールド + 「学習日時を設定」ネスト Dialog（ドラフト確定）。
 */
import { Button } from "@/components/ui/button";
import { Calendar, CalendarDayButton } from "@/components/ui/calendar";
import {
  Dialog,
  DialogButtonArea,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Field, FieldTitle } from "@/components/ui/field";
import {
  Popover,
  PopoverContent,
  PopoverTitle,
  PopoverTrigger,
} from "@/components/ui/popover";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { cn } from "@/lib/utils";
import {
  CalendarIcon,
  CircleHelp,
  Clock,
  ClockPlus,
  TriangleAlert,
} from "lucide-react";
import { useRef, useState } from "react";
import { ja } from "react-day-picker/locale";
import type { TimeInputMode } from "@shared/schemas";
import { DURATION_MINUTES_MAX } from "@shared/schemas";
import AnalogClock from "./AnalogClock";
import PickerComboboxTrigger from "./PickerComboboxTrigger";
import {
  addDurationToClock,
  clampDurationDraft,
  durationFromStartAndEndClock,
  formatClockTime,
  formatDurationMinutes,
  formatRecordDatetime,
  formatStudyDatetimeLabel,
  isCommittedStudyDatetimeInFuture,
  isRecordDateString,
  isStudyDatetimeInFuture,
  localDateToRecordDateString,
  notifyFormInput,
  nowRecordDatetimeParts,
  parseDatetimeLocalToIso,
  parseRecordDatetime,
  recordDateStringToLocalDate,
  STUDY_DURATION_HELP_TEXT,
} from "./recordFormUtils";

type OpenPicker = "date" | "start" | "end" | "durationHelp" | null;

interface StudyDatetimeFieldProps {
  idPrefix: string;
  timeInputMode: TimeInputMode;
  studyDatetime: string;
  durationMinutes: number | null;
  onChange: (studyDatetime: string, durationMinutes: number | null) => void;
}

interface DraftState {
  date: string;
  startHour: number;
  startMinute: number;
  durationMinutes: number;
  endDisplayHour: number;
  endDisplayMinute: number;
  endClockHour: number;
  endClockMinute: number;
  timeInputMode: "range" | "instant";
}

const DELTA_BUTTONS: { label: string; delta: number }[] = [
  { label: "+1時間", delta: 60 },
  { label: "-1時間", delta: -60 },
  { label: "+10分", delta: 10 },
  { label: "-10分", delta: -10 },
  { label: "+5分", delta: 5 },
  { label: "-5分", delta: -5 },
];

const overlayPosition = {
  align: "start" as const,
  side: "bottom" as const,
  positionMethod: "fixed" as const,
  collisionAvoidance: { side: "shift" as const, align: "shift" as const },
};

const timeInputClassName =
  "border-input bg-background focus-visible:border-ring focus-visible:ring-ring/50 relative h-9 w-full min-w-0 rounded-md border py-1 pr-6 pl-1.5 text-sm tabular-nums shadow-xs outline-none focus-visible:ring-[3px] disabled:cursor-not-allowed disabled:opacity-50 [&::-webkit-calendar-picker-indicator]:absolute [&::-webkit-calendar-picker-indicator]:inset-y-0 [&::-webkit-calendar-picker-indicator]:right-0 [&::-webkit-calendar-picker-indicator]:w-6 [&::-webkit-calendar-picker-indicator]:cursor-pointer [&::-webkit-calendar-picker-indicator]:opacity-0";

function toNativeTimeValue(hour: number, minute: number): string {
  return `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
}

function parseNativeTimeValue(
  value: string,
): { hour: number; minute: number } | null {
  const match = /^(\d{2}):(\d{2})$/.exec(value);
  if (!match) return null;
  const hour = Number(match[1]);
  const minute = Number(match[2]);
  if (
    !Number.isInteger(hour) ||
    !Number.isInteger(minute) ||
    hour < 0 ||
    hour > 23 ||
    minute < 0 ||
    minute > 59
  ) {
    return null;
  }
  return { hour, minute };
}

function FutureDatetimeWarning() {
  return (
    <span className="inline-flex max-w-full flex-wrap items-center gap-1 text-sm text-orange-600 dark:text-orange-400">
      <TriangleAlert className="size-3.5 shrink-0" aria-hidden />
      未来の日時が入力されています
    </span>
  );
}

interface DefaultTimeInputProps {
  id: string;
  hour: number;
  minute: number;
  displayHour: number;
  ariaLabel: string;
  disabled?: boolean;
  onChange: (hour: number, minute: number) => void;
}

function DefaultTimeInput({
  id,
  hour,
  minute,
  displayHour,
  ariaLabel,
  disabled,
  onChange,
}: DefaultTimeInputProps) {
  const showNextDay = displayHour >= 24;
  return (
    <div className="relative min-w-0 overflow-hidden">
      <input
        id={id}
        type="time"
        step={60}
        disabled={disabled}
        aria-label={showNextDay ? `翌${ariaLabel}` : ariaLabel}
        value={toNativeTimeValue(hour, minute)}
        className={cn(timeInputClassName, showNextDay && "pl-5")}
        onChange={(event) => {
          const parsed = parseNativeTimeValue(event.target.value);
          if (!parsed) return;
          onChange(parsed.hour, parsed.minute);
        }}
      />
      {showNextDay ? (
        <span
          className="text-muted-foreground pointer-events-none absolute top-1/2 left-1.5 z-10 -translate-y-1/2 text-xs leading-none"
          aria-hidden
        >
          翌
        </span>
      ) : null}
      <Clock
        className="text-muted-foreground pointer-events-none absolute top-1/2 right-1 z-10 size-3.5 -translate-y-1/2"
        aria-hidden
      />
    </div>
  );
}

function formatDateTriggerLabel(date: string): string {
  const [year, month, day] = date.split("-");
  return `${year}/${month}/${day}`;
}

function endFromStartAndDuration(
  startHour: number,
  startMinute: number,
  durationMinutes: number,
): Pick<
  DraftState,
  "endDisplayHour" | "endDisplayMinute" | "endClockHour" | "endClockMinute"
> {
  const end = addDurationToClock(startHour, startMinute, durationMinutes);
  return {
    endDisplayHour: end.displayHour,
    endDisplayMinute: end.displayMinute,
    endClockHour: end.displayHour % 24,
    endClockMinute: end.displayMinute,
  };
}

function isTimeInputMode(value: unknown): value is DraftState["timeInputMode"] {
  return value === "range" || value === "instant";
}

function initTimeInputMode(
  studyDatetime: string,
  durationMinutes: number | null,
): DraftState["timeInputMode"] {
  if (!studyDatetime) return "range";
  return durationMinutes != null ? "range" : "instant";
}

function initDraft(
  studyDatetime: string,
  durationMinutes: number | null,
): DraftState {
  const timeInputMode = initTimeInputMode(studyDatetime, durationMinutes);
  const parsed = parseRecordDatetime(studyDatetime);
  if (!parsed) {
    const today = nowRecordDatetimeParts();
    return {
      date: today.date,
      startHour: 0,
      startMinute: 0,
      durationMinutes: 0,
      timeInputMode,
      ...endFromStartAndDuration(0, 0, 0),
    };
  }
  const duration = durationMinutes ?? 0;
  return {
    date: parsed.date,
    startHour: parsed.hour,
    startMinute: parsed.minute,
    durationMinutes: duration,
    timeInputMode,
    ...endFromStartAndDuration(parsed.hour, parsed.minute, duration),
  };
}

function withEndFromDuration(
  state: DraftState,
  patch: Partial<DraftState>,
): DraftState {
  const merged = { ...state, ...patch };
  return {
    ...merged,
    ...endFromStartAndDuration(
      merged.startHour,
      merged.startMinute,
      merged.durationMinutes,
    ),
  };
}

function parentFieldLabel(
  studyDatetime: string,
  durationMinutes: number | null,
): string {
  if (!studyDatetime) return "学習日時を設定";
  const iso = parseDatetimeLocalToIso(studyDatetime);
  if (!iso) return "学習日時を設定";
  return formatStudyDatetimeLabel(iso, durationMinutes);
}

export default function StudyDatetimeField({
  idPrefix,
  timeInputMode: userTimeInputMode,
  studyDatetime,
  durationMinutes,
  onChange,
}: StudyDatetimeFieldProps) {
  const fieldRef = useRef<HTMLDivElement>(null);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [unsetHelpOpen, setUnsetHelpOpen] = useState(false);
  const [openPicker, setOpenPicker] = useState<OpenPicker>(null);
  const [draft, setDraft] = useState<DraftState>(() =>
    initDraft(studyDatetime, durationMinutes),
  );

  const dateTriggerId = `${idPrefix}-studyDate`;
  const datePickerId = `${idPrefix}-date-picker`;
  const startTriggerId = `${idPrefix}-startTime`;
  const startPickerId = `${idPrefix}-start-time-picker`;
  const endTriggerId = `${idPrefix}-endTime`;
  const endPickerId = `${idPrefix}-end-time-picker`;
  const setsTimeRange = draft.timeInputMode === "range";

  const togglePicker = (name: Exclude<OpenPicker, null>) => (open: boolean) => {
    setOpenPicker(open ? name : null);
  };

  const openDialog = () => {
    setDraft(initDraft(studyDatetime, durationMinutes));
    setOpenPicker(null);
    setDialogOpen(true);
  };

  const handleDialogOpenChange = (open: boolean) => {
    if (open) {
      setDraft(initDraft(studyDatetime, durationMinutes));
      setOpenPicker(null);
      setDialogOpen(true);
      return;
    }
    setOpenPicker(null);
    setDialogOpen(false);
  };

  const commitToParent = (
    nextStudyDatetime: string,
    nextDuration: number | null,
  ) => {
    onChange(nextStudyDatetime, nextDuration);
    notifyFormInput(fieldRef.current);
  };

  const handleOk = () => {
    if (!isRecordDateString(draft.date)) return;
    const formatted = formatRecordDatetime(
      draft.date,
      draft.startHour,
      draft.startMinute,
    );
    commitToParent(formatted, setsTimeRange ? draft.durationMinutes : null);
    setDialogOpen(false);
  };

  const handleClear = () => {
    commitToParent("", null);
    setDialogOpen(false);
  };

  const timesReady = Boolean(draft.date);
  const okEnabled =
    timesReady &&
    (draft.timeInputMode === "range" ? draft.durationMinutes >= 1 : true);
  const draftFutureWarning = isStudyDatetimeInFuture(
    draft.date,
    draft.startHour,
    draft.startMinute,
    setsTimeRange ? draft.durationMinutes : null,
    new Date(),
  );
  const committedFutureWarning = isCommittedStudyDatetimeInFuture(
    studyDatetime,
    durationMinutes,
    new Date(),
  );
  const atMinDuration = draft.durationMinutes <= 0;
  const atMaxDuration = draft.durationMinutes >= DURATION_MINUTES_MAX;
  const selectedDate = recordDateStringToLocalDate(draft.date);
  const durationPreview =
    draft.durationMinutes <= 0
      ? "0分"
      : formatDurationMinutes(draft.durationMinutes);

  return (
    <Field ref={fieldRef}>
      <div className="flex flex-col items-start gap-2">
        <div className="flex max-w-full flex-wrap items-center gap-x-2 gap-y-1">
          <FieldTitle>学習日時</FieldTitle>
          <Popover open={unsetHelpOpen} onOpenChange={setUnsetHelpOpen}>
            <PopoverTrigger
              render={
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-xs"
                  aria-label="学習日時のヘルプ"
                  aria-expanded={unsetHelpOpen}
                  aria-controls={`${idPrefix}-study-datetime-help`}
                >
                  <CircleHelp className="text-muted-foreground" />
                  <span className="sr-only">学習日時のヘルプ</span>
                </Button>
              }
            />
            <PopoverContent
              id={`${idPrefix}-study-datetime-help`}
              side="bottom"
              align="start"
              className="w-auto max-w-xs p-2"
            >
              <PopoverTitle className="sr-only">学習日時のヘルプ</PopoverTitle>
              <p>未設定の場合は投稿時刻が設定されます</p>
            </PopoverContent>
          </Popover>
          {committedFutureWarning ? <FutureDatetimeWarning /> : null}
        </div>
        <Button
          type="button"
          variant="outline"
          className="inline-flex w-fit max-w-full min-w-0 overflow-x-hidden"
          onClick={openDialog}
        >
          <ClockPlus />
          {parentFieldLabel(studyDatetime, durationMinutes)}
        </Button>
      </div>

      <Dialog open={dialogOpen} onOpenChange={handleDialogOpenChange}>
        <DialogContent
          className="max-w-sm px-3"
          overlay={{ forceRender: true }}
        >
          <DialogHeader>
            <DialogTitle>学習日時を設定</DialogTitle>
          </DialogHeader>

          <RadioGroup
            aria-label="学習日時の入力方法"
            className="flex w-auto flex-row flex-wrap items-center gap-x-4 gap-y-2"
            value={draft.timeInputMode}
            onValueChange={(value) => {
              if (!isTimeInputMode(value)) return;
              setDraft((current) => ({
                ...current,
                timeInputMode: value,
              }));
              setOpenPicker((current) =>
                current === "end" || current === "durationHelp"
                  ? null
                  : current,
              );
            }}
          >
            <RadioGroupItem value="range">時間帯を設定する</RadioGroupItem>
            <RadioGroupItem value="instant">時刻を設定する</RadioGroupItem>
          </RadioGroup>

          <div className="flex min-w-0 flex-col gap-2 overflow-x-hidden">
            <div className="flex min-w-0 flex-wrap items-start justify-between gap-x-2 gap-y-1 text-left text-sm">
              <span className="shrink-0 font-medium">学習日時</span>
              {draftFutureWarning ? (
                <span className="min-w-0 flex-1 text-right">
                  <FutureDatetimeWarning />
                </span>
              ) : null}
            </div>

            <div className="grid min-w-0 grid-cols-[minmax(7.5rem,1.15fr)_minmax(0,1fr)_auto_minmax(0,1.05fr)] items-center gap-0.5">
              <Popover
                open={openPicker === "date"}
                onOpenChange={togglePicker("date")}
                modal
              >
                <PopoverTrigger
                  render={
                    <PickerComboboxTrigger
                      id={dateTriggerId}
                      open={openPicker === "date"}
                      icon={CalendarIcon}
                      aria-label="学習日"
                      aria-controls={datePickerId}
                      aria-haspopup="dialog"
                      className="min-w-0 px-2"
                      truncateLabel={false}
                    >
                      {formatDateTriggerLabel(draft.date)}
                    </PickerComboboxTrigger>
                  }
                />
                <PopoverContent
                  id={datePickerId}
                  {...overlayPosition}
                  className="w-auto p-3"
                >
                  <PopoverTitle className="sr-only">学習日</PopoverTitle>
                  <Calendar
                    mode="single"
                    locale={ja}
                    required
                    selected={selectedDate}
                    defaultMonth={selectedDate}
                    onSelect={(date) => {
                      if (!date) return;
                      const nextDate = localDateToRecordDateString(date);
                      if (!isRecordDateString(nextDate)) return;
                      setDraft((current) => ({ ...current, date: nextDate }));
                      setOpenPicker(null);
                    }}
                    components={{
                      DayButton: (buttonProps) => (
                        <CalendarDayButton
                          {...buttonProps}
                          locale={ja}
                          id={`${idPrefix}-date-${localDateToRecordDateString(buttonProps.day.date)}`}
                        />
                      ),
                    }}
                  />
                </PopoverContent>
              </Popover>

              {userTimeInputMode === "default" ? (
                <DefaultTimeInput
                  id={startTriggerId}
                  hour={draft.startHour}
                  minute={draft.startMinute}
                  displayHour={draft.startHour}
                  ariaLabel="開始時刻"
                  disabled={!timesReady}
                  onChange={(hour, minute) =>
                    setDraft((current) =>
                      withEndFromDuration(current, {
                        startHour: hour,
                        startMinute: minute,
                      }),
                    )
                  }
                />
              ) : (
                <Popover
                  open={openPicker === "start"}
                  onOpenChange={togglePicker("start")}
                  modal
                >
                  <PopoverTrigger
                    render={
                      <PickerComboboxTrigger
                        id={startTriggerId}
                        open={openPicker === "start"}
                        icon={Clock}
                        aria-label="開始時刻"
                        aria-controls={startPickerId}
                        aria-haspopup="dialog"
                        className="min-w-0 overflow-x-hidden px-1 [&_svg]:size-3.5"
                        disabled={!timesReady}
                      >
                        {formatClockTime(draft.startHour, draft.startMinute)}
                      </PickerComboboxTrigger>
                    }
                  />
                  <PopoverContent
                    id={startPickerId}
                    {...overlayPosition}
                    className="w-auto p-3"
                  >
                    <PopoverTitle className="sr-only">開始時刻</PopoverTitle>
                    <AnalogClock
                      idPrefix={`${idPrefix}-start`}
                      hour={draft.startHour}
                      minute={draft.startMinute}
                      onHourChange={(hour) =>
                        setDraft((current) =>
                          withEndFromDuration(current, { startHour: hour }),
                        )
                      }
                      onMinuteChange={(minute) =>
                        setDraft((current) =>
                          withEndFromDuration(current, { startMinute: minute }),
                        )
                      }
                      onMinuteCommit={() => setOpenPicker(null)}
                    />
                  </PopoverContent>
                </Popover>
              )}

              {setsTimeRange ? (
                <>
                  <span className="flex shrink-0 items-center justify-center text-sm">
                    ～
                  </span>

                  {userTimeInputMode === "default" ? (
                    <DefaultTimeInput
                      id={endTriggerId}
                      hour={draft.endClockHour}
                      minute={draft.endClockMinute}
                      displayHour={draft.endDisplayHour}
                      ariaLabel="終了時刻"
                      disabled={!timesReady}
                      onChange={(hour, minute) =>
                        setDraft((current) =>
                          withEndFromDuration(current, {
                            durationMinutes: durationFromStartAndEndClock(
                              current.startHour,
                              current.startMinute,
                              hour,
                              minute,
                            ),
                          }),
                        )
                      }
                    />
                  ) : (
                    <Popover
                      open={openPicker === "end"}
                      onOpenChange={togglePicker("end")}
                      modal
                    >
                      <PopoverTrigger
                        render={
                          <PickerComboboxTrigger
                            id={endTriggerId}
                            open={openPicker === "end"}
                            icon={Clock}
                            aria-label="終了時刻"
                            aria-controls={endPickerId}
                            aria-haspopup="dialog"
                            className="min-w-0 overflow-x-hidden px-1 [&_svg]:size-3.5"
                            truncateLabel={false}
                            disabled={!timesReady}
                          >
                            {formatClockTime(
                              draft.endDisplayHour,
                              draft.endDisplayMinute,
                            )}
                          </PickerComboboxTrigger>
                        }
                      />
                      <PopoverContent
                        id={endPickerId}
                        {...overlayPosition}
                        className="w-auto p-3"
                      >
                        <PopoverTitle className="sr-only">
                          終了時刻
                        </PopoverTitle>
                        <AnalogClock
                          idPrefix={`${idPrefix}-end`}
                          hour={draft.endClockHour}
                          minute={draft.endClockMinute}
                          onHourChange={(hour) =>
                            setDraft((current) =>
                              withEndFromDuration(current, {
                                durationMinutes: durationFromStartAndEndClock(
                                  current.startHour,
                                  current.startMinute,
                                  hour,
                                  current.endClockMinute,
                                ),
                              }),
                            )
                          }
                          onMinuteChange={(minute) =>
                            setDraft((current) =>
                              withEndFromDuration(current, {
                                durationMinutes: durationFromStartAndEndClock(
                                  current.startHour,
                                  current.startMinute,
                                  current.endClockHour,
                                  minute,
                                ),
                              }),
                            )
                          }
                          onMinuteCommit={() => setOpenPicker(null)}
                        />
                      </PopoverContent>
                    </Popover>
                  )}
                </>
              ) : null}
            </div>
          </div>

          <fieldset
            disabled={!setsTimeRange}
            className="m-0 flex min-w-0 flex-col gap-2 border-0 p-0"
          >
            <div className="flex flex-row items-center gap-2">
              <p
                className={cn(
                  "text-sm font-medium",
                  !setsTimeRange && "text-muted-foreground",
                )}
              >
                学習時間
                <Popover
                  open={openPicker === "durationHelp"}
                  onOpenChange={togglePicker("durationHelp")}
                >
                  <PopoverTrigger
                    render={
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-xs"
                        disabled={!setsTimeRange}
                        aria-label="学習時間のヘルプ"
                        aria-expanded={openPicker === "durationHelp"}
                        aria-controls={`${idPrefix}-duration-help`}
                      >
                        <CircleHelp className="text-muted-foreground" />
                        <span className="sr-only">学習時間のヘルプ</span>
                      </Button>
                    }
                  />
                  <PopoverContent
                    id={`${idPrefix}-duration-help`}
                    side="bottom"
                    align="start"
                    className="w-auto max-w-xs p-2"
                  >
                    <PopoverTitle className="sr-only">
                      学習時間のヘルプ
                    </PopoverTitle>
                    <p>{STUDY_DURATION_HELP_TEXT}</p>
                  </PopoverContent>
                </Popover>
              </p>
              <p
                className={cn(
                  "text-sm tabular-nums",
                  !setsTimeRange && "text-muted-foreground",
                )}
              >
                {setsTimeRange && durationPreview}
              </p>
            </div>

            <div className="grid grid-cols-2 gap-2">
              {DELTA_BUTTONS.map(({ label, delta }) => (
                <Button
                  key={label}
                  type="button"
                  variant="outline"
                  disabled={
                    !setsTimeRange ||
                    !timesReady ||
                    (delta > 0 ? atMaxDuration : atMinDuration)
                  }
                  onClick={() =>
                    setDraft((current) =>
                      withEndFromDuration(current, {
                        durationMinutes: clampDurationDraft(
                          current.durationMinutes,
                          delta,
                        ),
                      }),
                    )
                  }
                >
                  {label}
                </Button>
              ))}
            </div>
          </fieldset>

          <DialogButtonArea>
            <Button type="button" variant="outline" onClick={handleClear}>
              クリア
            </Button>
            <Button type="button" disabled={!okEnabled} onClick={handleOk}>
              OK
            </Button>
          </DialogButtonArea>
        </DialogContent>
      </Dialog>
    </Field>
  );
}
