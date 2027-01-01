import { expect, test } from "vitest";
import { talkLookOf } from "./talk-look";

const lookOf = (status: Parameters<typeof talkLookOf>[0]["status"], isTalking = false, isAsking = false) =>
  talkLookOf({ status, isTalking }, isAsking, "hold");

test("the button says whether the voice is connected before anyone presses it", () => {
  expect(lookOf("connecting")).toMatchObject({ look: "waiting", short: "Nyambungin" });
  expect(lookOf("reconnecting")).toMatchObject({ look: "waiting", short: "Nyoba lagi" });
  expect(lookOf("failed")).toMatchObject({ look: "failed", short: "Gagal" });
  expect(lookOf("on")).toMatchObject({ look: "quiet", short: "Tahan" });
});

test("it only looks live while the others can hear the rider", () => {
  expect(lookOf("on", false, true).look).toBe("opening");
  expect(lookOf("reconnecting", false, true).look).toBe("waiting");
  expect(lookOf("on", true, true).look).toBe("live");
});
