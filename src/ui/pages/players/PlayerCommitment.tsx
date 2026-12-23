import { useState } from "react";
import type { CSSProperties } from "react";
import { getNationName } from "../../../engine/nations/nations";
import { getPlayerName } from "../../../engine/players/display";
import { getPrimaryNationalityPreference } from "../../../engine/players/nationality";
import type { Player } from "../../../engine/players/types";
import { useGameStore } from "../../../store/gameStore";
import { ConfirmDialog, NationTag } from "../../components/common";
import { OverviewCard } from "./OverviewCard";

function ForceCommitment({ player, secondaryNationality }: { player: Player; secondaryNationality: string }) {
  const forceCommitment = useGameStore(s => s.godForcePlayerCommitment);
  const [pendingNation, setPendingNation] = useState<string | null>(null);

  return (
    <div className="mt-4 border-t border-navy-700 pt-3">
      <p className="mb-2 text-sm text-navy-200">Force commitment</p>
      <div className="flex flex-wrap gap-2">
        {[player.primaryNationality, secondaryNationality].map(code => (
          <button key={code} type="button" className="btn-ghost btn-sm" onClick={() => setPendingNation(code)}>
            Commit to {getNationName(code)}
          </button>
        ))}
      </div>
      {pendingNation && (
        <ConfirmDialog
          title="Force commitment"
          message={`Permanently commit ${getPlayerName(player)} to ${getNationName(pendingNation)}? This cannot be undone.`}
          confirmLabel="Commit player"
          onCancel={() => setPendingNation(null)}
          onConfirm={() => {
            setPendingNation(null);
            forceCommitment(player.id, pendingNation);
          }}
        />
      )}
    </div>
  );
}

export function CommitmentMeter({ player, godMode }: { player: Player; godMode: boolean }) {
  const decision = player.nationalityDecision;
  const secondaryNationality = player.secondaryNationality;
  const hasSecondaryNationality = !!secondaryNationality;
  const forceControls = godMode && !player.isRetired && player.caps === 0 && secondaryNationality && !decision?.commitment
    ? <ForceCommitment key={player.id} player={player} secondaryNationality={secondaryNationality} />
    : null;
  if (hasSecondaryNationality && !decision) {
    return (
      <OverviewCard title="Commitment">
        <p className="text-sm text-navy-300">Commitment information is unavailable.</p>
        {forceControls}
      </OverviewCard>
    );
  }

  const committedNation = decision?.commitment?.nationCode ?? (hasSecondaryNationality ? null : player.primaryNationality);
  const primaryPreference = getPrimaryNationalityPreference(player);
  const rows = secondaryNationality && decision
    ? [
      { code: player.primaryNationality, preference: primaryPreference },
      { code: secondaryNationality, preference: 1 - primaryPreference }
    ]
    : [{ code: player.primaryNationality, preference: 1 }];

  return (
    <OverviewCard title="Commitment">
      <div className="space-y-3">
        {rows.map(({ code, preference }) => {
          const percentage = Math.round(preference * 100);
          const committed = committedNation === code;
          const mutedAlternative = committedNation !== null && !committed;
          const attempts = decision?.persuasionAttempts[code] ?? 0;
          const fillStyle: CSSProperties = {
            width: `${percentage}%`,
            backgroundColor: committed ? "#22c55e" : mutedAlternative ? "#ef4444" : undefined,
            backgroundImage: committed || mutedAlternative
              ? undefined
              : "linear-gradient(to right, #ef4444 0%, #facc15 52%, #22c55e 100%)",
            backgroundSize: `${percentage > 0 ? 10000 / percentage : 100}% 100%`
          };
          return (
            <div key={code} className={mutedAlternative ? "opacity-50 grayscale" : ""}>
              <div className="mb-1.5 flex flex-wrap items-center gap-2 text-sm">
                <NationTag code={code} label="name" />
                <span className="ml-auto tabular-nums text-navy-200">{percentage}%</span>
                {hasSecondaryNationality && (
                  <span
                    className="inline-flex h-5 w-5 items-center justify-center rounded-full border border-navy-500 text-[11px] font-bold text-navy-200"
                    data-tooltip={`${attempts} persuasion ${attempts === 1 ? "attempt" : "attempts"} from`}
                    data-tooltip-flag={code}
                    aria-label={`${attempts} persuasion ${attempts === 1 ? "attempt" : "attempts"} from ${code}`}
                    tabIndex={0}
                  >i</span>
                )}
                {committed && (
                  <span className="font-bold text-green-400" role="img" aria-label="Committed">
                    ✓
                  </span>
                )}
              </div>
              <div
                className="h-1.5 overflow-hidden rounded-full bg-navy-700"
                role="progressbar"
                aria-label={`${code} commitment preference`}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={percentage}
              >
                <div className="h-full rounded-full transition-[width]" style={fillStyle} />
              </div>
            </div>
          );
        })}
      </div>
      {forceControls}
    </OverviewCard>
  );
}
