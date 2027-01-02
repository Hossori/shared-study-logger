import { useState } from "react";
import { Link } from "react-router";
import type { DailyInputTopic } from "@shared/schemas";
import { DAILY_INPUT_MAX_ENABLED_TOPICS } from "@shared/daily-input";
import { Button } from "@/components/ui/button";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from "@/components/ui/empty";
import { Skeleton } from "@/components/ui/skeleton";
import ErrorMessage from "@/components/ui/ErrorMessage";
import { useConfirm } from "@/components/useConfirm";
import { resetMutationIfIdle } from "@/lib/resetMutationIfIdle";
import DailyInputNav from "./DailyInputNav";
import { markDailyInputGenerationWaiting } from "./generationWait";
import TopicFormDialog from "./TopicFormDialog";
import {
  useCreateDailyInputTopicMutation,
  useDailyInputTopicsQuery,
  useDeleteDailyInputTopicMutation,
  useUpdateDailyInputTopicMutation,
} from "./api/useDailyInput";
import { dailyInputErrorMessage } from "./dailyInputErrorMessage";

const EMPTY_TOPICS: DailyInputTopic[] = [];

export default function DailyInputTopicList() {
  const topicsQuery = useDailyInputTopicsQuery();
  const createMutation = useCreateDailyInputTopicMutation();
  const updateMutation = useUpdateDailyInputTopicMutation();
  const deleteMutation = useDeleteDailyInputTopicMutation();
  const confirm = useConfirm();

  const [addOpen, setAddOpen] = useState(false);
  const [editTopic, setEditTopic] = useState<DailyInputTopic | null>(null);

  const topics = topicsQuery.data?.topics ?? EMPTY_TOPICS;
  const atLimit = topics.length >= DAILY_INPUT_MAX_ENABLED_TOPICS;

  const handleDelete = async (topic: DailyInputTopic) => {
    const ok = await confirm({
      title: "トピックを削除",
      message: `「${topic.title}」を削除しますか？保存済みの生成物は残ります。`,
      confirmLabel: "削除",
      variant: "danger",
    });
    if (!ok) return;
    try {
      await deleteMutation.mutateAsync(topic.id);
    } catch {
      /* toast via error UI */
    }
  };

  return (
    <div className="space-y-6">
      <div className="space-y-2">
        <h1 className="text-2xl font-bold">デイリーインプット</h1>
        <DailyInputNav />
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <Button
          type="button"
          disabled={atLimit || createMutation.isPending}
          onClick={() => {
            resetMutationIfIdle(createMutation);
            setAddOpen(true);
          }}
        >
          トピックを追加
        </Button>
        {atLimit ? (
          <p className="text-muted-foreground text-sm">
            有効なトピックは {DAILY_INPUT_MAX_ENABLED_TOPICS} 件までです。
          </p>
        ) : null}
      </div>

      {topicsQuery.isPending ? (
        <Skeleton className="h-24 w-full" />
      ) : topicsQuery.isError ? (
        <ErrorMessage>{dailyInputErrorMessage(topicsQuery.error)}</ErrorMessage>
      ) : topics.length === 0 ? (
        <Empty>
          <EmptyHeader>
            <EmptyTitle>まだトピックがありません</EmptyTitle>
            <EmptyDescription>
              「トピックを追加」から生成の指示を登録できます。
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : (
        <ul className="divide-y rounded-xl border">
          {topics.map((topic) => (
            <li
              key={topic.id}
              className="flex flex-col gap-2 p-4 sm:flex-row sm:items-center"
            >
              <Link
                to={`/daily-input/topics/${topic.id}`}
                className="hover:text-primary min-w-0 flex-1"
              >
                <p className="font-medium">{topic.title}</p>
                <p className="text-muted-foreground line-clamp-2 text-sm">
                  {topic.content}
                </p>
                <p className="text-muted-foreground mt-1 text-xs">
                  現行 {topic.currentCount} 件
                  {topic.lockedToday ? " · 本日の生成は完了" : ""}
                </p>
              </Link>
              <div className="flex shrink-0 gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    resetMutationIfIdle(updateMutation);
                    setEditTopic(topic);
                  }}
                >
                  編集
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => void handleDelete(topic)}
                >
                  削除
                </Button>
              </div>
            </li>
          ))}
        </ul>
      )}

      <TopicFormDialog
        key="add-topic"
        open={addOpen}
        onOpenChange={setAddOpen}
        title="トピックを追加"
        submitLabel="追加"
        titleFieldId="daily-input-create-title"
        contentFieldId="daily-input-create-content"
        pending={createMutation.isPending}
        error={
          createMutation.isError
            ? dailyInputErrorMessage(createMutation.error)
            : null
        }
        onSubmit={async (values) => {
          const created = await createMutation.mutateAsync(values);
          markDailyInputGenerationWaiting(created.topic.id);
          setAddOpen(false);
        }}
      />

      <TopicFormDialog
        key={editTopic?.id ?? "edit-topic"}
        open={editTopic !== null}
        onOpenChange={(open) => {
          if (!open) setEditTopic(null);
        }}
        title="トピックを編集"
        submitLabel="保存"
        initialTitle={editTopic?.title ?? ""}
        initialContent={editTopic?.content ?? ""}
        pending={updateMutation.isPending}
        error={
          updateMutation.isError
            ? dailyInputErrorMessage(updateMutation.error)
            : null
        }
        onSubmit={async (values) => {
          if (!editTopic) return;
          await updateMutation.mutateAsync({
            topicId: editTopic.id,
            input: values,
          });
          setEditTopic(null);
        }}
      />
    </div>
  );
}
