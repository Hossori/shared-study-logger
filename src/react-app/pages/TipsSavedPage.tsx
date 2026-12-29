import { useOutletContext } from "react-router";
import type { AuthenticatedOutletContext } from "@/app/guards/ProtectedRoute";
import Layout from "@/app/shell/Layout";
import { TipsSaved } from "@/features/tips";

export default function TipsSavedPage() {
  const { user } = useOutletContext<AuthenticatedOutletContext>();
  return (
    <Layout user={user}>
      <TipsSaved />
    </Layout>
  );
}
