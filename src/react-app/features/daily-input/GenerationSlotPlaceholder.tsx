import { Card, CardContent } from "@/components/ui/card";
import { Spinner } from "@/components/ui/spinner";

interface GenerationSlotPlaceholderProps {
  generating: boolean;
}

export default function GenerationSlotPlaceholder({
  generating,
}: GenerationSlotPlaceholderProps) {
  return (
    <Card className="border-dashed">
      <CardContent className="text-muted-foreground flex min-h-[4.5rem] items-center justify-center py-6 text-sm">
        {generating ? (
          <>
            <Spinner data-icon="inline-start" />
            生成中…
          </>
        ) : (
          "未読の枠"
        )}
      </CardContent>
    </Card>
  );
}
