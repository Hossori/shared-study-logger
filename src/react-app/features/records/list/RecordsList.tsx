/**
 * 選択中グループの学習記録一覧（学習日時・学習時間・投稿者・タイトル・メモを表示）。
 * 上部ツールバーにグループ切替と「記録を追加」（PC）。モバイル追加は FAB。
 * 「もっと見る」でカーソルページネーションの次ページを取得する。
 * 自分の記録には編集・削除操作を表示する。
 * 再取得の引っ張り操作はページ側の PullToRefresh が包む。
 */
import {
  memo,
  useCallback,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { useQuery } from "@tanstack/react-query";
import { createPortal } from "react-dom";
import { Link } from "react-router";
import { Pencil, Plus, Trash2 } from "lucide-react";
import { useDeleteRecordMutation, useRecordsQuery } from "../api/useRecords";
import { type StudyRecord, type StudyTimeInput } from "@shared/schemas";
import { groupsListQueryOptions } from "@/lib/groupsListQuery";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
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
import UserAvatar from "@/components/UserAvatar";
import { useConfirm } from "@/components/useConfirm";
import EditRecordModal from "../form/EditRecordModal";
import PostRecordModal from "../form/PostRecordModal";
import {
  DURATION_BADGE_TIER_CLASS,
  formatDurationMinutes,
  formatRecordCardDatetime,
  getDurationBadgeTier,
  shouldShowDurationBadge,
} from "../form/recordFormUtils";
import RecordReactions from "./RecordReactions";
import RecordsFilter from "./RecordsFilter";
import {
  computeEffectiveUserIds,
  isFilterApplied,
  type RecordsFilterMode,
} from "./recordsFilterUtils";

interface RecordCardProps {
  groupId: string;
  record: StudyRecord;
  isOwner: boolean;
  onEdit: (record: StudyRecord) => void;
  onDelete: (record: StudyRecord) => void;
  isDeleting: boolean;
}

const RecordCard = memo(function RecordCard({
  groupId,
  record,
  isOwner,
  onEdit,
  onDelete,
  isDeleting,
}: RecordCardProps) {
  const authorName = record.authorDisplayName ?? "不明なユーザー";

  return (
    <li>
      <Card size="sm">
        <CardHeader className="flex flex-col">
          <div className="flex w-full min-w-0 items-center justify-between gap-1">
            <CardDescription className="min-w-0 flex-1">
              <Link
                to={`/users/${record.userId}`}
                className="focus-visible:ring-ring inline-flex max-w-full min-w-0 items-center gap-1.5 rounded-full transition hover:opacity-80 focus:outline-none focus-visible:ring-2"
                aria-label={`${authorName}のユーザーページ`}
              >
                <UserAvatar
                  avatarKey={record.authorAvatarKey ?? null}
                  className="size-6 shrink-0"
                />
                <span className="truncate">{authorName}</span>
              </Link>
            </CardDescription>
            {isOwner ? (
              <div className="flex shrink-0 gap-1">
                <Button
                  variant="ghost"
                  size="icon"
                  onClick={() => onEdit(record)}
                  aria-label="編集"
                  title="編集"
                >
                  <Pencil aria-hidden />
                  <span className="sr-only">編集</span>
                </Button>
                <Button
                  variant="ghost"
                  size="icon"
                  onClick={() => onDelete(record)}
                  disabled={isDeleting}
                  aria-label="削除"
                  title="削除"
                >
                  <Trash2 aria-hidden />
                  <span className="sr-only">削除</span>
                </Button>
              </div>
            ) : null}
          </div>
          <CardDescription className="flex flex-wrap items-center gap-2">
            <span className="tabular-nums">
              {formatRecordCardDatetime(record)}
            </span>
            {shouldShowDurationBadge(record) ? (
              <Badge
                variant="secondary"
                className={
                  DURATION_BADGE_TIER_CLASS[
                    getDurationBadgeTier(record.durationMinutes!)
                  ]
                }
              >
                {formatDurationMinutes(record.durationMinutes!)}
              </Badge>
            ) : null}
          </CardDescription>
          <CardTitle>
            <h3 className="text-inherit">{record.title}</h3>
          </CardTitle>
        </CardHeader>
        {record.memo ? (
          <CardContent>
            <p className="text-muted-foreground text-sm whitespace-pre-wrap">
              {record.memo}
            </p>
          </CardContent>
        ) : null}
        <CardFooter className="flex flex-wrap items-center border-t-0 bg-transparent px-2 py-1.5">
          <RecordReactions groupId={groupId} record={record} />
        </CardFooter>
      </Card>
    </li>
  );
});

function EmptyRecordsMessage() {
  return (
    <Empty>
      <EmptyHeader>
        <EmptyTitle>まだ学習記録がありません</EmptyTitle>
        <EmptyDescription className="sm:hidden">
          右下の追加ボタンから最初の記録を投稿しましょう。
        </EmptyDescription>
        <EmptyDescription className="hidden sm:block">
          「記録を追加」ボタンから最初の記録を投稿しましょう。
        </EmptyDescription>
      </EmptyHeader>
    </Empty>
  );
}

function FilteredEmptyRecordsMessage() {
  return (
    <Empty>
      <EmptyHeader>
        <EmptyTitle>条件に合う学習記録がありません</EmptyTitle>
      </EmptyHeader>
    </Empty>
  );
}

function RecordsToolbar({
  onOpenPost,
  groupId,
  toolbarStart,
}: {
  onOpenPost: () => void;
  groupId: string | null;
  toolbarStart?: ReactNode;
}) {
  return (
    <div className="mb-3 flex flex-wrap items-center gap-2 sm:gap-3">
      <div className="min-w-0 flex-1">{toolbarStart}</div>
      {groupId && (
        <Button onClick={onOpenPost} className="hidden shrink-0 sm:inline-flex">
          <Plus data-icon="inline-start" aria-hidden />
          記録を追加
        </Button>
      )}
    </div>
  );
}

function RecordsListFrame({
  onOpenPost,
  groupId,
  toolbarStart,
  filter,
  children,
}: {
  onOpenPost: () => void;
  groupId: string | null;
  toolbarStart?: ReactNode;
  filter?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div>
      <RecordsToolbar
        onOpenPost={onOpenPost}
        groupId={groupId}
        toolbarStart={toolbarStart}
      />
      {filter}
      {children}
    </div>
  );
}

function NoGroupContent({
  onOpenPost,
  groupId,
  toolbarStart,
}: {
  onOpenPost: () => void;
  groupId: string | null;
  toolbarStart?: ReactNode;
}) {
  const {
    data: groups,
    isLoading,
    isError,
    isFetching,
    refetch,
  } = useQuery(groupsListQueryOptions());

  if (isLoading || (groups != null && groups.length > 0)) {
    return (
      <RecordsListFrame
        onOpenPost={onOpenPost}
        groupId={groupId}
        toolbarStart={toolbarStart}
      >
        <div className="flex flex-col gap-3">
          <Skeleton className="h-24 w-full" />
          <Skeleton className="h-24 w-full" />
          <Skeleton className="h-24 w-full" />
        </div>
      </RecordsListFrame>
    );
  }

  if (isError) {
    return (
      <RecordsListFrame
        onOpenPost={onOpenPost}
        groupId={groupId}
        toolbarStart={toolbarStart}
      >
        <Empty>
          <EmptyHeader>
            <EmptyTitle>グループの取得に失敗しました。</EmptyTitle>
            <EmptyDescription>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="mt-2"
                disabled={isFetching}
                onClick={() => {
                  void refetch();
                }}
              >
                再試行
              </Button>
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      </RecordsListFrame>
    );
  }

  return (
    <RecordsListFrame
      onOpenPost={onOpenPost}
      groupId={groupId}
      toolbarStart={toolbarStart}
    >
      <Empty>
        <EmptyHeader>
          <EmptyTitle>
            所属しているグループがありません。管理者にグループへの追加を依頼してください。
          </EmptyTitle>
        </EmptyHeader>
      </Empty>
    </RecordsListFrame>
  );
}

function GroupRecordsContent({
  groupId,
  currentUserId,
  studyTimeInput,
  toolbarStart,
  onOpenPost,
}: {
  groupId: string;
  currentUserId: string;
  studyTimeInput: StudyTimeInput;
  toolbarStart?: ReactNode;
  onOpenPost: () => void;
}) {
  const meId = currentUserId;

  const [mode, setMode] = useState<RecordsFilterMode>("all");
  const [specifiedUserIds, setSpecifiedUserIds] = useState<string[]>([]);
  const [panelOpen, setPanelOpen] = useState(false);

  const effectiveUserIds = computeEffectiveUserIds(
    mode,
    specifiedUserIds,
    meId,
  );

  const {
    data,
    isPending,
    isFetching,
    isError,
    refetch,
    isFetchNextPageError,
    isRefetchError,
    hasNextPage,
    fetchNextPage,
    isFetchingNextPage,
  } = useRecordsQuery(groupId, effectiveUserIds);
  const deleteRecordMutation = useDeleteRecordMutation(groupId);
  const confirm = useConfirm();
  const confirmRef = useRef(confirm);
  const deleteMutateAsyncRef = useRef(deleteRecordMutation.mutateAsync);
  useLayoutEffect(() => {
    confirmRef.current = confirm;
    deleteMutateAsyncRef.current = deleteRecordMutation.mutateAsync;
  });
  const [editingRecord, setEditingRecord] = useState<StudyRecord | null>(null);
  const [editSession, setEditSession] = useState(0);

  const onEdit = useCallback((record: StudyRecord) => {
    setEditSession((session) => session + 1);
    setEditingRecord(record);
  }, []);

  const handleDelete = useCallback(async (record: StudyRecord) => {
    const confirmed = await confirmRef.current({
      title: "記録の削除",
      message: `「${record.title}」を削除しますか？この操作は取り消せません。`,
      confirmLabel: "削除",
      variant: "danger",
    });
    if (!confirmed) return;
    try {
      await deleteMutateAsyncRef.current(record.id);
    } catch {
      // 一覧の invalidate は onSuccess 側。失敗時は現状維持。
    }
  }, []);

  const filterSlot = (
    <RecordsFilter
      groupId={groupId}
      mode={mode}
      onModeChange={setMode}
      specifiedUserIds={specifiedUserIds}
      onSpecifiedUserIdsChange={setSpecifiedUserIds}
      panelOpen={panelOpen}
      onPanelOpenChange={setPanelOpen}
    />
  );

  const isInitialLoading = isPending || (isFetching && !data);

  if (isInitialLoading) {
    return (
      <RecordsListFrame
        onOpenPost={onOpenPost}
        groupId={groupId}
        toolbarStart={toolbarStart}
        filter={filterSlot}
      >
        <div className="flex flex-col gap-3">
          <Skeleton className="h-24 w-full" />
          <Skeleton className="h-24 w-full" />
          <Skeleton className="h-24 w-full" />
        </div>
      </RecordsListFrame>
    );
  }

  if (isError && !data) {
    return (
      <RecordsListFrame
        onOpenPost={onOpenPost}
        groupId={groupId}
        toolbarStart={toolbarStart}
        filter={filterSlot}
      >
        <Empty>
          <EmptyHeader>
            <EmptyTitle>学習記録の取得に失敗しました。</EmptyTitle>
            <EmptyDescription>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="mt-2"
                onClick={() => {
                  void refetch();
                }}
              >
                再試行
              </Button>
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      </RecordsListFrame>
    );
  }

  const records = data?.pages.flatMap((page) => page.records) ?? [];

  if (records.length === 0) {
    return (
      <RecordsListFrame
        onOpenPost={onOpenPost}
        groupId={groupId}
        toolbarStart={toolbarStart}
        filter={filterSlot}
      >
        {isFilterApplied(effectiveUserIds) ? (
          <FilteredEmptyRecordsMessage />
        ) : (
          <EmptyRecordsMessage />
        )}
      </RecordsListFrame>
    );
  }

  return (
    <RecordsListFrame
      onOpenPost={onOpenPost}
      groupId={groupId}
      toolbarStart={toolbarStart}
      filter={filterSlot}
    >
      <ul className="flex flex-col gap-3">
        {records.map((record) => (
          <RecordCard
            key={record.id}
            groupId={groupId}
            record={record}
            isOwner={meId === record.userId}
            onEdit={onEdit}
            onDelete={handleDelete}
            isDeleting={
              deleteRecordMutation.isPending &&
              deleteRecordMutation.variables === record.id
            }
          />
        ))}
      </ul>

      {isFetchNextPageError ? (
        <div className="mt-4 flex flex-col items-center gap-2">
          <p className="text-muted-foreground text-sm">
            次のページの取得に失敗しました。
          </p>
          <Button
            variant="outline"
            onClick={() => {
              void fetchNextPage();
            }}
            disabled={isFetchingNextPage}
          >
            再試行
          </Button>
        </div>
      ) : hasNextPage ? (
        <div className="mt-4 flex justify-center">
          <Button
            variant="outline"
            onClick={() => fetchNextPage()}
            disabled={isFetchingNextPage}
          >
            {isFetchingNextPage ? (
              <>
                <Spinner data-icon="inline-start" />
                読み込み中...
              </>
            ) : (
              "もっと見る"
            )}
          </Button>
        </div>
      ) : null}

      {isRefetchError && !isFetchNextPageError ? (
        <p className="text-muted-foreground mt-3 text-center text-sm">
          更新に失敗しました。
          <Button
            type="button"
            variant="link"
            size="sm"
            className="h-auto px-1"
            disabled={isFetching}
            onClick={() => {
              void refetch();
            }}
          >
            再試行
          </Button>
        </p>
      ) : null}

      <EditRecordModal
        key={editSession}
        groupId={groupId}
        studyTimeInput={studyTimeInput}
        record={editingRecord}
        open={editingRecord !== null}
        onClose={() => setEditingRecord(null)}
      />
    </RecordsListFrame>
  );
}

export default function RecordsList({
  groupId,
  currentUserId,
  studyTimeInput,
  toolbarStart,
  fabHost = null,
}: {
  groupId: string | null;
  currentUserId: string;
  studyTimeInput: StudyTimeInput;
  toolbarStart?: ReactNode;
  fabHost?: HTMLElement | null;
}) {
  const [postOpen, setPostOpen] = useState(false);
  const openPost = () => setPostOpen(true);
  const closePost = () => setPostOpen(false);

  let body: ReactNode;
  if (!groupId) {
    body = (
      <NoGroupContent
        onOpenPost={openPost}
        groupId={groupId}
        toolbarStart={toolbarStart}
      />
    );
  } else {
    body = (
      <GroupRecordsContent
        key={groupId}
        groupId={groupId}
        currentUserId={currentUserId}
        studyTimeInput={studyTimeInput}
        toolbarStart={toolbarStart}
        onOpenPost={openPost}
      />
    );
  }

  return (
    <>
      {body}
      {groupId ? (
        <>
          <PostRecordModal
            groupId={groupId}
            studyTimeInput={studyTimeInput}
            open={postOpen}
            onClose={closePost}
          />
          {fabHost
            ? createPortal(
                <Button
                  size="icon-lg"
                  onClick={openPost}
                  aria-label="記録を追加"
                  className="pointer-events-auto absolute right-[max(1.25rem,calc(1.25rem+var(--safe-area-inset-right)))] bottom-[max(1.25rem,calc(1.25rem+var(--safe-area-inset-bottom)))] z-20 size-14 rounded-full sm:hidden"
                >
                  <Plus aria-hidden />
                </Button>,
                fabHost,
              )
            : null}
        </>
      ) : null}
    </>
  );
}
