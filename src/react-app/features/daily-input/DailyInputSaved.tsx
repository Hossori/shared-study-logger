import { Link } from "react-router";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from "@/components/ui/empty";
import { Skeleton } from "@/components/ui/skeleton";
import ErrorMessage from "@/components/ui/ErrorMessage";
import InputCard from "./InputCard";
import { resolveDailyInputTopicTitle } from "@shared/daily-input-lifecycle";
import {
  useDailyInputsQuery,
  useUnsaveDailyInputMutation,
} from "./api/useDailyInput";
import { dailyInputErrorMessage } from "./dailyInputErrorMessage";

export function DailyInputSavedTopicList() {
  const savedQuery = useDailyInputsQuery("saved");
  const unsaveMutation = useUnsaveDailyInputMutation();
  const inputs = savedQuery.data?.inputs ?? [];

  return (
    <div className="space-y-6">
      <div className="space-y-2">
        <Link
          to="/daily-input"
          className="text-muted-foreground hover:text-foreground inline-block text-sm"
        >
          ← トピック一覧
        </Link>
        <h1 className="text-2xl font-bold">保存済み</h1>
      </div>

      {savedQuery.isPending ? (
        <Skeleton className="h-32 w-full" />
      ) : savedQuery.isError ? (
        <ErrorMessage>{dailyInputErrorMessage(savedQuery.error)}</ErrorMessage>
      ) : inputs.length === 0 ? (
        <Empty>
          <EmptyHeader>
            <EmptyTitle>保存済みはまだありません</EmptyTitle>
            <EmptyDescription>
              トピック詳細やアーカイブから保存できます。
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : (
        <ul className="space-y-4">
          {inputs.map((input) => (
            <li
              key={input.id}
              className="space-y-2 rounded-xl border p-4 shadow-sm"
            >
              <p className="text-muted-foreground text-sm">
                {resolveDailyInputTopicTitle(input.topicTitle)}
              </p>
              <InputCard
                input={input}
                pending={
                  unsaveMutation.isPending &&
                  unsaveMutation.variables === input.id
                }
                onUnsave={() => void unsaveMutation.mutateAsync(input.id)}
              />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
