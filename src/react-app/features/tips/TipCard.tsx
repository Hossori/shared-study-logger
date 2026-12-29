import type { DailyTip } from "@shared/schemas";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Spinner } from "@/components/ui/spinner";
import TipBody from "./TipBody";

interface TipCardProps {
  tip: DailyTip;
  pending?: boolean;
  onRead?: () => void;
  onSave?: () => void;
  onUnsave?: () => void;
}

export default function TipCard({
  tip,
  pending = false,
  onRead,
  onSave,
  onUnsave,
}: TipCardProps) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>{tip.title}</CardTitle>
      </CardHeader>
      <CardContent>
        <TipBody body={tip.body} />
      </CardContent>
      {onRead || onSave || onUnsave ? (
        <CardFooter className="flex flex-wrap gap-2">
          {onRead ? (
            <Button
              type="button"
              variant="outline"
              disabled={pending}
              onClick={onRead}
            >
              {pending ? <Spinner data-icon="inline-start" /> : null}
              既読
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
              保存を解除
            </Button>
          ) : null}
        </CardFooter>
      ) : null}
    </Card>
  );
}
