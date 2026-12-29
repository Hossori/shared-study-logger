import { useOutletContext } from "react-router";
import type { AuthenticatedOutletContext } from "@/app/guards/ProtectedRoute";
import Layout from "@/app/shell/Layout";
import { TipsToday } from "@/features/tips";

export default function TipsPage() {
  const { user } = useOutletContext<AuthenticatedOutletContext>();
  return (
    <Layout user={user}>
      <TipsToday />
    </Layout>
  );
}
