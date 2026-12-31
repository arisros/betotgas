import { expect, it } from "vitest";
import fixtures from "../../../../../docs/voice-fixtures.json";
import { CHANNEL, parse } from "./protocol";
import { START, next, type Happening } from "./state";

it("reads every message that the server tests against", () => {
  expect(CHANNEL).toBe(fixtures.channel);
  expect(fixtures.toMember.map((message) => parse(JSON.stringify(message)))).toEqual(fixtures.toMember);
});

it("sends mutes the way the server reads them", () => {
  const [mute, unmute] = fixtures.fromMember;
  const on: Happening[] = [{ type: "listen" }, { type: "connected" }, { type: "message", message: { type: "hello", version: 1, slots: 4 } }];
  let state = on.reduce((state, happening) => next(state, happening)[0], START);
  for (const [isMuted, message] of [[true, mute], [false, unmute]] as const) {
    const [after, effects] = next(state, { type: "mute", member: "galih", isMuted });
    expect(effects).toEqual([{ do: "tell", message }]);
    state = after;
  }
});

it.each([["{"], ["null"], ["[]"], ['{"type":"somethingNewer"}'], [undefined]])("ignores %s", (text) => {
  expect(parse(text)).toBeUndefined();
});
