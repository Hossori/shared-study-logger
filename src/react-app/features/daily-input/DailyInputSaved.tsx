import { Link, useParams } from "react-router";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from "@/components/ui/empty";
import { Skeleton } from "@/components/ui/skeleton";
import ErrorMessage from "@/components/ui/ErrorMessage";
import InputCard from "./InputCard";
import {
  useDailyInputTopicsQuery,
  useDailyInputsQuery,
  useUnsaveDailyInputMutation,
} from "./api/useDailyInput";
import { DELETED_TOPIC_SAVED_SLUG } from "./deletedTopicSavedSlug";
import { dailyInputErrorMessage } from "./dailyInputErrorMessage";

export function DailyInputSavedTopicList() {
  const topicsQuery = useDailyInputTopicsQuery({
    includeDisabledWithSaved: true,
  });
  const savedQuery = useDailyInputsQuery("saved");
  const topics = topicsQuery.data?.topics ?? [];
  const hasDeletedTopicSaved = (savedQuery.data?.inputs ?? []).some(
    (input) => input.topicId == null,
  );
  const showEmpty =
    topics.length === 0 && !hasDeletedTopicSaved && !topicsQuery.isPending;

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

      {topicsQuery.isPending ? (
        <Skeleton className="h-24 w-full" />
      ) : topicsQuery.isError ? (
        <ErrorMessage>{dailyInputErrorMessage(topicsQuery.error)}</ErrorMessage>
      ) : showEmpty ? (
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
          {hasDeletedTopicSaved ? (
            <li>
              <Link
                to={`/daily-input/saved/${DELETED_TOPIC_SAVED_SLUG}`}
                className="hover:bg-muted/50 block p-4"
              >
                <p className="font-medium">削除済みトピック</p>
              </Link>
            </li>
          ) : null}
        </ul>
      )}
    </div>
  );
}

export function DailyInputSavedTopicDetail() {
  const { topicId } = useParams<{ topicId: string }>();
  const resolvedTopicId = topicId ?? "";
  const isDeletedTopic = resolvedTopicId === DELETED_TOPIC_SAVED_SLUG;
  const inputsQuery = useDailyInputsQuery("saved", {
    topicId: isDeletedTopic ? undefined : resolvedTopicId,
  });
  const unsaveMutation = useUnsaveDailyInputMutation();
  const allSaved = inputsQuery.data?.inputs ?? [];
  const inputs = isDeletedTopic
    ? allSaved.filter((input) => input.topicId == null)
    : allSaved;
  const title = isDeletedTopic
    ? "削除済みトピック"
    : (inputs[0]?.topicTitle ?? "保存済み");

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
