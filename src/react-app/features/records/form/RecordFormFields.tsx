/**
 * 学習記録の投稿/編集で共有するフォームフィールド群。
 */
import { Field, FieldGroup, FieldTitle } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  RECORD_MEMO_MAX,
  RECORD_TITLE_MAX,
  type StudyTimeInput,
} from "@shared/schemas";
import StudyDatetimeField from "./StudyDatetimeField";
import type { RecordFormValues } from "./recordFormUtils";

interface RecordFormFieldsProps {
  idPrefix: string;
  studyTimeInput: StudyTimeInput;
  values: RecordFormValues;
  onChange: (next: RecordFormValues) => void;
}

export default function RecordFormFields({
  idPrefix,
  studyTimeInput,
  values,
  onChange,
}: RecordFormFieldsProps) {
  return (
    <FieldGroup>
      <Field>
        <FieldTitle id={`${idPrefix}-title-label`} required>
          タイトル・学習内容
        </FieldTitle>
        <Input
          id={`${idPrefix}-title`}
          type="text"
          required
          aria-labelledby={`${idPrefix}-title-label`}
          maxLength={RECORD_TITLE_MAX}
          value={values.title}
          onChange={(e) => onChange({ ...values, title: e.target.value })}
        />
      </Field>

      <StudyDatetimeField
        idPrefix={idPrefix}
        studyTimeInput={studyTimeInput}
        studyDatetime={values.studyDatetime}
        durationMinutes={values.durationMinutes}
        onChange={(studyDatetime, durationMinutes) =>
          onChange({
            ...values,
            studyDatetime,
            durationMinutes,
            preservedStudyDatetime: null,
          })
        }
      />

      <Field>
        <FieldTitle id={`${idPrefix}-memo-label`}>メモ</FieldTitle>
        <Textarea
          id={`${idPrefix}-memo`}
          rows={3}
          aria-labelledby={`${idPrefix}-memo-label`}
          maxLength={RECORD_MEMO_MAX}
          value={values.memo}
          onChange={(e) => onChange({ ...values, memo: e.target.value })}
          placeholder="振り返りや気づきなど"
          className="resize-none"
        />
      </Field>
    </FieldGroup>
  );
}
