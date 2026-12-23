import { seededRandom, systemRandom, withRandomSource } from "../shared/random";
import type { RandomSource } from "../shared/random";
import type { World } from "./world";

// A runtime stream belongs to the world and never enters the serialized save graph.
const worldSources = new WeakMap<World, RandomSource>();

export function setWorldRandomSource(world: World, source: RandomSource): void {
  worldSources.set(world, source);
}

export function withWorldRandom<T>(world: World, run: () => T): T {
  let source = worldSources.get(world);
  if (!source) {
    source = seededRandom(Math.floor(systemRandom() * 0x100000000));
    worldSources.set(world, source);
  }
  return withRandomSource(source, run);
}
