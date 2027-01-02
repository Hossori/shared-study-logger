import { Link } from "react-router";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import ErrorMessage from "@/components/ui/ErrorMessage";
import { Spinner } from "@/components/ui/spinner";
import { resetMutationIfIdle } from "@/lib/resetMutationIfIdle";
import GenerationSlotPlaceholder from "./GenerationSlotPlaceholder";
import InputCard from "./InputCard";
import { DAILY_INPUT_UNREAD_SET_SIZE } from "@shared/daily-input";
import {
  canMarkDailyInputRead,
  canSaveDailyInput,
  type DailyInputLifecycleStatus,
} from "@shared/daily-input-lifecycle";
import { useCallback, useEffect, useRef } from "react";
import {
  dailyInputQueryKeys,
  useDailyInputTopicInputsQuery,
  useDailyInputTopicQuery,
  useMarkDailyInputReadMutation,
  useRetryDailyInputTopicMutation,
  useSaveDailyInputMutation,
} from "./api/useDailyInput";
import { useQueryClient } from "@tanstack/react-query";
import type { DailyInputTopicResponse } from "@shared/schemas";
import { dailyInputErrorMessage } from "./dailyInputErrorMessage";
import {
  clearDailyInputGenerationWaiting,
  isDailyInputGenerationWaiting,
  markDailyInputGenerationWaiting,
} from "./generationWait";
import {
  dailyInputGenerationPollIntervalMs,
  shouldEndDailyInputGenerationWait,
} from "./generationPoll";
import { useDailyInputGenerationWaiting } from "./useDailyInputGenerationWaiting";
import type { DailyInputTopic } from "@shared/schemas";

interface DailyInputTopicDetailProps {
  topicId: string;
}

export default function DailyInputTopicDetail({
  topicId,
}: DailyInputTopicDetailProps) {
  const queryClient = useQueryClient();
  const waitingGeneration = useDailyInputGenerationWaiting(topicId);
  const generationRefetchIntervalMs = (): number | false => {
    const topic = queryClient.getQueryData<DailyInputTopicResponse>(
      dailyInputQueryKeys.topic(topicId),
    )?.topic;
    return dailyInputGenerationPollIntervalMs(
      isDailyInputGenerationWaiting(topicId) ||
        Boolean(topic?.generationInProgress),
    );
  };

  const awaitingRetryOutcomeRef = useRef(false);
  const baselineRef = useRef<{
    updatedAt: string;
    currentCount: number;
  } | null>(null);

  const topicQuery = useDailyInputTopicQuery(topicId, {
    refetchInterval: generationRefetchIntervalMs,
  });
  const inputsQuery = useDailyInputTopicInputsQuery(topicId, {
    refetchInterval: generationRefetchIntervalMs,
  });

  const topic = topicQuery.data?.topic;

  const clearGenerationWait = useCallback(() => {
    clearDailyInputGenerationWaiting(topicId);
    awaitingRetryOutcomeRef.current = false;
    baselineRef.current = null;
  }, [topicId]);

  const beginRetryGenerationWait = (current: DailyInputTopic) => {
    markDailyInputGenerationWaiting(topicId);
    awaitingRetryOutcomeRef.current = true;
    baselineRef.current = {
      updatedAt: current.updatedAt,
      currentCount: current.currentCount,
    };
  };

  useEffect(() => {
    if (!topic || !waitingGeneration) {
      return;
    }
    if (
      shouldEndDailyInputGenerationWait(topic, {
        waiting: waitingGeneration,
        awaitingRetryOutcome: awaitingRetryOutcomeRef.current,
        baseline: baselineRef.current,
      })
    ) {
      clearGenerationWait();
    }
  }, [topic, waitingGeneration, clearGenerationWait]);

  const readMutation = useMarkDailyInputReadMutation();
  const saveMutation = useSaveDailyInputMutation();
  const retryMutation = useRetryDailyInputTopicMutation();

  const inputs = inputsQuery.data?.inputs ?? [];
  const pendingId =
    (readMutation.isPending ? readMutation.variables : null) ??
    (saveMutation.isPending ? saveMutation.variables : null) ??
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

  const disabledTopic = !topic.enabled;

  const unreadCount = inputs.filter(
    (input) => input.status === "unread",
  ).length;
  const slotGenerating =
    topic.generationInProgress || waitingGeneration || retryMutation.isPending;
  const showEmptySlots =
    unreadCount < DAILY_INPUT_UNREAD_SET_SIZE &&
    (slotGenerating || topic.canRetry || waitingGeneration);
  const emptySlotCount = showEmptySlots
    ? DAILY_INPUT_UNREAD_SET_SIZE - unreadCount
    : 0;

  return (
    <div className="space-y-6">
      <div className="space-y-2">
        <Link
          to="/daily-input"
          className="text-muted-foreground hover:text-foreground inline-block text-sm"
        >
          ← トピック一覧
        </Link>
        <h1 className="text-2xl font-bold">
          {disabledTopic ? "削除済みトピック" : topic.title}
        </h1>
        {disabledTopic ? (
          <p className="text-muted-foreground text-sm">
            トピック名: {topic.title}
          </p>
        ) : null}
        <p className="text-muted-foreground text-sm whitespace-pre-wrap">
          {topic.content}
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <p className="text-muted-foreground text-sm">
          現行 {topic.currentCount} 件
          {topic.lockedToday ? " · 本日の生成は完了しています" : ""}
        </p>
        {!disabledTopic && topic.canRetry ? (
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={retryMutation.isPending}
            onClick={() => {
              resetMutationIfIdle(retryMutation);
              beginRetryGenerationWait(topic);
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
      ) : inputs.length === 0 && emptySlotCount === 0 ? (
        <p className="text-muted-foreground text-sm">
          {disabledTopic
            ? "このトピックに表示する生成物はありません。"
            : "まだ生成物がありません。生成が終わるまで少しお待ちください。"}
        </p>
      ) : (
        <div className="space-y-4">
          {inputs.map((input) => (
            <InputCard
              key={input.id}
              input={input}
              pending={pendingId === input.id}
              onRead={
                !disabledTopic &&
                canMarkDailyInputRead(input.status as DailyInputLifecycleStatus)
                  ? () => void readMutation.mutateAsync(input.id)
                  : undefined
              }
              onSave={
                disabledTopic ||
                !canSaveDailyInput(input.status as DailyInputLifecycleStatus)
                  ? undefined
                  : () => void saveMutation.mutateAsync(input.id)
              }
            />
          ))}
          {Array.from({ length: emptySlotCount }, (_, index) => (
            <GenerationSlotPlaceholder
              key={`slot-${index}`}
              generating={slotGenerating}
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
