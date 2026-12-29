/**
 * 保存済み tips。保存解除すると既読に戻り、そこから 7 日で期限が始まる。
 */
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from "@/components/ui/empty";
import { Skeleton } from "@/components/ui/skeleton";
import ErrorMessage from "@/components/ui/ErrorMessage";
import { useDailyTipsQuery, useUnsaveTipMutation } from "./api/useTips";
import TipCard from "./TipCard";
import TipsNav from "./TipsNav";
import { tipsErrorMessage } from "./tipsErrorMessage";

export default function TipsSaved() {
  const tipsQuery = useDailyTipsQuery("saved");
  const unsaveMutation = useUnsaveTipMutation();
  const tips = tipsQuery.data?.tips ?? [];

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h2 className="text-xl font-bold">保存済み</h2>
        <p className="text-muted-foreground mt-1 text-sm">
          保存した tips です。解除するとアーカイブへ戻ります。
        </p>
      </div>
      <TipsNav />

      {tipsQuery.error ? (
        <ErrorMessage>{tipsErrorMessage(tipsQuery.error)}</ErrorMessage>
      ) : null}
      {unsaveMutation.error ? (
        <ErrorMessage>{tipsErrorMessage(unsaveMutation.error)}</ErrorMessage>
      ) : null}

      {tipsQuery.isLoading ? (
        <Skeleton className="h-32 w-full" />
      ) : tips.length === 0 ? (
        <Empty className="border">
          <EmptyHeader>
            <EmptyTitle>保存済みの tips はありません</EmptyTitle>
            <EmptyDescription>
              残しておきたい tips を保存するとここに並びます。
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : (
        tips.map((tip) => (
          <TipCard
            key={tip.id}
            tip={tip}
            pending={
              unsaveMutation.isPending && unsaveMutation.variables === tip.id
            }
            onUnsave={() => unsaveMutation.mutate(tip.id)}
          />
        ))
      )}
    </div>
  );
}
