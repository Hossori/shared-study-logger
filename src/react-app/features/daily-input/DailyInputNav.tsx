import { NavLink } from "react-router";
import { cn } from "@/lib/utils";

const links = [
  { to: "/daily-input", label: "トピック", end: true },
  { to: "/daily-input/saved", label: "保存済み", end: false },
  { to: "/daily-input/archive", label: "アーカイブ", end: true },
] as const;

export default function DailyInputNav() {
  return (
    <nav aria-label="デイリーインプット" className="flex flex-wrap gap-2">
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
