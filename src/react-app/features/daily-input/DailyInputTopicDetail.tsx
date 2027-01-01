import { Link } from "react-router";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import ErrorMessage from "@/components/ui/ErrorMessage";
import { Spinner } from "@/components/ui/spinner";
import { resetMutationIfIdle } from "@/lib/resetMutationIfIdle";
import DailyInputNav from "./DailyInputNav";
import InputCard from "./InputCard";
import { useEffect } from "react";
import type { Query } from "@tanstack/react-query";
import type { DailyInputTopicResponse } from "@shared/schemas";
import {
  useDailyInputTopicInputsQuery,
  useDailyInputTopicQuery,
  useMarkDailyInputReadMutation,
  useRetryDailyInputTopicMutation,
  useSaveDailyInputMutation,
} from "./api/useDailyInput";
import { dailyInputErrorMessage } from "./dailyInputErrorMessage";
import {
  clearDailyInputGenerationWaiting,
  isDailyInputGenerationWaiting,
  markDailyInputGenerationWaiting,
} from "./generationWait";

const GENERATION_POLL_MS = 2000;

function dailyInputTopicGenerationPollInterval(topicId: string) {
  return (query: Query<DailyInputTopicResponse, Error>) => {
    const topic = query.state.data?.topic;
    const waiting =
      isDailyInputGenerationWaiting(topicId) &&
      !(topic?.lockedToday || topic?.canRetry);
    return waiting ? GENERATION_POLL_MS : false;
  };
}

interface DailyInputTopicDetailProps {
  topicId: string;
}

export default function DailyInputTopicDetail({
  topicId,
}: DailyInputTopicDetailProps) {
  const topicPollInterval = dailyInputTopicGenerationPollInterval(topicId);
  const inputsPollInterval = isDailyInputGenerationWaiting(topicId)
    ? GENERATION_POLL_MS
    : false;

  const topicQuery = useDailyInputTopicQuery(topicId, {
    refetchInterval: topicPollInterval,
  });
  const inputsQuery = useDailyInputTopicInputsQuery(topicId, {
    refetchInterval: inputsPollInterval,
  });

  useEffect(() => {
    const topic = topicQuery.data?.topic;
    if (topic && (topic.lockedToday || topic.canRetry)) {
      clearDailyInputGenerationWaiting(topicId);
    }
  }, [topicId, topicQuery.data?.topic]);

  const readMutation = useMarkDailyInputReadMutation();
  const saveMutation = useSaveDailyInputMutation();
  const retryMutation = useRetryDailyInputTopicMutation();

  const topic = topicQuery.data?.topic;
  const inputs = inputsQuery.data?.inputs ?? [];
  const pendingId =
    readMutation.variables ??
    saveMutation.variables ??
    (retryMutation.isPending ? "retry" : null);

  if (topicQuery.isPending) {
    return <Skeleton className="h-40 w-full" />;
  }

  if (topicQuery.isError || !topic) {
    return (
      <div className="space-y-4">
        <ErrorMessage>{dailyInputErrorMessage(topicQuery.error)}</ErrorMessage>
        <Link
          to="/daily-input"
          className="border-input bg-background hover:bg-muted inline-flex h-9 items-center rounded-md border px-3 text-sm"
        >
          トピック一覧へ
        </Link>
      </div>
    );
  }

  if (!topic.enabled) {
    return (
      <div className="space-y-4">
        <p className="text-muted-foreground text-sm">
          このトピックは無効化されています。
        </p>
        <Link to="/daily-input" className="text-primary text-sm underline">
          トピック一覧へ
        </Link>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="space-y-2">
        <Link
          to="/daily-input"
          className="text-muted-foreground hover:text-foreground inline-block text-sm"
        >
          ← トピック一覧
        </Link>
        <h1 className="text-2xl font-bold">{topic.title}</h1>
        <p className="text-muted-foreground text-sm whitespace-pre-wrap">
          {topic.content}
        </p>
        <DailyInputNav />
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <p className="text-muted-foreground text-sm">
          現行 {topic.currentCount} 件
          {topic.lockedToday ? " · 本日の生成は完了しています" : ""}
        </p>
        {topic.canRetry ? (
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={retryMutation.isPending}
            onClick={() => {
              resetMutationIfIdle(retryMutation);
              markDailyInputGenerationWaiting(topicId);
              void retryMutation.mutateAsync(topicId);
            }}
          >
            {retryMutation.isPending ? (
              <Spinner data-icon="inline-start" />
            ) : null}
            再試行
          </Button>
        ) : null}
      </div>

      {inputsQuery.isError ? (
        <ErrorMessage>{dailyInputErrorMessage(inputsQuery.error)}</ErrorMessage>
      ) : inputs.length === 0 ? (
        <p className="text-muted-foreground text-sm">
          まだ生成物がありません。生成が終わるまで少しお待ちください。
        </p>
      ) : (
        <div className="space-y-4">
          {inputs.map((input) => (
            <InputCard
              key={input.id}
              input={input}
              pending={pendingId === input.id}
              readDisabled={input.status === "read"}
              onRead={() => {
                if (input.status === "unread") {
                  void readMutation.mutateAsync(input.id);
                }
              }}
              onSave={() => void saveMutation.mutateAsync(input.id)}
            />
          ))}
        </div>
      )}

      {retryMutation.isError ? (
        <ErrorMessage>
          {dailyInputErrorMessage(retryMutation.error)}
        </ErrorMessage>
      ) : null}
    </div>
  );
}
