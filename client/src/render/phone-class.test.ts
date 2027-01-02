import { expect, test } from "vitest";
import { isModestPhone } from "./phone-class";

const ANDROID = "Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36";
const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Mobile/15E148 Safari/604.1";
const MAC = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36";

test.each([
  "ANGLE (Qualcomm, Adreno (TM) 619, OpenGL ES 3.2)", "Adreno (TM) 710", "Adreno (TM) 720", "Adreno (TM) 810",
  "Mali-G57 MC2", "Mali-G615 MC2", "Mali-G68", "ANGLE (Samsung Xclipse 540) on Vulkan", "PowerVR Rogue GE8320", "",
])("an Android phone with %s starts with light graphics", (chip) => expect(isModestPhone(ANDROID, chip)).toBe(true));

test.each([
  "ANGLE (Qualcomm, Adreno (TM) 740, OpenGL ES 3.2)", "Adreno (TM) 750", "Adreno (TM) 830", "Mali-G715-Immortalis MC11",
  "Immortalis-G720 MC12", "Mali-G715", "ANGLE (Samsung Xclipse 940) on Vulkan", "PowerVR D-Series DXT-48-1536",
])("an Android phone with %s adapts its graphics", (chip) => expect(isModestPhone(ANDROID, chip)).toBe(false));

test("iPhones and computers adapt their graphics", () => {
  expect(isModestPhone(IPHONE, "Apple GPU")).toBe(false);
  expect(isModestPhone(MAC, "ANGLE (Apple, ANGLE Metal Renderer: Apple M1, Unspecified Version)")).toBe(false);
});
