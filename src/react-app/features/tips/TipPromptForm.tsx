import { useState, type FormEvent } from "react";
import {
  TIPS_PROMPT_BODY_MAX_GRAPHEMES,
  TIPS_PROMPT_TITLE_MAX_GRAPHEMES,
} from "@shared/tips";
import { Button } from "@/components/ui/button";
import {
  Field,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldTitle,
} from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { Textarea } from "@/components/ui/textarea";
import {
  remainingGraphemes,
  remainingGraphemesLabel,
} from "./remainingGraphemes";
import {
  CreateTipPromptFormSchema,
  UpdateTipPromptFormSchema,
} from "./tipPromptFormSchema";

interface TipPromptFormProps {
  idPrefix: string;
  submitLabel: string;
  pendingLabel: string;
  initialTitle?: string;
  initialPrompt?: string;
  pending?: boolean;
  disabled?: boolean;
  mode?: "create" | "edit";
  onSubmit: (value: { title: string; prompt: string }) => void;
}

export default function TipPromptForm({
  idPrefix,
  submitLabel,
  pendingLabel,
  initialTitle = "",
  initialPrompt = "",
  pending = false,
  disabled = false,
  mode = "create",
  onSubmit,
}: TipPromptFormProps) {
  const [title, setTitle] = useState(initialTitle);
  const [prompt, setPrompt] = useState(initialPrompt);
  const [formError, setFormError] = useState<string | null>(null);

  const titleOver =
    remainingGraphemes(title, TIPS_PROMPT_TITLE_MAX_GRAPHEMES) < 0;
  const promptOver =
    remainingGraphemes(prompt, TIPS_PROMPT_BODY_MAX_GRAPHEMES) < 0;

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const schema =
      mode === "edit" ? UpdateTipPromptFormSchema : CreateTipPromptFormSchema;
    const parsed = schema.safeParse({ title, prompt });
    if (!parsed.success) {
      setFormError("題名は 1〜40 文字、本文は 1〜500 文字で入力してください。");
      return;
    }
    setFormError(null);
    onSubmit({
      title: parsed.data.title ?? title.trim(),
      prompt: parsed.data.prompt ?? prompt.trim(),
    });
  };

  return (
    <form onSubmit={handleSubmit}>
      <FieldGroup>
        <Field data-invalid={formError || titleOver ? true : undefined}>
          <div className="flex items-center justify-between gap-2">
            <FieldTitle id={`${idPrefix}-title-label`} required>
              題名
            </FieldTitle>
            <FieldDescription>
              {remainingGraphemesLabel(title, TIPS_PROMPT_TITLE_MAX_GRAPHEMES)}
            </FieldDescription>
          </div>
          <Input
            id={`${idPrefix}-title`}
            value={title}
            onChange={(event) => setTitle(event.target.value)}
            aria-labelledby={`${idPrefix}-title-label`}
            aria-invalid={formError || titleOver ? true : undefined}
            disabled={disabled || pending}
          />
        </Field>
        <Field data-invalid={formError || promptOver ? true : undefined}>
          <div className="flex items-center justify-between gap-2">
            <FieldTitle id={`${idPrefix}-prompt-label`} required>
              本文
            </FieldTitle>
            <FieldDescription>
              {remainingGraphemesLabel(prompt, TIPS_PROMPT_BODY_MAX_GRAPHEMES)}
            </FieldDescription>
          </div>
          <Textarea
            id={`${idPrefix}-prompt`}
            value={prompt}
            onChange={(event) => setPrompt(event.target.value)}
            aria-labelledby={`${idPrefix}-prompt-label`}
            aria-invalid={formError || promptOver ? true : undefined}
            disabled={disabled || pending}
          />
        </Field>
        {formError ? <FieldError>{formError}</FieldError> : null}
        <Button
          type="submit"
          disabled={disabled || pending || titleOver || promptOver}
        >
          {pending ? (
            <>
              <Spinner data-icon="inline-start" />
              {pendingLabel}
            </>
          ) : (
            submitLabel
          )}
        </Button>
      </FieldGroup>
    </form>
  );
}
