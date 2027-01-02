import { z } from "zod";
import { CreateDailyInputTopicRequestSchema } from "@shared/schemas";

const TopicFormFieldsSchema = z.object({
  title: z.string(),
  content: z.string(),
});

export const CreateTopicFormSchema = TopicFormFieldsSchema.pipe(
  CreateDailyInputTopicRequestSchema,
);

export const UpdateTopicFormSchema = TopicFormFieldsSchema.pipe(
  CreateDailyInputTopicRequestSchema,
);
