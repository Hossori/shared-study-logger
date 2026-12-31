import { useParams } from "react-router";
import { DailyInputTopicDetail } from "@/features/daily-input";

export default function DailyInputTopicDetailPage() {
  const { topicId } = useParams<{ topicId: string }>();
  if (!topicId) {
    return null;
  }
  return <DailyInputTopicDetail topicId={topicId} />;
}
