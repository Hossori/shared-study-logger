import { useId, useState } from "react";
import {
  DAILY_INPUT_TOPIC_BODY_MAX_GRAPHEMES,
  DAILY_INPUT_TOPIC_TITLE_MAX_GRAPHEMES,
} from "@shared/daily-input";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogButtonArea,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Spinner } from "@/components/ui/spinner";
import ErrorMessage from "@/components/ui/ErrorMessage";
import {
  remainingGraphemes,
  remainingGraphemesLabel,
} from "./remainingGraphemes";
import { CreateTopicFormSchema } from "./topicFormSchema";

interface TopicFormDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  initialTitle?: string;
  initialContent?: string;
  pending?: boolean;
  error?: unknown;
  submitLabel: string;
  titleFieldId?: string;
  contentFieldId?: string;
  onSubmit: (values: { title: string; content: string }) => void;
}

export default function TopicFormDialog({
  open,
  onOpenChange,
  title,
  initialTitle = "",
  initialContent = "",
  pending = false,
  error,
  submitLabel,
  titleFieldId = "daily-input-topic-title",
  contentFieldId = "daily-input-topic-content",
  onSubmit,
}: TopicFormDialogProps) {
  const formId = useId();
  const [topicTitle, setTopicTitle] = useState(initialTitle);
  const [content, setContent] = useState(initialContent);
  const [fieldError, setFieldError] = useState<string | null>(null);

  const titleOverflow =
    remainingGraphemes(topicTitle, DAILY_INPUT_TOPIC_TITLE_MAX_GRAPHEMES) < 0;
  const contentOverflow =
    remainingGraphemes(content, DAILY_INPUT_TOPIC_BODY_MAX_GRAPHEMES) < 0;

  const handleSubmit = () => {
    const parsed = CreateTopicFormSchema.safeParse({
      title: topicTitle,
      content,
    });
    if (!parsed.success) {
      setFieldError("入力内容を確認してください。");
      return;
    }
    setFieldError(null);
    onSubmit(parsed.data);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
        </DialogHeader>
        <form
          id={formId}
          className="space-y-4"
          onSubmit={(event) => {
            event.preventDefault();
            handleSubmit();
          }}
        >
          <div className="space-y-2">
            <Label htmlFor={titleFieldId}>トピック名</Label>
            <Input
              id={titleFieldId}
              value={topicTitle}
              onChange={(event) => setTopicTitle(event.target.value)}
              autoComplete="off"
            />
            <p className="text-muted-foreground text-xs">
              {remainingGraphemesLabel(
                topicTitle,
                DAILY_INPUT_TOPIC_TITLE_MAX_GRAPHEMES,
              )}
            </p>
          </div>
          <div className="space-y-2">
            <Label htmlFor={contentFieldId}>内容</Label>
            <Textarea
              id={contentFieldId}
              value={content}
              rows={5}
              onChange={(event) => setContent(event.target.value)}
            />
            <p className="text-muted-foreground text-xs">
              {remainingGraphemesLabel(
                content,
                DAILY_INPUT_TOPIC_BODY_MAX_GRAPHEMES,
              )}
            </p>
          </div>
          {fieldError ? <ErrorMessage>{fieldError}</ErrorMessage> : null}
          {error ? (
            <ErrorMessage>
              {error instanceof Error ? error.message : "送信に失敗しました。"}
            </ErrorMessage>
          ) : null}
        </form>
        <DialogButtonArea>
          <Button
            type="button"
            variant="outline"
            disabled={pending}
            onClick={() => onOpenChange(false)}
          >
            キャンセル
          </Button>
          <Button
            type="submit"
            form={formId}
            disabled={pending || titleOverflow || contentOverflow}
          >
            {pending ? <Spinner data-icon="inline-start" /> : null}
            {submitLabel}
          </Button>
        </DialogButtonArea>
      </DialogContent>
    </Dialog>
  );
}
