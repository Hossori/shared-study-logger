import type { DailyInput } from "@shared/schemas";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from "@/components/ui/empty";
import { Skeleton } from "@/components/ui/skeleton";
import ErrorMessage from "@/components/ui/ErrorMessage";
import { Link } from "react-router";
import InputBody from "./InputBody";
import { archiveDeletionLabel } from "./archiveRetentionLabel";
import {
  useDailyInputsQuery,
  useSaveDailyInputMutation,
} from "./api/useDailyInput";
import { dailyInputErrorMessage } from "./dailyInputErrorMessage";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";

export default function DailyInputArchive() {
  const archiveQuery = useDailyInputsQuery("read");
  const saveMutation = useSaveDailyInputMutation();
  const inputs = archiveQuery.data?.inputs ?? [];

  return (
    <div className="space-y-6">
      <div className="space-y-2">
        <Link
          to="/daily-input"
          className="text-muted-foreground hover:text-foreground inline-block text-sm"
        >
          ← トピック一覧
        </Link>
        <h1 className="text-2xl font-bold">アーカイブ</h1>
      </div>

      {archiveQuery.isPending ? (
        <Skeleton className="h-32 w-full" />
      ) : archiveQuery.isError ? (
        <ErrorMessage>
          {dailyInputErrorMessage(archiveQuery.error)}
        </ErrorMessage>
      ) : inputs.length === 0 ? (
        <Empty>
          <EmptyHeader>
            <EmptyTitle>アーカイブは空です</EmptyTitle>
            <EmptyDescription>
              既読の生成物は次の生成後にここへ移ります。
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : (
        <ul className="space-y-4">
          {inputs.map((input) => (
            <ArchiveRow
              key={input.id}
              input={input}
              pending={saveMutation.variables === input.id}
              onSave={() => void saveMutation.mutateAsync(input.id)}
            />
          ))}
        </ul>
      )}
    </div>
  );
}

function ArchiveRow({
  input,
  pending,
  onSave,
}: {
  input: DailyInput;
  pending: boolean;
  onSave: () => void;
}) {
  const topicName = input.topicTitle ?? "（トピック不明）";
  return (
    <li className="space-y-3 rounded-xl border p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <p className="text-muted-foreground text-sm">{topicName}</p>
        <p className="text-muted-foreground text-xs">
          {archiveDeletionLabel(input.archivedAt)}
        </p>
      </div>
      <div>
        <p className="font-medium">{input.title}</p>
        <InputBody body={input.body} />
      </div>
      <Button type="button" size="sm" disabled={pending} onClick={onSave}>
        {pending ? <Spinner data-icon="inline-start" /> : null}
        保存
      </Button>
    </li>
  );
}
