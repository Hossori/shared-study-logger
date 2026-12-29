import { NavLink } from "react-router";
import { cn } from "@/lib/utils";

const links = [
  { to: "/tips", label: "今日", end: true },
  { to: "/tips/archive", label: "アーカイブ", end: true },
  { to: "/tips/saved", label: "保存済み", end: true },
  { to: "/tips/prompts", label: "prompt 管理", end: true },
] as const;

export default function TipsNav() {
  return (
    <nav aria-label="tips 画面" className="flex flex-wrap gap-2">
      {links.map((link) => (
        <NavLink
          key={link.to}
          to={link.to}
          end={link.end}
          className={({ isActive }) =>
            cn(
              "rounded-lg px-2.5 py-1 text-sm",
              isActive
                ? "bg-primary text-primary-foreground"
                : "bg-muted text-muted-foreground hover:text-foreground",
            )
          }
        >
          {link.label}
        </NavLink>
      ))}
    </nav>
  );
}
