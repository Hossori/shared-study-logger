/**
 * 当日の未読 tips。prompt ごとに全文表示し、既読・保存・再試行ができる。
 */
import { useMemo, useState } from "react";
import { Link } from "react-router";
import type { DailyTip, TipPrompt } from "@shared/schemas";
import { Button } from "@/components/ui/button";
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
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import ErrorMessage from "@/components/ui/ErrorMessage";
import { resetMutationIfIdle } from "@/lib/resetMutationIfIdle";
import {
  useCreateTipPromptMutation,
  useDailyTipsQuery,
  useMarkTipReadMutation,
  useRetryTipPromptMutation,
  useSaveTipMutation,
  useTipPromptsQuery,
} from "./api/useTips";
import TipCard from "./TipCard";
import TipPromptForm from "./TipPromptForm";
import TipsNav from "./TipsNav";
import { tipsErrorMessage } from "./tipsErrorMessage";

const TIPS_ENABLED_PROMPT_LIMIT = 3;
const GENERATION_POLL_MS = 2000;
const EMPTY_PROMPTS: TipPrompt[] = [];
const EMPTY_TIPS: DailyTip[] = [];

function promptStatusLabel(prompt: TipPrompt, fetching: boolean): string {
  if (prompt.canRetry && fetching) {
    return "生成中…";
  }
  if (prompt.lockedToday) {
    return `今日の生成は完了しています（未読 ${prompt.unreadCount} 件）`;
  }
  if (prompt.canRetry) {
    return `未読 ${prompt.unreadCount} 件。生成が足りないときは再試行できます。`;
  }
  return `未読 ${prompt.unreadCount} 件`;
}

function shouldPollPrompts(prompts: TipPrompt[] | undefined): boolean {
  return (prompts ?? EMPTY_PROMPTS).some((prompt) => prompt.canRetry);
}

export default function TipsToday() {
  const promptsQuery = useTipPromptsQuery({
    refetchInterval: (query) =>
      shouldPollPrompts(query.state.data?.prompts) ? GENERATION_POLL_MS : false,
  });
  const tipsQuery = useDailyTipsQuery("unread", {
    refetchInterval: () =>
      shouldPollPrompts(promptsQuery.data?.prompts)
        ? GENERATION_POLL_MS
        : false,
  });
  const createMutation = useCreateTipPromptMutation();
  const retryMutation = useRetryTipPromptMutation();
  const readMutation = useMarkTipReadMutation();
  const saveMutation = useSaveTipMutation();
  const [formKey, setFormKey] = useState(0);

  const prompts = promptsQuery.data?.prompts ?? EMPTY_PROMPTS;
  const tips = tipsQuery.data?.tips ?? EMPTY_TIPS;
  const fetching = promptsQuery.isFetching || tipsQuery.isFetching;

  const tipsByPrompt = useMemo(() => {
    const grouped = new Map<string, DailyTip[]>();
    for (const tip of tips) {
      const key = tip.promptId ?? "";
      const list = grouped.get(key) ?? [];
      list.push(tip);
      grouped.set(key, list);
    }
    return grouped;
  }, [tips]);

  const pendingTipId =
    (readMutation.isPending ? readMutation.variables : null) ??
    (saveMutation.isPending ? saveMutation.variables : null);

  const loadError = promptsQuery.error ?? tipsQuery.error;
  const actionError =
    createMutation.error ??
    retryMutation.error ??
    readMutation.error ??
    saveMutation.error;

  if (promptsQuery.isLoading || tipsQuery.isLoading) {
    return (
      <div className="flex flex-col gap-4">
        <TipsNav />
        <Skeleton className="h-8 w-40" />
        <Skeleton className="h-32 w-full" />
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h2 className="text-xl font-bold">今日の tips</h2>
        <p className="text-muted-foreground mt-1 text-sm">
          未読の tips を prompt ごとに表示します。
        </p>
      </div>
      <TipsNav />

      {loadError ? (
        <ErrorMessage>{tipsErrorMessage(loadError)}</ErrorMessage>
      ) : null}
      {actionError ? (
        <ErrorMessage>{tipsErrorMessage(actionError)}</ErrorMessage>
      ) : null}

      {prompts.length === 0 ? (
        <Empty className="border">
          <EmptyHeader>
            <EmptyTitle>まだ prompt がありません</EmptyTitle>
            <EmptyDescription>
              学習したい内容の prompt を追加すると、毎日 tips が届きます。
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : (
        prompts.map((prompt) => {
          const promptTips = tipsByPrompt.get(prompt.id) ?? [];
          return (
            <Card key={prompt.id}>
              <CardHeader>
                <CardTitle>{prompt.title}</CardTitle>
                <CardDescription>
                  {promptStatusLabel(prompt, fetching)}
                </CardDescription>
              </CardHeader>
              <CardContent className="flex flex-col gap-3">
                {promptTips.length === 0 ? (
                  <p className="text-muted-foreground text-sm">
                    この prompt の未読 tips はありません。
                  </p>
                ) : (
                  promptTips.map((tip) => (
                    <TipCard
                      key={tip.id}
                      tip={tip}
                      pending={pendingTipId === tip.id}
                      onRead={() => {
                        resetMutationIfIdle(saveMutation);
                        readMutation.mutate(tip.id);
                      }}
                      onSave={() => {
                        resetMutationIfIdle(readMutation);
                        saveMutation.mutate(tip.id);
                      }}
                    />
                  ))
                )}
                {prompt.canRetry ? (
                  <Button
                    type="button"
                    variant="outline"
                    disabled={retryMutation.isPending}
                    onClick={() => {
                      retryMutation.mutate(prompt.id);
                    }}
                  >
                    {retryMutation.isPending &&
                    retryMutation.variables === prompt.id ? (
                      <>
                        <Spinner data-icon="inline-start" />
                        再試行中…
                      </>
                    ) : (
                      "再試行"
                    )}
                  </Button>
                ) : null}
              </CardContent>
            </Card>
          );
        })
      )}

      {(tipsByPrompt.get("") ?? []).length > 0 ? (
        <section className="flex flex-col gap-3">
          <h3 className="font-medium">その他の未読</h3>
          {(tipsByPrompt.get("") ?? []).map((tip) => (
            <TipCard
              key={tip.id}
              tip={tip}
              pending={pendingTipId === tip.id}
              onRead={() => readMutation.mutate(tip.id)}
              onSave={() => saveMutation.mutate(tip.id)}
            />
          ))}
        </section>
      ) : null}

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
              idPrefix="tips-create"
              submitLabel="追加"
              pendingLabel="追加中…"
              pending={createMutation.isPending}
              onSubmit={(value) => {
                createMutation.mutate(value, {
                  onSuccess: () => {
                    setFormKey((key) => key + 1);
                  },
                });
              }}
            />
          </CardContent>
        </Card>
      ) : (
        <p className="text-muted-foreground text-sm">
          有効な prompt は 3 件までです。編集や削除は{" "}
          <Link to="/tips/prompts" className="text-primary underline">
            prompt 管理
          </Link>
          から行えます。
        </p>
      )}
    </div>
  );
}
