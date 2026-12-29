import { useOutletContext } from "react-router";
import type { AuthenticatedOutletContext } from "@/app/guards/ProtectedRoute";
import Layout from "@/app/shell/Layout";
import { TipsPrompts } from "@/features/tips";

export default function TipsPromptsPage() {
  const { user } = useOutletContext<AuthenticatedOutletContext>();
  return (
    <Layout user={user}>
      <TipsPrompts />
    </Layout>
  );
}
