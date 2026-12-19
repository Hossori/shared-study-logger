/**
 * コンボボックス風の開閉トリガー（日付・時刻・学習時間ピッカー共通）。
 */
import { ChevronDownIcon, type LucideIcon } from "lucide-react";
import { forwardRef, type ComponentPropsWithoutRef } from "react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

interface PickerComboboxTriggerProps extends Omit<
  ComponentPropsWithoutRef<typeof Button>,
  "children"
> {
  id: string;
  open: boolean;
  onOpenChange?: (open: boolean) => void;
  children: string;
  icon?: LucideIcon;
  "aria-label": string;
  "aria-controls": string;
  "aria-haspopup"?: "listbox" | "dialog";
  /** 時刻ラベルの truncate（狭い幅で「翌」付き終了時刻向けに false） */
  truncateLabel?: boolean;
}

const PickerComboboxTrigger = forwardRef<
  HTMLButtonElement,
  PickerComboboxTriggerProps
>(function PickerComboboxTrigger(
  {
    id,
    open,
    onOpenChange,
    children,
    icon: Icon = ChevronDownIcon,
    className,
    "aria-label": ariaLabel,
    "aria-controls": ariaControls,
    "aria-haspopup": ariaHasPopup,
    truncateLabel = true,
    onClick,
    ...rest
  },
  ref,
) {
  return (
    <Button
      ref={ref}
      type="button"
      id={id}
      variant="outline"
      aria-expanded={open}
      aria-haspopup={ariaHasPopup}
      aria-controls={open ? ariaControls : undefined}
      aria-label={`${ariaLabel} ${children}`}
      onClick={(event) => {
        onClick?.(event);
        if (onOpenChange) {
          onOpenChange(!open);
        }
      }}
      className={cn(
        "w-full min-w-0 justify-between overflow-hidden py-1 font-normal",
        className,
      )}
      {...rest}
    >
      <span className={cn("min-w-0 tabular-nums", truncateLabel && "truncate")}>
        {children}
      </span>
      <Icon
        data-icon="inline-end"
        className={cn(
          "shrink-0",
          open && Icon === ChevronDownIcon && "rotate-180",
        )}
      />
    </Button>
  );
});

export default PickerComboboxTrigger;
