import type { Position, SecondPosition } from "../players/types";

export interface SquadFilePlayer {
  id: string;
  name: string;
  age: number;
  position: Position;
  overall: number;
  potential: number;
  secondPositions: SecondPosition[];
}

export interface SquadFileRoster {
  nationCode: string;
  nationName: string;
  formation: string;
  overall: number;
  startingXI: { slot: Position | null; player: SquadFilePlayer | null }[];
  substitutes: SquadFilePlayer[];
}

export interface SquadFile {
  seasonYear: number;
  window?: string | null;
  squads: SquadFileRoster[];
  u20Squads?: SquadFileRoster[];
  olympicSquads?: SquadFileRoster[];
}
