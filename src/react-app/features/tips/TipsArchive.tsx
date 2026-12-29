/**
 * 既読・未保存の tips アーカイブ。保存できる。
 */
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from "@/components/ui/empty";
import { Skeleton } from "@/components/ui/skeleton";
import ErrorMessage from "@/components/ui/ErrorMessage";
import { resetMutationIfIdle } from "@/lib/resetMutationIfIdle";
import { useDailyTipsQuery, useSaveTipMutation } from "./api/useTips";
import TipCard from "./TipCard";
import TipsNav from "./TipsNav";
import { tipsErrorMessage } from "./tipsErrorMessage";

export default function TipsArchive() {
  const tipsQuery = useDailyTipsQuery("read");
  const saveMutation = useSaveTipMutation();
  const tips = tipsQuery.data?.tips ?? [];

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h2 className="text-xl font-bold">アーカイブ</h2>
        <p className="text-muted-foreground mt-1 text-sm">
          既読で未保存の tips です。既読から 7 日を過ぎると削除されます。
        </p>
      </div>
      <TipsNav />

      {tipsQuery.error ? (
        <ErrorMessage>{tipsErrorMessage(tipsQuery.error)}</ErrorMessage>
      ) : null}
      {saveMutation.error ? (
        <ErrorMessage>{tipsErrorMessage(saveMutation.error)}</ErrorMessage>
      ) : null}

      {tipsQuery.isLoading ? (
        <Skeleton className="h-32 w-full" />
      ) : tips.length === 0 ? (
        <Empty className="border">
          <EmptyHeader>
            <EmptyTitle>アーカイブは空です</EmptyTitle>
            <EmptyDescription>
              既読にした tips がここに残ります。
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : (
        tips.map((tip) => (
          <TipCard
            key={tip.id}
            tip={tip}
            pending={
              saveMutation.isPending && saveMutation.variables === tip.id
            }
            onSave={() => {
              resetMutationIfIdle(saveMutation);
              saveMutation.mutate(tip.id);
            }}
          />
        ))
      )}
    </div>
  );
}
