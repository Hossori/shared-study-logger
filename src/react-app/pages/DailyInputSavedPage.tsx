import { useOutletContext } from "react-router";
import type { AuthenticatedOutletContext } from "@/app/guards/ProtectedRoute";
import Layout from "@/app/shell/Layout";
import { DailyInputSavedTopicList } from "@/features/daily-input";

export default function DailyInputSavedPage() {
  const { user } = useOutletContext<AuthenticatedOutletContext>();

  return (
    <Layout user={user}>
      <DailyInputSavedTopicList />
    </Layout>
  );
}
