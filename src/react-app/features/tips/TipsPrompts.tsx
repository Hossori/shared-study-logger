/**
 * 有効な tip prompt の作成・編集・削除。削除は無効化。
 */
import { useState } from "react";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from "@/components/ui/empty";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import ErrorMessage from "@/components/ui/ErrorMessage";
import { useConfirm } from "@/components/useConfirm";
import { resetMutationIfIdle } from "@/lib/resetMutationIfIdle";
import {
  useCreateTipPromptMutation,
  useDeleteTipPromptMutation,
  useTipPromptsQuery,
  useUpdateTipPromptMutation,
} from "./api/useTips";
import TipPromptForm from "./TipPromptForm";
import TipsNav from "./TipsNav";
import { tipsErrorMessage } from "./tipsErrorMessage";

const TIPS_ENABLED_PROMPT_LIMIT = 3;

export default function TipsPrompts() {
  const confirm = useConfirm();
  const promptsQuery = useTipPromptsQuery();
  const createMutation = useCreateTipPromptMutation();
  const updateMutation = useUpdateTipPromptMutation();
  const deleteMutation = useDeleteTipPromptMutation();
  const [formKey, setFormKey] = useState(0);
  const [editingId, setEditingId] = useState<string | null>(null);

  const prompts = promptsQuery.data?.prompts ?? [];
  const actionError =
    createMutation.error ?? updateMutation.error ?? deleteMutation.error;

  const handleDelete = async (promptId: string, title: string) => {
    const ok = await confirm({
      title: "prompt を削除",
      message: `「${title}」を削除しますか？未読と期限内の既読は消え、保存済みは残ります。`,
      confirmLabel: "削除",
      variant: "danger",
    });
    if (!ok) return;
    resetMutationIfIdle(createMutation);
    resetMutationIfIdle(updateMutation);
    deleteMutation.mutate(promptId);
    if (editingId === promptId) {
      setEditingId(null);
    }
  };

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h2 className="text-xl font-bold">prompt 管理</h2>
        <p className="text-muted-foreground mt-1 text-sm">
          有効な prompt は 3 件までです。削除すると再有効化はできません。
        </p>
      </div>
      <TipsNav />

      {promptsQuery.error ? (
        <ErrorMessage>{tipsErrorMessage(promptsQuery.error)}</ErrorMessage>
      ) : null}
      {actionError ? (
        <ErrorMessage>{tipsErrorMessage(actionError)}</ErrorMessage>
      ) : null}

      {promptsQuery.isLoading ? (
        <Skeleton className="h-32 w-full" />
      ) : prompts.length === 0 ? (
        <Empty className="border">
          <EmptyHeader>
            <EmptyTitle>まだ prompt がありません</EmptyTitle>
            <EmptyDescription>下のフォームから追加できます。</EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : (
        prompts.map((prompt) => (
          <Card key={prompt.id}>
            <CardHeader>
              <CardTitle>{prompt.title}</CardTitle>
              <CardDescription>
                未読 {prompt.unreadCount} 件
                {prompt.lockedToday ? " / 今日の生成は完了" : ""}
                {prompt.canRetry ? " / 再試行できます" : ""}
              </CardDescription>
            </CardHeader>
            <CardContent className="flex flex-col gap-3">
              {editingId === prompt.id ? (
                <TipPromptForm
                  idPrefix={`tips-edit-${prompt.id}`}
                  mode="edit"
                  submitLabel="保存"
                  pendingLabel="保存中…"
                  initialTitle={prompt.title}
                  initialPrompt={prompt.prompt}
                  pending={
                    updateMutation.isPending &&
                    updateMutation.variables?.promptId === prompt.id
                  }
                  onSubmit={(value) => {
                    updateMutation.mutate(
                      { promptId: prompt.id, input: value },
                      { onSuccess: () => setEditingId(null) },
                    );
                  }}
                />
              ) : (
                <p className="text-sm whitespace-pre-wrap">{prompt.prompt}</p>
              )}
              <div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() =>
                    setEditingId((current) =>
                      current === prompt.id ? null : prompt.id,
                    )
                  }
                >
                  {editingId === prompt.id ? "編集をやめる" : "編集"}
                </Button>
                <Button
                  type="button"
                  variant="destructive"
                  disabled={deleteMutation.isPending}
                  onClick={() => {
                    void handleDelete(prompt.id, prompt.title);
                  }}
                >
                  {deleteMutation.isPending &&
                  deleteMutation.variables === prompt.id ? (
                    <>
                      <Spinner data-icon="inline-start" />
                      削除中…
                    </>
                  ) : (
                    "削除"
                  )}
                </Button>
              </div>
            </CardContent>
          </Card>
        ))
      )}

      {prompts.length < TIPS_ENABLED_PROMPT_LIMIT ? (
        <Card>
          <CardHeader>
            <CardTitle>prompt を追加</CardTitle>
            <CardDescription>
              題名は 40 文字、本文は 500 文字までです。
            </CardDescription>
          </CardHeader>
          <CardContent>
            <TipPromptForm
              key={formKey}
              idPrefix="tips-prompts-create"
              submitLabel="追加"
              pendingLabel="追加中…"
              pending={createMutation.isPending}
              onSubmit={(value) => {
                createMutation.mutate(value, {
                  onSuccess: () => setFormKey((key) => key + 1),
                });
              }}
            />
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}
