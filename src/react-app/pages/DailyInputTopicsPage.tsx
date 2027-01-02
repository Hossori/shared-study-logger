import { useOutletContext } from "react-router";
import type { AuthenticatedOutletContext } from "@/app/guards/ProtectedRoute";
import Layout from "@/app/shell/Layout";
import { DailyInputTopicList } from "@/features/daily-input";

export default function DailyInputTopicsPage() {
  const { user } = useOutletContext<AuthenticatedOutletContext>();

  return (
    <Layout user={user}>
      <DailyInputTopicList />
    </Layout>
  );
}
