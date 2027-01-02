import type { DailyInput } from "@shared/schemas";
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
  readDisabled?: boolean;
  showSavedLabel?: boolean;
  onRead?: () => void;
  onSave?: () => void;
  onUnsave?: () => void;
}

export default function InputCard({
  input,
  pending = false,
  readDisabled = false,
  showSavedLabel = false,
  onRead,
  onSave,
  onUnsave,
}: InputCardProps) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>{input.title}</CardTitle>
      </CardHeader>
      <CardContent>
        <InputBody body={input.body} />
      </CardContent>
      {onRead || onSave || onUnsave ? (
        <CardFooter className="flex flex-wrap gap-2">
          {onRead ? (
            <Button
              type="button"
              variant="outline"
              disabled={pending || readDisabled}
              onClick={onRead}
            >
              {pending ? <Spinner data-icon="inline-start" /> : null}
              {showSavedLabel
                ? "保存済み"
                : readDisabled
                  ? "既読"
                  : "既読にする"}
            </Button>
          ) : null}
          {onSave ? (
            <Button type="button" disabled={pending} onClick={onSave}>
              {pending ? <Spinner data-icon="inline-start" /> : null}
              保存
            </Button>
          ) : null}
          {onUnsave ? (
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
