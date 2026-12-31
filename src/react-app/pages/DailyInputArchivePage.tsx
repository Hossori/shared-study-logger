import { useOutletContext } from "react-router";
import type { AuthenticatedOutletContext } from "@/app/guards/ProtectedRoute";
import Layout from "@/app/shell/Layout";
import { DailyInputArchive } from "@/features/daily-input";

export default function DailyInputArchivePage() {
  const { user } = useOutletContext<AuthenticatedOutletContext>();

  return (
    <Layout user={user}>
      <DailyInputArchive />
    </Layout>
  );
}
