import { Link, useParams } from "react-router";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from "@/components/ui/empty";
import { Skeleton } from "@/components/ui/skeleton";
import ErrorMessage from "@/components/ui/ErrorMessage";
import DailyInputNav from "./DailyInputNav";
import InputCard from "./InputCard";
import {
  useDailyInputTopicsQuery,
  useDailyInputsQuery,
  useUnsaveDailyInputMutation,
} from "./api/useDailyInput";
import { dailyInputErrorMessage } from "./dailyInputErrorMessage";

export function DailyInputSavedTopicList() {
  const topicsQuery = useDailyInputTopicsQuery({
    includeDisabledWithSaved: true,
  });
  const topics = topicsQuery.data?.topics ?? [];

  return (
    <div className="space-y-6">
      <div className="space-y-2">
        <h1 className="text-2xl font-bold">デイリーインプット</h1>
        <DailyInputNav />
        <h2 className="text-lg font-semibold">保存済み</h2>
      </div>

      {topicsQuery.isPending ? (
        <Skeleton className="h-24 w-full" />
      ) : topicsQuery.isError ? (
        <ErrorMessage>{dailyInputErrorMessage(topicsQuery.error)}</ErrorMessage>
      ) : topics.length === 0 ? (
        <Empty>
          <EmptyHeader>
            <EmptyTitle>保存済みはまだありません</EmptyTitle>
            <EmptyDescription>
              トピック詳細やアーカイブから保存できます。
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : (
        <ul className="divide-y rounded-xl border">
          {topics.map((topic) => (
            <li key={topic.id}>
              <Link
                to={`/daily-input/saved/${topic.id}`}
                className="hover:bg-muted/50 block p-4"
              >
                <p className="font-medium">{topic.title}</p>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function DailyInputSavedTopicDetail() {
  const { topicId } = useParams<{ topicId: string }>();
  const resolvedTopicId = topicId ?? "";
  const inputsQuery = useDailyInputsQuery("saved", {
    topicId: resolvedTopicId,
  });
  const unsaveMutation = useUnsaveDailyInputMutation();
  const inputs = inputsQuery.data?.inputs ?? [];
  const title = inputs[0]?.topicTitle ?? "保存済み";

  return (
    <div className="space-y-6">
      <div className="space-y-2">
        <Link
          to="/daily-input/saved"
          className="text-muted-foreground hover:text-foreground inline-block text-sm"
        >
          ← 保存済み一覧
        </Link>
        <h1 className="text-2xl font-bold">{title}</h1>
        <DailyInputNav />
      </div>

      {inputsQuery.isPending ? (
        <Skeleton className="h-32 w-full" />
      ) : inputsQuery.isError ? (
        <ErrorMessage>{dailyInputErrorMessage(inputsQuery.error)}</ErrorMessage>
      ) : inputs.length === 0 ? (
        <p className="text-muted-foreground text-sm">
          保存済みの生成物がありません。
        </p>
      ) : (
        <div className="space-y-4">
          {inputs.map((input) => (
            <InputCard
              key={input.id}
              input={input}
              pending={unsaveMutation.variables === input.id}
              onUnsave={() => void unsaveMutation.mutateAsync(input.id)}
            />
          ))}
        </div>
      )}
    </div>
  );
}
