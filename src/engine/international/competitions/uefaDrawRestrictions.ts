const forbiddenPairs = [
  ["ESP", "GIB"],
  ["ARM", "AZE"],
  ["KVX", "SRB"],
  ["KVX", "BIH"],
  ["KVX", "RUS"],
  ["RUS", "UKR"],
  ["UKR", "BLR"]
] as const;

export function isForbiddenUefaPairing(first: string, second: string): boolean {
  return forbiddenPairs.some(([a, b]) => (first === a && second === b) || (first === b && second === a));
}
