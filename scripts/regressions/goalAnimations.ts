import assert from "node:assert/strict";
import { createGoalInfo, createMatch } from "../../src/engine/international/matchInfo";
import { generateGoalDetails } from "../../src/engine/international/goalDetails";
import type { Position } from "../../src/engine/players/types";
import type { GoalEvent, InternationalMatch } from "../../src/engine/international/types";
import { withRandomSource } from "../../src/engine/shared/random";
import { getGoalAnimation, sample, sampleOnPitch, type GoalAnimation } from "../../src/ui/goalAnimations/animation";
import { distance, point, runningProfile } from "../../src/ui/goalAnimations/motion";
import { replayEvents } from "../../src/ui/goalAnimations/replayEvents";
import { getShootout, KICK_SECONDS } from "../../src/ui/goalAnimations/shootout";
import { spaceRuns } from "../../src/ui/goalAnimations/spacing";

function checkPitchEnds() {
  const match = createMatch("ESP", "ENG", "friendly");
  const info = match.goalInfo = createGoalInfo(8, 8);
  info.startingXI = { home: ["homeKeeper", "home"], away: ["awayKeeper", "away"] };
  info.startingPositions = { home: ["GK", "ST"], away: ["GK", "ST"] };
  for (const [minute, homeEnd] of [[1, 105], [45, 105], [46, 0], [90, 0],
    [91, 105], [105, 105], [106, 0], [120, 0]] as const) {
    for (const side of ["home", "away"] as const) {
      const goal: GoalEvent = { minute, side, scorerId: side, assistId: null,
        details: { situation: "openPlay", buildup: "individualPlay", finish: "shot", xG: 0.2, shotLocation: { x: 90, y: 40 } } };
      info.goals.push(goal);
      const clip = getGoalAnimation(match, goal)!;
      const end = side === "home" ? homeEnd : 105 - homeEnd;
      const shot = sampleOnPitch(clip, clip.ball, clip.shotTime);
      const scorer = sampleOnPitch(clip, clip.players[0].path, clip.shotTime);
      const net = sampleOnPitch(clip, clip.ball, clip.goalTime);
      assert.equal(net.x, end, `${side} goal at ${minute} minutes`);
      assert.ok(end === 0 ? scorer.x > shot.x && shot.x > net.x : scorer.x < shot.x && shot.x < net.x);
      assert.ok(end === 0 ? shot.y > 34 : shot.y < 34);
    }
  }
}

function checkFreeKicks() {
  const positions: Position[] = ["GK", "LB", "CB", "CB", "RB", "CDM", "CM", "CAM", "LW", "RW", "ST"];
  const flights = new Set<string>(), sizes = new Set<number>();
  for (let i = 0; i < 200; i++) {
    const match = createMatch("ESP", "ENG", "friendly");
    const info = match.goalInfo = createGoalInfo(1, 0);
    const goal: GoalEvent = { side: "home", minute: 32, scorerId: "k" + i, assistId: null };
    info.startingXI = { home: positions.map((_, j) => j === 6 ? goal.scorerId : "h" + j), away: positions.map((_, j) => "a" + j) };
    info.startingPositions = { home: positions, away: positions };
    goal.details = generateGoalDetails(goal, "CM");
    info.goals.push(goal);
    const clip = getGoalAnimation(match, goal)!;
    assert.ok(clip.freeKickFlight && clip.wall && clip.wallTime);
    flights.add(clip.freeKickFlight);
    sizes.add(clip.wall.length);
    const spot = clip.ball[0];
    assert.equal(distance(spot, sample(clip.ball, clip.shotTime)), 0);
    assert.ok(clip.shotTime >= 2);
    const keeper = clip.players.find(p => p.id === "a0")!.path[0];
    for (const player of clip.players.slice(1)) {
      const wall = clip.wall.includes(player.id);
      if (wall) {
        const pos = player.path[0];
        assert.ok(Math.abs(distance(spot, pos) - 9.15) < 1e-6);
        const sight = Math.abs((pos.x - spot.x) * (keeper.y - spot.y) - (pos.y - spot.y) * (keeper.x - spot.x));
        assert.ok(sight / distance(spot, keeper) > 1);
        for (const p of clip.players.filter(p => p.side === "home")) assert.ok(distance(pos, p.path[0]) > 1);
      }
      for (let t = clip.shotTime; t < clip.goalTime; t += 0.01) {
        const ball = sample(clip.ball, t);
        if (distance(ball, sample(player.path, t)) >= 1) continue;
        assert.ok(wall && clip.freeKickFlight !== "around");
        if (clip.freeKickFlight === "over") assert.ok(ball.z > 2.55);
        else assert.ok(ball.z < 0.15 && Math.abs(t - clip.wallTime) < 0.06);
      }
    }
    assert.ok(distance(spot, point(105, 34)) <= 30);
  }
  assert.deepEqual(flights, new Set(["over", "around", "under"]));
  assert.deepEqual(sizes, new Set([1, 2, 3, 4, 5]));
}

function checkMarkerStops() {
  // The assigned slot is occupied at the shot. The marker should settle
  // alongside the stationary attacker, even during a long celebration.
  const path = Array.from({ length: 31 }, (_, i) => ({ t: i / 10, x: 68 + i * 0.4, y: 34 }));
  const attacker = { t: 0, x: 80, y: 34 };
  spaceRuns([path], [{ id: "forward", side: "home", role: "ST", path: [attacker] }],
    [{ t: 0, x: 90, y: 34 }], 3, 7);
  let travel = 0;
  for (let i = 1; i < path.length; i++) {
    assert.ok(distance(path[i], attacker) >= 1.3);
    if (path[i - 1].t >= 3.5) travel += distance(path[i - 1], path[i]);
  }
  assert.ok(distance(path.at(-1)!, attacker) < 3, "Marker abandoned his assignment");
  assert.ok(travel < 1, "Marker kept circling a stationary attacker");
}

function checkDefence(clip: GoalAnimation) {
  const { players, defence, contacts, goalTime } = clip;
  assert.ok(defence && contacts);
  const defending = players.filter(p => p.side !== players[0].side && p.role !== "GK");
  for (const event of defence.press) {
    if (!event.id) continue;
    assert.ok(defending.some(p => p.id === event.id));
    assert.notEqual(event.id, event.cover);
  }
  for (const p of players) {
    if (p.role === "GK") continue;
    const { top } = runningProfile(p);
    for (let t = 0.1; t <= clip.shotTime; t += 0.1) {
      const a = sample(p.path, t - 0.1), b = sample(p.path, t);
      assert.ok(distance(a, b) <= top * 0.1 + 1e-6, "Player exceeded sprint speed");
      if (t < 0.2) continue;
      const prev = sample(p.path, t - 0.2);
      assert.ok(Math.hypot(b.x - 2 * a.x + prev.x, b.y - 2 * a.y + prev.y) <= 0.052,
        "Player accelerated or turned too abruptly");
    }
  }
  for (let t = 0; t <= goalTime; t += 0.05) {
    const positions = players.map(p => sample(p.path, t));
    for (const defender of defending) {
      const pos = positions[players.indexOf(defender)];
      assert.ok(positions.every(other => other === pos || distance(pos, other) >= 1),
        "Defender ran through another player");
    }
  }
}

function checkPassingRoutes(match: InternationalMatch, type: string) {
  const patterns = new Set<string>();
  for (let minute = 1; minute <= 18; minute++) {
    const copy = structuredClone(match);
    const goal = copy.goalInfo!.goals[0];
    goal.minute = minute;
    const clip = getGoalAnimation(copy, goal)!;
    const { ball, players } = clip, contacts = clip.contacts!;
    const opponents = players.filter(p => p.side !== goal.side);
    const line = (t: number) => opponents.map(p => sample(p.path, t).x).sort((a, b) => b - a)[1];
    assert.equal(contacts.at(-2)!.id, goal.assistId);
    assert.ok(ball.every(f => !f.roll || (f.arc ?? 0) < 0.5), "Ground pass lifted over a player");
    let reset = false;
    for (let i = 1; i < contacts.length; i++) {
      const t = contacts[i - 1].release, u = contacts[i].receive!;
      const from = sample(ball, t), to = sample(ball, u);
      const receiver = players.find(p => p.id === contacts[i].id)!;
      const limit = Math.max(52.5, from.x, line(t));
      assert.ok(sample(receiver.path, t).x <= limit, `${type} offside at release`);
      for (let time = t + 0.06; time < u - 0.06; time += 0.025) {
        const b = sample(ball, time);
        if (b.z < 0.55)
          assert.ok(opponents.every(p => distance(sample(p.path, time), b) >= 0.9), `${type} obstructed pass`);
      }
      if (from.x > to.x) reset = true;
      if (type === "throughBall" && i === contacts.length - 1) {
        const at = sample(receiver.path, u), end = contacts[i].release;
        patterns.add(at.x > line(u) ? "behind" : "in front");
        const pace = distance(at, sample(receiver.path, end)) / (end - u);
        if (pace >= 0.9 * runningProfile(receiver).top) patterns.add("in stride");
      }
      if (type === "tikiTaka") {
        assert.ok(distance(from, to) >= 5 && distance(from, to) <= 12);
        const previous = contacts.slice(0, i).findLast(c => c.id === receiver.id);
        if (previous) {
          assert.ok(distance(sample(receiver.path, previous.release), sample(receiver.path, u)) > 1.5);
          patterns.add("moving return");
        }
      }
    }
    if (type === "slowBuildup") {
      patterns.add(reset ? "reset" : "progress");
      if (new Set(contacts.map(c => c.id)).size < contacts.length) patterns.add("recycle");
    }
    if (type === "counterattack") {
      const carrier = contacts.findIndex(c => distance(sample(ball, c.receive!), sample(ball, c.release)) >= 16.99);
      assert.ok(ball[0].x < 52.5 && (carrier === 0 || carrier === 1));
      patterns.add(carrier ? "outlet" : "carry");
      if (carrier === 1) {
        const move = contacts[carrier], t = move.receive!;
        const player = players.find(p => p.id === move.id)!;
        const at = (time: number) => sample(player.path, time);
        const before = distance(at(t - 1), at(t));
        const after = distance(at(t), at(t + 1));
        assert.ok(after >= 0.85 * before && after >= 0.85 * runningProfile(player).top,
          "Outlet receiver lost sprint momentum");
        const lead = (dt: number) => distance(at(t + dt), sample(ball, t + dt));
        assert.ok(lead(0.3) > 1.25 && lead(0.3) < 1.8, "Outlet touch should run ahead within reach");
        assert.ok(Math.abs(lead(1) - 0.95) < 1e-6, "Runner did not catch the first touch");
      }
    }
  }
  if (type === "slowBuildup") assert.deepEqual(patterns, new Set(["reset", "progress", "recycle"]));
  if (type === "throughBall") assert.deepEqual(patterns, new Set(["behind", "in front", "in stride"]));
  if (type === "counterattack") assert.deepEqual(patterns, new Set(["outlet", "carry"]));
  if (type === "tikiTaka") assert.ok(patterns.has("moving return"));
}

function checkSequences() {
  const positions: Position[] = ["GK", "LB", "CB", "CB", "RB", "CDM", "CM", "CAM", "LW", "RW", "ST"];
  const seen = new Set<string>();
  const failDraw = () => assert.fail("Replay or goal description used the simulation stream");
  for (let i = 0; i < 3000; i++) {
    const goal: GoalEvent = { minute: 55, side: "home", scorerId: String(i), assistId: i % 3 ? "h4" : null, penalty: i === 0 };
    const scorer: Position = i % 5 === 0 ? "LB" : i % 5 === 1 ? "CM" : "ST";
    const details = goal.details = withRandomSource(failDraw, () => generateGoalDetails(goal, scorer, i % 2 ? "RB" : "CM"));
    const type = details.variant ?? details.buildup ?? details.situation;
    if (seen.has(type)) continue;
    seen.add(type);
    const match = createMatch("ESP", "ENG", "friendly");
    const info = match.goalInfo = createGoalInfo(1, 0);
    info.startingXI = { home: positions.map((_, j) => j === 10 ? goal.scorerId : "h" + j), away: positions.map((_, j) => "a" + j) };
    info.startingPositions = { home: positions, away: positions };
    info.goals.push(goal);
    const saved = JSON.parse(JSON.stringify(match));
    const clip = withRandomSource(failDraw, () => getGoalAnimation(match, goal));
    assert.ok(clip?.contacts);
    assert.deepEqual(clip, getGoalAnimation(saved, saved.goalInfo.goals[0]));
    if (["slowBuildup", "tikiTaka", "counterattack", "throughBall", "indirectFreeKick"].includes(type))
      checkPassingRoutes(match, type);
    if (details.situation === "openPlay" || details.situation === "corner" || details.situation === "indirectFreeKick")
      checkDefence(clip);
    else assert.equal(clip.defence, undefined);
    if (type === "counterattack" || type === "pressTurnover") assert.equal(clip.defence?.scheme, "recovery");
    if (type === "throughBall") {
      for (const [difference, expected] of [[15, "low"], [-15, "high"], [0, "mid"]] as const) {
        const copy = structuredClone(match);
        copy.goalInfo!.overallDifference = difference;
        const replay = getGoalAnimation(copy, copy.goalInfo!.goals[0])!;
        assert.equal(replay.defence?.scheme, expected);
        assert.deepEqual(replay.contacts, clip.contacts);
        assert.equal(replay.goalTime, clip.goalTime);
        // Celebration spacing after the goal depends on all players' final positions.
        const attack = (c: GoalAnimation) => c.players.filter(p => p.side === goal.side)
          .map(p => p.path.filter(f => f.t <= c.goalTime));
        assert.deepEqual(attack(replay), attack(clip));
      }
    }
    assert.equal(clip.players.length, 22);
    assert.equal(new Set(clip.players.map(p => p.id)).size, 22);
    assert.equal(clip.contacts.at(-1)?.id, goal.scorerId);
    assert.equal(clip.contacts.at(-1)?.release, clip.shotTime);
    if (goal.assistId) assert.equal(clip.contacts.at(-2)?.id, goal.assistId);
    for (const path of [clip.ball, ...clip.players.map(p => p.path)]) {
      assert.ok(path.every((p, j) => Number.isFinite(p.x + p.y + p.t) && (!j || path[j - 1].t < p.t)), type);
    }
    for (const contact of clip.contacts) {
      const player = clip.players.find(p => p.id === contact.id)!;
      for (const t of [contact.receive, contact.release]) {
        if (t === undefined) continue;
        const body = sample(player.path, t), ball = sample(clip.ball, t);
        assert.ok(Math.abs(Math.hypot(body.x - ball.x, body.y - ball.y) - 0.95) < 1e-6, type);
      }
      if (contact.receive !== undefined) {
        const next = clip.ball.find(f => f.t > contact.receive!);
        const fast = details.buildup === "counterattack" || details.buildup === "throughBall";
        for (let t = contact.receive; t < contact.release; t += 0.05) {
          const body = sample(player.path, t), ball = sample(clip.ball, t);
          const lead = player.side === goal.side ? 0.95 : -0.95;
          const extra = point(ball.x - body.x - lead, ball.y - body.y);
          if (fast && contact.receive > 0 && next?.roll && t < next.t) {
            assert.ok(extra.x >= -1e-6 && Math.hypot(extra.x, extra.y) <= 0.85, type);
          } else {
            assert.ok(Math.hypot(extra.x, extra.y) < 1e-6, type);
          }
          assert.equal(ball.z, 0, type);
        }
      }
    }
    if (details.finish === "shot" && type !== "chip" && type !== "deflection") {
      const shot = sample(clip.ball, clip.shotTime), net = sample(clip.ball, clip.goalTime);
      const speed = Math.hypot(net.x - shot.x, net.y - shot.y) / (clip.goalTime - clip.shotTime);
      const outside = shot.x < 88.5 || shot.y < 13.84 || shot.y > 54.16;
      assert.ok(outside ? speed >= 28 && speed <= 34 : speed >= 21 && speed <= 27, type);
    }
    if (details.finish === "header") {
      const shot = sample(clip.ball, clip.shotTime);
      const speed = distance(shot, sample(clip.ball, clip.goalTime)) / (clip.goalTime - clip.shotTime);
      assert.ok(speed >= 10 && speed <= 18 && shot.z > 1.5);
    }
    const passes = clip.contacts.slice(1).map((next, j) =>
      sample(clip.ball, next.receive!).x - sample(clip.ball, clip.contacts![j].release).x);
    if (details.buildup === "slowBuildup")
      assert.ok(passes.length >= 3 && passes.length <= 6);
    if (details.buildup === "counterattack") {
      const carrier = clip.contacts.slice(0, -1).find(c =>
        distance(sample(clip.ball, c.receive!), sample(clip.ball, c.release)) >= 16.99);
      assert.ok(clip.ball[0].x < 52.5 && carrier);
      assert.ok(passes.length >= 2 && passes.length <= 3 && passes.every(x => x > 0));
      const scorer = clip.players[0].path;
      assert.ok(distance(scorer[0], sample(scorer, 1)) > 1, "Striker waited for the last pass");
      assert.ok(scorer.some(p => p.t < clip.contacts!.at(-1)!.receive! &&
        p.velocity && Math.hypot(p.velocity.x, p.velocity.y) > 7), "No run in behind");
      const { receive: start, release: carry } = carrier;
      assert.ok(start !== undefined);
      const path = clip.players.find(p => p.id === carrier.id)!.path;
      assert.ok(distance(sample(path, carry - 0.2), sample(path, carry)) >
        distance(sample(path, start), sample(path, start + 0.2)), "Counter carrier did not accelerate");
    }
    if (type === "tikiTaka") {
      assert.ok(passes.length >= 4 && passes.length <= 7 && passes.at(-1)! > 0);
      assert.ok(clip.contacts.some((c, i) => c.id === clip.contacts![i + 2]?.id));
      for (const [i, dx] of passes.entries()) {
        const start = clip.contacts[i].release, end = clip.contacts[i + 1].receive!;
        const d = Math.hypot(dx, sample(clip.ball, end).y - sample(clip.ball, start).y);
        assert.ok(d >= 5 && d <= 12);
        const factor = d / (end - start) / (8 + d * 0.5);
        assert.ok(factor >= 0.9 && factor <= 1.1);
      }
    } else if (details.buildup === "throughBall") assert.ok(passes.length >= 2 && passes.length <= 3);
    if (details.buildup === "cross") assert.ok(passes.length >= 2 && passes.length <= 4);
    if (type === "oneTwo") assert.equal(clip.contacts[0].id, goal.scorerId);
    if (type === "cutback") assert.ok(passes.at(-1)! < 0);
    if (type === "directFreeKick") assert.ok(clip.wall && clip.wall.length >= 1 && clip.wall.length <= 5);
  }
  for (const type of ["penalty", "corner", "directFreeKick", "indirectFreeKick", "slowBuildup",
    "cross", "counterattack", "throughBall", "cutback", "overlap", "switchOfPlay", "oneTwo", "longBall",
    "pressTurnover", "soloRun", "rebound", "chip", "deflection", "shortCorner", "nearPost", "farPost", "longShot", "tikiTaka"])
    assert.ok(seen.has(type), type);
}

export function checkGoalAnimations() {
  checkPitchEnds();
  checkFreeKicks();
  checkMarkerStops();
  checkSequences();
  const match = createMatch("ESP", "ENG", "friendly");
  const info = match.goalInfo = createGoalInfo(0, 1);
  info.startingXI = { home: ["keeper", "defender", "fullback", "sentOff"], away: ["gk", "winger", "starter", "mid"] };
  info.startingPositions = { home: ["GK", "CB", "LB", "CB"], away: ["GK", "RW", "ST", "CM"] };
  info.cards = [
    { side: "home", type: "secondYellow", minute: 60, playerId: "sentOff" },
    { side: "home", type: "red", minute: 65, playerId: "keeper" },
    { side: "away", type: "yellow", minute: 30, playerId: "winger" }
  ];
  info.substitutions = [
    { side: "home", minute: 65, offId: "defender", onId: "newKeeper", keeperReplacement: true },
    { side: "away", minute: 68, offId: "starter", onId: "sub" },
    { side: "away", minute: 88, offId: "mid", onId: "later" }
  ];
  const goal: GoalEvent = { side: "away", minute: 78, scorerId: "sub", assistId: "winger" };
  info.goals.push(goal);
  assert.deepEqual(replayEvents(match), []);
  assert.equal(getGoalAnimation(match, goal), null);
  goal.details = { situation: "corner", finish: "header", xG: 0.2, shotLocation: { x: 92, y: 48 } };
  const saved = structuredClone(match);
  const animation = withRandomSource(() => assert.fail("Replay consumed simulation randomness"),
    () => getGoalAnimation(match, goal));
  assert.ok(animation);
  assert.equal(animation, getGoalAnimation(match, goal));
  assert.deepEqual(match, saved);
  assert.deepEqual(animation, getGoalAnimation(saved, saved.goalInfo!.goals[0]));
  assert.deepEqual(animation.players.map(p => p.id).sort(), ["fullback", "gk", "mid", "newKeeper", "sub", "winger"]);
  assert.equal(animation.players.find(p => p.id === "newKeeper")?.role, "GK");
  assert.equal(animation.players.find(p => p.id === "sub")?.role, "ST");
  const shot = sample(animation.ball, animation.shotTime);
  assert.equal(shot.x, 92 * 1.05);
  assert.ok(Math.abs(shot.y - 48 * 0.68) < 1e-6 && shot.z > 1.5);
  const finish = sample(animation.ball, animation.goalTime);
  assert.ok(finish.x === 105 && Math.abs(finish.y - 34) < 3.66);
  for (const path of [animation.ball, ...animation.players.map(p => p.path)]) {
    assert.ok(path.every((p, i) => Number.isFinite(p.x + p.y) && (!i || path[i - 1].t < p.t)));
  }

  match.homePenalties = ["O", "X", "O", "O", "X", "O"];
  match.awayPenalties = ["X", "O", "O", "O", "X", "X"];
  const earlier = { ...goal, minute: 70 };
  const missingPlayer = { ...goal, scorerId: "starter" };
  const mixed = { ...match, goalInfo: { ...info, goals: [earlier, missingPlayer, { ...goal, details: undefined }, goal] } };
  assert.deepEqual(replayEvents(mixed), [earlier, goal, null]);
  match.penaltyTakers = {
    home: match.homePenalties.map((_, i) => ({ playerId: "home" + i, name: "H" + i })),
    away: match.awayPenalties.map((_, i) => ({ playerId: "away" + i, name: "A" + i }))
  };
  const snapshot = structuredClone(match);
  const kicks = withRandomSource(() => assert.fail("Shootout replay consumed simulation randomness"),
    () => getShootout(match));
  assert.equal(kicks, getShootout(match));
  assert.deepEqual(match, snapshot);
  assert.deepEqual(kicks, getShootout(snapshot));
  assert.equal(kicks.length, 12);
  assert.equal(kicks[1].animation.players[1].id, "newKeeper");
  for (const [i, kick] of kicks.entries()) {
    const side = i % 2 ? "away" : "home";
    const round = Math.floor(i / 2);
    assert.equal(kick.side, side);
    assert.equal(kick.round, round + 1);
    assert.equal(kick.taker, match.penaltyTakers[side][round]);
    assert.equal(kick.animation.players[0].id, kick.taker?.playerId);
    assert.equal(kick.result === "Scored", (side === "home" ? match.homePenalties : match.awayPenalties)[round] === "O");
    assert.equal(kick.animation.duration, KICK_SECONDS);
    assert.deepEqual(sampleOnPitch(kick.animation, kick.animation.ball, kick.animation.shotTime), { x: 94, y: 34, z: 0 });
  }

  const reversed = { ...match, tie: "arena tie" };
  assert.equal(getShootout(reversed)[0].side, "away");
  const old = createMatch("ESP", "ENG", "friendly");
  old.goalInfo = createGoalInfo(0, 0);
  assert.deepEqual(replayEvents(old), []);
  old.homePenalties = ["O", "O", "O"];
  old.awayPenalties = ["X", "X", "O", "X"];
  assert.deepEqual(replayEvents(old), [null]);
  assert.deepEqual(getShootout(old).map(k => k.side), ["away", "home", "away", "home", "away", "home", "away"]);
  assert.equal(getShootout(old)[0].taker, undefined);

  // A legacy shootout can contain a fifth kick despite a 4–2 lead after four.
  for (const reversed of [false, true]) {
    const legacy = createMatch(reversed ? "HAI" : "CHI", reversed ? "CHI" : "HAI", "friendly");
    legacy.homePenalties = [...(reversed ? "OOOO" : "OXXOO")];
    legacy.awayPenalties = [...(reversed ? "OXXOO" : "OOOO")];
    const saved = structuredClone(legacy);
    const replay = getShootout(legacy);
    assert.equal(replay.length, 8);
    assert.equal(legacy[replay.at(-1)!.side], "HAI");
    assert.equal(replay.at(-1)!.round, 4);
    assert.deepEqual(legacy, saved);
  }

  const outcomes = new Set<string>();
  for (let i = 0; i < 40; i++) {
    for (const kick of getShootout({ ...old, home: String(i) })) {
      const { ball, goalTime, players } = kick.animation;
      const atLine = sample(ball, goalTime);
      outcomes.add(kick.result);
      if (kick.result === "Saved") {
        assert.ok(ball.every(p => p.x < 105));
        assert.equal(atLine.y, sample(players[1].path, goalTime).y);
      } else {
        assert.equal(atLine.x, 105);
        assert.equal(Math.abs(atLine.y - 34) > 3.66, kick.result === "Wide");
        assert.equal(atLine.z > 2.44, kick.result === "Over the bar");
      }
    }
  }
  assert.equal(outcomes.size, 4);
}
