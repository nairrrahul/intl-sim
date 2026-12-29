export function RealAfconQualifyingToggle({ checked, onChange, newGame }: {
  checked: boolean;
  onChange: (enabled: boolean) => void;
  newGame?: boolean;
}) {
  return (
    <label className="flex cursor-pointer items-start gap-3">
      <input type="checkbox" className="mt-1 accent-accent-yellow" checked={checked}
        onChange={event => onChange(event.target.checked)} />
      <span>
        <span className="block text-sm font-semibold">Enable Real AFCON Qualifying Format</span>
        <span className="block text-xs text-navy-300">
          Hosts enter Pot 1 and qualify automatically alongside the best non-host in their group.{" "}
          {newGame
            ? "Enable real-life groups to use the 2027 preliminary ties and qualifying groups."
            : "Changes apply when the next qualifying cycle starts."}
        </span>
      </span>
    </label>
  );
}
