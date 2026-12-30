import type { MatchModalOptions } from "../../engine/world/world";
import { Panel } from "./common";

const choices = [
  ["viewYellowCards", "View Yellow Cards", "Show bookings in the timeline. Dismissals and card totals stay visible."],
  ["viewAllSubstitutions", "View All Substitutions", "Show every recorded substitution, including changes unrelated to goals or cards."],
  ["generateMatchMomentumGraph", "Generate Match Momentum Graph", "Show estimated attacking pressure below the events when you open a match report."]
] as const;

export function MatchModalOptionsPanel({ options, onChange }: {
  options: MatchModalOptions;
  onChange: (key: keyof MatchModalOptions, enabled: boolean) => void;
}) {
  return (
    <Panel title="Match Modal Options">
      <div className="divide-y divide-navy-700">
        {choices.map(([key, label, description]) => (
          <label key={key} className="flex cursor-pointer items-start gap-3 p-4">
            <input type="checkbox" className="mt-1 accent-accent-yellow" checked={options[key]}
              onChange={event => onChange(key, event.target.checked)} />
            <span>
              <span className="block text-sm font-semibold">{label}</span>
              <span className="block text-xs text-navy-300">{description}</span>
            </span>
          </label>
        ))}
      </div>
    </Panel>
  );
}
