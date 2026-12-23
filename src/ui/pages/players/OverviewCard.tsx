import type { ReactNode } from "react";

export function OverviewCard({ title, children, className = "" }: { title: string; children: ReactNode; className?: string }) {
  return (
    <section className={`panel min-w-0 p-4 sm:p-5 xl:p-6 ${className}`}>
      <h2 className="mb-4 text-base font-semibold sm:text-lg">{title}</h2>
      {children}
    </section>
  );
}
