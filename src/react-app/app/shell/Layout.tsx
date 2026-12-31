/**
 * 共通ヘッダーとメイン領域。
 *
 * - ヘッダ: ロゴ（ホームへ）・テーマ切替・通知（ベル/バッジ/モーダル）・プロフィールメニュー
 *
 * 通知 UI は `HeaderNotifications` に集約。Layout は差し込みのみ。
 */
import { useRef, useState, type ReactNode } from "react";
import { Link } from "react-router";
import type { User } from "@shared/schemas";
import { useIsMaxSm } from "@/hooks/useIsMaxSm";
import AppNavMenu from "./AppNavMenu";
import HeaderNotifications from "./HeaderNotifications";
import { LayoutScrollContext } from "./LayoutScrollContext";
import ProfileMenu from "./ProfileMenu";
import ThemeToggle from "./ThemeToggle";
import { usePreventTopOverscroll } from "./usePreventTopOverscroll";

interface LayoutProps {
  user: User;
  children: ReactNode;
}

export default function Layout({ user, children }: LayoutProps) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const [ptrActive, setPtrActive] = useState(false);
  const [fabHost, setFabHost] = useState<HTMLElement | null>(null);
  const isMaxSm = useIsMaxSm();
  usePreventTopOverscroll(scrollRef, isMaxSm && !ptrActive);

  return (
    <LayoutScrollContext.Provider
      value={{
        scrollRef,
        setPullToRefreshActive: setPtrActive,
        fabHost,
      }}
    >
      {/* 全画面 fixed とヘッダーの backdrop-filter は、回転後にヒット領域が横画面のまま残り動いたボタンだけ押せなくなる。詳細は docs/features/pwa.md */}
      <div className="bg-background relative flex h-full min-h-0 flex-col overflow-hidden">
        <header className="bg-background z-20 shrink-0 border-b">
          <div className="mx-auto flex max-w-4xl items-center gap-2 pt-[max(0.625rem,var(--safe-area-inset-top))] pr-[max(0.75rem,var(--safe-area-inset-right))] pb-2.5 pl-[max(0.75rem,var(--safe-area-inset-left))] sm:gap-3 sm:pt-[max(0.75rem,var(--safe-area-inset-top))] sm:pr-[max(1.5rem,var(--safe-area-inset-right))] sm:pb-3 sm:pl-[max(1.5rem,var(--safe-area-inset-left))]">
            <AppNavMenu />
            <Link
              to="/"
              className="text-foreground hover:text-primary shrink-0 text-base font-bold transition sm:text-lg"
            >
              <h1 className="text-inherit">📚 学習記録シェア</h1>
            </Link>

            <div className="ml-auto flex shrink-0 items-center gap-2">
              <ThemeToggle />
              <HeaderNotifications />
              <ProfileMenu user={user} />
            </div>
          </div>
        </header>

        <div
          ref={scrollRef}
          data-layout-scroll
          className="min-h-0 flex-1 overflow-y-auto overscroll-y-none"
        >
          <main className="mx-auto w-full max-w-4xl pt-4 pr-[max(0.75rem,var(--safe-area-inset-right))] pb-[max(1rem,var(--safe-area-inset-bottom))] pl-[max(0.75rem,var(--safe-area-inset-left))] sm:pt-8 sm:pr-[max(1.5rem,var(--safe-area-inset-right))] sm:pb-[max(2rem,var(--safe-area-inset-bottom))] sm:pl-[max(1.5rem,var(--safe-area-inset-left))]">
            {children}
          </main>
        </div>
        <div
          ref={setFabHost}
          className="pointer-events-none absolute inset-0 z-20"
        />
      </div>
    </LayoutScrollContext.Provider>
  );
}
