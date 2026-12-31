import { useOutletContext } from "react-router";
import type { AuthenticatedOutletContext } from "@/app/guards/ProtectedRoute";
import Layout from "@/app/shell/Layout";
import { DailyInputSavedTopicDetail } from "@/features/daily-input";

export default function DailyInputSavedDetailPage() {
  const { user } = useOutletContext<AuthenticatedOutletContext>();

  return (
    <Layout user={user}>
      <DailyInputSavedTopicDetail />
    </Layout>
  );
}
