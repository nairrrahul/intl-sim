export const afcon2027Ties = [
  { home: "DJI", away: "SSD", group: "B" },
  { home: "CHA", away: "BDI", group: "I" },
  { home: "SOM", away: "MRI", group: "C" },
  { home: "SEY", away: "LES", group: "A" },
  { home: "ERI", away: "SWZ", group: "D" },
  { home: "STP", away: "ETH", group: "J" }
];

const directEntrants: Record<string, string[]> = {
  A: ["MAR", "GAB", "NIG"],
  B: ["ANG", "EGY", "MWI"],
  C: ["CIV", "GAM", "GHA"],
  D: ["KEN", "RSA", "GUI"],
  E: ["COD", "EQG", "ZIM", "SLE"],
  F: ["BFA", "BEN", "MTN", "CTA"],
  G: ["CMR", "COM", "CGO", "NAM"],
  H: ["UGA", "TUN", "LBY", "BOT"],
  I: ["ALG", "ZAM", "TOG"],
  J: ["SEN", "MOZ", "SUD"],
  K: ["MLI", "CPV", "RWA", "LBR"],
  L: ["TAN", "NGA", "GNB", "MAD"]
};

/** Keep both possible winners in their assigned group until the ties are decided. */
export function afcon2027GroupCandidates(hosts: string[]): Record<string, string[]> | undefined {
  const groups: Record<string, string[]> = {};
  for (const [name, teams] of Object.entries(directEntrants)) {
    const host = teams.find(code => hosts.includes(code));
    groups[name] = host ? [host, ...teams.filter(code => code !== host)] : [...teams];
  }
  // A custom host in the preliminaries or two hosts in one group require a fresh draw.
  if (!hosts.every(host => Object.values(groups).some(teams => teams[0] === host))) return undefined;
  for (const { home, away, group } of afcon2027Ties) groups[group].push(home, away);
  return groups;
}
