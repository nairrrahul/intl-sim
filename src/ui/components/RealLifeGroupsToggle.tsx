export function RealLifeGroupsToggle({ checked, onChange }: {
  checked: boolean;
  onChange: (enabled: boolean) => void;
}) {
  return (
    <label className="flex cursor-pointer items-start gap-3">
      <input type="checkbox" className="mt-1 accent-accent-yellow" checked={checked}
        onChange={event => onChange(event.target.checked)} />
      <span>
        <span className="block text-sm font-semibold">Enable real-life groups</span>
        <span className="block text-xs text-navy-300">
          Use real-life groups for the first edition of supported competitions. If disabled, random draws will be used instead.
        </span>
      </span>
    </label>
  );
}
