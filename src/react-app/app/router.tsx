/**
 * アプリ全体のルート定義（data router API）。`App.tsx`から`RouterProvider`に渡す。
 */
import { createBrowserRouter } from "react-router";
import AdminRoute from "@/app/guards/AdminRoute";
import GuestRoute from "@/app/guards/GuestRoute";
import ProtectedRoute from "@/app/guards/ProtectedRoute";
import LoadingScreen from "@/app/shell/LoadingScreen";
import HomePage from "@/pages/HomePage";
import LoginPage from "@/pages/LoginPage";
import MyPage from "@/pages/MyPage";
import NotFoundPage from "@/pages/NotFoundPage";
import SettingsPage from "@/pages/SettingsPage";
import DailyInputArchivePage from "@/pages/DailyInputArchivePage";
import DailyInputSavedDetailPage from "@/pages/DailyInputSavedDetailPage";
import DailyInputSavedPage from "@/pages/DailyInputSavedPage";
import DailyInputTopicDetailPage from "@/pages/DailyInputTopicDetailPage";
import DailyInputTopicsPage from "@/pages/DailyInputTopicsPage";
import UserPage from "@/pages/UserPage";

export const router = createBrowserRouter([
  {
    element: <GuestRoute />,
    children: [{ path: "/login", element: <LoginPage /> }],
  },
  {
    element: <ProtectedRoute />,
    children: [
      { path: "/", element: <HomePage /> },
      { path: "/users/:userId", element: <UserPage /> },
      { path: "/mypage", element: <MyPage /> },
      { path: "/settings", element: <SettingsPage /> },
      { path: "/daily-input", element: <DailyInputTopicsPage /> },
      {
        path: "/daily-input/topics/:topicId",
        element: <DailyInputTopicDetailPage />,
      },
      { path: "/daily-input/saved", element: <DailyInputSavedPage /> },
      {
        path: "/daily-input/saved/:topicId",
        element: <DailyInputSavedDetailPage />,
      },
      { path: "/daily-input/archive", element: <DailyInputArchivePage /> },
      {
        element: <AdminRoute />,
        children: [
          {
            path: "/admin/notifications",
            HydrateFallback: LoadingScreen,
            lazy: async () => {
              const { default: Component } =
                await import("@/pages/AdminNotificationsPage");
              return { Component };
            },
          },
          {
            path: "/admin/groups",
            HydrateFallback: LoadingScreen,
            lazy: async () => {
              const { default: Component } =
                await import("@/pages/AdminDirectoryPage");
              return { Component };
            },
          },
        ],
      },
    ],
  },
  {
    path: "*",
    element: <NotFoundPage />,
  },
]);
