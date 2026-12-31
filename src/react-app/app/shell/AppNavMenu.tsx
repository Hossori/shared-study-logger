import { useState } from "react";
import { Link } from "react-router";
import { Menu } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Drawer,
  DrawerContent,
  DrawerHeader,
  DrawerTitle,
} from "@/components/ui/drawer";

export default function AppNavMenu() {
  const [open, setOpen] = useState(false);

  return (
    <>
      <Button
        type="button"
        variant="ghost"
        size="icon-lg"
        aria-label="メニュー"
        onClick={() => setOpen(true)}
      >
        <Menu className="size-5" />
      </Button>
      <Drawer open={open} onOpenChange={setOpen} swipeDirection="left">
        <DrawerContent className="h-full max-w-xs rounded-none">
          <DrawerHeader>
            <DrawerTitle>メニュー</DrawerTitle>
          </DrawerHeader>
          <nav className="flex flex-col gap-1 px-4 pb-6">
            <Link
              to="/"
              className="hover:bg-muted rounded-lg px-3 py-2 text-sm font-medium"
              onClick={() => setOpen(false)}
            >
              学習記録
            </Link>
            <Link
              to="/daily-input"
              className="hover:bg-muted rounded-lg px-3 py-2 text-sm font-medium"
              onClick={() => setOpen(false)}
            >
              デイリーインプット
            </Link>
          </nav>
        </DrawerContent>
      </Drawer>
    </>
  );
}
