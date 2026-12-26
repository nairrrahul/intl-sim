import type { CardEvent } from "../../engine/international/types";

export function DisciplineCard({ type, title }: { type: CardEvent["type"]; title?: string }) {
  const label = title ?? (type === "yellow" ? "Yellow card" : type === "red" ? "Red card" : "Second yellow, sent off");
  return (
    <span role="img" aria-label={label} title={label} className="inline-flex items-center align-middle mx-1">
      {type !== "red" && <span className="w-2.5 h-3.5 rounded-sm bg-yellow-400" />}
      {type !== "yellow" && <span className={`w-2.5 h-3.5 rounded-sm bg-red-500 ${type === "secondYellow" ? "-ml-1 -translate-y-0.5" : ""}`} />}
    </span>
  );
}
