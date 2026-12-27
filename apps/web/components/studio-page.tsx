import Link from "next/link";
import type { ReactNode } from "react";
import { StudioNavigation } from "@/components/studio-navigation";
import type { Project } from "@/lib/types";

export function StudioPage({
  projectId,
  children,
}: {
  projectId: string | null;
  children: ReactNode;
}) {
  return (
    <main className="min-h-screen border-t-[6px] border-swiss-red bg-neutral text-ink">
      <StudioNavigation projectId={projectId} />
      {children}
    </main>
  );
}

export function PageHeader({
  index,
  label,
  title,
  description,
}: {
  index: string;
  label: string;
  title: string;
  description: string;
}) {
  return (
    <header className="grid-surface border-b border-line bg-paper">
      <div className="mx-auto grid max-w-[1480px] grid-cols-12 items-end gap-4 px-5 py-10 md:px-8 md:py-14">
        <div className="col-span-12 md:col-span-8">
          <p className="text-[11px] font-bold uppercase tracking-[0.18em] text-muted">
            {label}
          </p>
          <h1 className="mt-3 text-[clamp(2.6rem,7vw,6.5rem)] font-bold leading-[0.84] tracking-[-0.065em]">
            {title}
          </h1>
        </div>
        <div className="col-span-12 flex gap-5 border-l-2 border-swiss-red pl-4 md:col-span-4">
          <span className="text-[4rem] font-bold leading-none tracking-[-0.08em] text-line">
            {index}
          </span>
          <p className="max-w-sm text-sm leading-6">{description}</p>
        </div>
      </div>
    </header>
  );
}

export function ProjectLinks({
  projects,
  projectId,
  path,
}: {
  projects: Project[];
  projectId: string | null;
  path: string;
}) {
  if (projects.length < 2) {
    return null;
  }
  return (
    <nav
      aria-label="Projects"
      className="flex overflow-x-auto border-b border-line bg-paper"
    >
      {projects.map((project) => (
        <Link
          key={project.id}
          href={`${path}?projectId=${encodeURIComponent(project.id)}`}
          aria-current={project.id === projectId ? "page" : undefined}
          className={`shrink-0 border-r border-line px-5 py-3 text-xs font-bold ${
            project.id === projectId
              ? "border-b-4 border-b-swiss-red pb-2"
              : "text-muted hover:text-ink"
          }`}
        >
          {project.name}
        </Link>
      ))}
    </nav>
  );
}

export function EmptyPanel({
  title,
  description,
}: {
  title: string;
  description: string;
}) {
  return (
    <div className="border border-line bg-paper p-8">
      <p className="text-lg font-bold">{title}</p>
      <p className="mt-2 max-w-xl text-sm leading-6 text-muted">
        {description}
      </p>
    </div>
  );
}
