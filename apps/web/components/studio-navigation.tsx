"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const routes = [
  { href: "/", label: "Overview" },
  { href: "/tasks", label: "Tasks" },
  { href: "/experiments", label: "Experiments" },
  { href: "/rollouts", label: "Trajectories" },
  { href: "/compare", label: "Compare" },
];

export function StudioNavigation({
  projectId,
}: {
  projectId: string | null;
}) {
  const pathname = usePathname();
  const href = (path: string) =>
    projectId ? `${path}?projectId=${encodeURIComponent(projectId)}` : path;

  async function signOut() {
    await fetch("/api/session", { method: "DELETE" }).catch(() => undefined);
    window.location.assign("/");
  }

  return (
    <nav
      aria-label="Studio sections"
      className="border-b border-ink bg-paper"
    >
      <div className="mx-auto flex max-w-[1480px] items-stretch overflow-x-auto px-5 md:px-8">
        <Link
          href={href("/")}
          className="flex shrink-0 items-center border-x border-line px-4 text-sm font-bold tracking-[-0.04em]"
        >
          AS
        </Link>
        <div className="flex min-w-max flex-1 items-stretch">
          {routes.map((route, index) => {
            const active =
              pathname === route.href ||
              (route.href !== "/" && pathname.startsWith(`${route.href}/`));
            return (
              <Link
                key={route.href}
                href={href(route.href)}
                aria-current={active ? "page" : undefined}
                className={`flex items-center gap-2 border-r border-line px-4 py-3 text-xs font-bold transition-colors ${
                  active
                    ? "bg-swiss-red text-white"
                    : "bg-paper hover:bg-neutral"
                }`}
              >
                <span
                  className={`font-mono text-[10px] ${
                    active ? "text-white/70" : "text-muted"
                  }`}
                >
                  {String(index + 1).padStart(2, "0")}
                </span>
                {route.label}
              </Link>
            );
          })}
        </div>
        <button
          type="button"
          onClick={() => void signOut()}
          className="ml-auto shrink-0 border-l border-line px-4 text-xs font-bold underline underline-offset-4"
        >
          Sign out
        </button>
      </div>
    </nav>
  );
}
