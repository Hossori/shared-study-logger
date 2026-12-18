/**
 * ユーザー設定（時刻入力 UI）。
 */
import { useState } from "react";
import { Link, useOutletContext } from "react-router";
import type { AuthenticatedOutletContext } from "@/app/guards/ProtectedRoute";
import Layout from "@/app/shell/Layout";
import { Button } from "@/components/ui/button";
import { Field, FieldTitle } from "@/components/ui/field";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import ErrorMessage from "@/components/ui/ErrorMessage";
import { Spinner } from "@/components/ui/spinner";
import { useUpdateTimeInputModeMutation } from "@/features/auth";
import { ApiError } from "@/lib/api";
import type { TimeInputMode } from "@shared/schemas";

function preferencesErrorMessage(error: unknown): string {
  if (error instanceof ApiError && error.status === 400) {
    return "入力内容を確認してください。";
  }
  return "設定の保存に失敗しました。しばらくしてから再度お試しください。";
}

export default function SettingsPage() {
  const { user: me } = useOutletContext<AuthenticatedOutletContext>();
  const savedMode = me.timeInputMode ?? "default";
  const [selectedMode, setSelectedMode] = useState<TimeInputMode>(savedMode);
  const updateMutation = useUpdateTimeInputModeMutation();

  const isDirty = selectedMode !== savedMode;
  const canSave = isDirty && !updateMutation.isPending;

  const handleSave = async () => {
    if (!canSave) return;
    try {
      await updateMutation.mutateAsync({ timeInputMode: selectedMode });
    } catch {
      // ErrorMessage で表示
    }
  };

  return (
    <Layout user={me}>
      <div className="mb-4">
        <Button variant="default" nativeButton={false} render={<Link to="/" />}>
          ホームに戻る
        </Button>
        <h2 className="mt-2 text-xl font-bold">設定</h2>
      </div>

      <div className="flex max-w-md flex-col gap-6">
        <Field>
          <FieldTitle>時刻の入力</FieldTitle>
          <RadioGroup
            aria-label="時刻の入力"
            className="mt-2 flex w-auto flex-row flex-wrap items-center gap-x-4 gap-y-2"
            value={selectedMode}
            onValueChange={(value) => {
              if (value !== "default" && value !== "analogClock") return;
              setSelectedMode(value);
            }}
          >
            <RadioGroupItem value="default">ドラムロール</RadioGroupItem>
            <RadioGroupItem value="analogClock">アナログ時計</RadioGroupItem>
          </RadioGroup>
        </Field>

        {updateMutation.isError ? (
          <ErrorMessage>
            {preferencesErrorMessage(updateMutation.error)}
          </ErrorMessage>
        ) : null}

        <Button
          type="button"
          disabled={!canSave}
          onClick={() => {
            void handleSave();
          }}
        >
          {updateMutation.isPending ? (
            <>
              <Spinner className="size-4" />
              保存中…
            </>
          ) : (
            "保存"
          )}
        </Button>
      </div>
    </Layout>
  );
}
