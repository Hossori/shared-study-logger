import { useOutletContext, useParams } from "react-router";
import type { AuthenticatedOutletContext } from "@/app/guards/ProtectedRoute";
import Layout from "@/app/shell/Layout";
import { DailyInputTopicDetail } from "@/features/daily-input";

export default function DailyInputTopicDetailPage() {
  const { user } = useOutletContext<AuthenticatedOutletContext>();
  const { topicId } = useParams<{ topicId: string }>();
  if (!topicId) {
    return null;
  }

  return (
    <Layout user={user}>
      <DailyInputTopicDetail topicId={topicId} />
    </Layout>
  );
}
