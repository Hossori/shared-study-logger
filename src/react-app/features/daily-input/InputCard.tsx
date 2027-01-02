import type { DailyInput } from "@shared/schemas";
import {
  canMarkDailyInputRead,
  canSaveDailyInput,
  canUnsaveDailyInput,
  type DailyInputLifecycleStatus,
} from "@shared/daily-input-lifecycle";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Spinner } from "@/components/ui/spinner";
import InputBody from "./InputBody";

interface InputCardProps {
  input: DailyInput;
  pending?: boolean;
  onRead?: () => void;
  onSave?: () => void;
  onUnsave?: () => void;
}

export default function InputCard({
  input,
  pending = false,
  onRead,
  onSave,
  onUnsave,
}: InputCardProps) {
  const status = input.status as DailyInputLifecycleStatus;
  const showRead =
    status === "read" ||
    status === "saved" ||
    (onRead != null && canMarkDailyInputRead(status));
  const showSave = onSave != null && canSaveDailyInput(status);
  const showUnsave = onUnsave != null && canUnsaveDailyInput(status);

  return (
    <Card>
      <CardHeader>
        <CardTitle>{input.title}</CardTitle>
      </CardHeader>
      <CardContent>
        <InputBody body={input.body} />
      </CardContent>
      {showRead || showSave || showUnsave ? (
        <CardFooter className="flex flex-wrap gap-2">
          {showRead ? (
            <Button
              type="button"
              variant="outline"
              disabled={pending || !canMarkDailyInputRead(status)}
              onClick={onRead}
            >
              {pending ? <Spinner data-icon="inline-start" /> : null}
              {status === "saved"
                ? "保存済み"
                : canMarkDailyInputRead(status)
                  ? "既読にする"
                  : "既読"}
            </Button>
          ) : null}
          {showSave ? (
            <Button type="button" disabled={pending} onClick={onSave}>
              {pending ? <Spinner data-icon="inline-start" /> : null}
              保存
            </Button>
          ) : null}
          {showUnsave ? (
            <Button
              type="button"
              variant="outline"
              disabled={pending}
              onClick={onUnsave}
            >
              {pending ? <Spinner data-icon="inline-start" /> : null}
              保存から外す
            </Button>
          ) : null}
        </CardFooter>
      ) : null}
    </Card>
  );
}
