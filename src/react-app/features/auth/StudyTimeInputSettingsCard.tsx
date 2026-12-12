/**
 * マイページ用の学習日時・時刻入力方式設定。
 */
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Spinner } from "@/components/ui/spinner";
import type { StudyTimeInput, User } from "@shared/schemas";
import { useUpdateStudyTimeInputMutation } from "./api/useAuth";

interface StudyTimeInputSettingsCardProps {
  user: User;
}

function isStudyTimeInput(value: unknown): value is StudyTimeInput {
  return value === "scroll" || value === "analog";
}

export default function StudyTimeInputSettingsCard({
  user,
}: StudyTimeInputSettingsCardProps) {
  const mutation = useUpdateStudyTimeInputMutation();

  return (
    <Card>
      <CardHeader>
        <CardTitle>学習日時の時刻入力</CardTitle>
        <CardDescription>
          学習記録の日時ダイアログで、時刻を選ぶ方法を切り替えられます。
        </CardDescription>
      </CardHeader>
      <CardContent>
        <RadioGroup
          aria-label="学習日時の時刻入力方式"
          className="flex flex-col gap-2"
          value={user.studyTimeInput}
          disabled={mutation.isPending}
          onValueChange={(value) => {
            if (!isStudyTimeInput(value) || value === user.studyTimeInput)
              return;
            mutation.mutate({ studyTimeInput: value });
          }}
        >
          <RadioGroupItem value="scroll">スクロールで選択</RadioGroupItem>
          <RadioGroupItem value="analog">アナログ時計で選択</RadioGroupItem>
        </RadioGroup>
        {mutation.isPending ? (
          <div className="text-muted-foreground mt-2 flex items-center gap-2 text-sm">
            <Spinner className="size-4" />
            保存中…
          </div>
        ) : null}
      </CardContent>
    </Card>
  );
}
