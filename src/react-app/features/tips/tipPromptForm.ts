/**
 * tip prompt 作成・更新フォーム。trim と書記素上限は HTTP 契約へ pipe する。
 * 画面は常に題名と本文の両方を送る。
 */
import { z } from "zod";
import { CreateTipPromptRequestSchema } from "@shared/schemas";

const TipPromptFormFieldsSchema = z.object({
  title: z.string(),
  prompt: z.string(),
});

export const CreateTipPromptFormSchema = TipPromptFormFieldsSchema.pipe(
  CreateTipPromptRequestSchema,
);

export const UpdateTipPromptFormSchema = TipPromptFormFieldsSchema.pipe(
  CreateTipPromptRequestSchema,
);
