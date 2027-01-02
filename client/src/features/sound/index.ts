import { Sound, SOUND_GROUPS, type SoundGroup } from "../../audio/sound";
import type { Feature } from "../../game/feature";
import { defineSetting } from "../../game/settings";
import { settingRow, type Volume, volumeRow, VOLUMES } from "../../game/setting-rows";
import { slots } from "../../game/shell";

const power = defineSetting("sound", ["on", "off"]);
const LABELS: Record<SoundGroup, string> = { engine: "Mesin", road: "Ban, rem, benturan", nature: "Angin, hujan, alam", others: "Teman dan klakson", music: "Musik menu" };
const masterVolume = defineSetting<Volume>("volume", VOLUMES);
const groupVolumes = SOUND_GROUPS.map((group) => ({ group, setting: defineSetting<Volume>(`volume-${group}`, VOLUMES) }));

export default {
  mount(game) {
    const sound = new Sound();
    const sampleOf = (group: SoundGroup) => () => {
      power.set("on");
      sound.start(game.bikeSpec);
      sound.playSample(group);
    };
    slots.settings.sound.append(
      settingRow("Suara", power, [["on", "Nyala"], ["off", "Mati"]]),
      volumeRow("Semua", masterVolume, sampleOf("engine")),
      ...groupVolumes.map(({ group, setting }) => volumeRow(LABELS[group], setting, sampleOf(group))),
    );
    power.watch((value) => sound.setMuted(value === "off"));
    masterVolume.watch((value) => sound.setVolume("all", Number(value) / 100));
    for (const { group, setting } of groupVolumes) setting.watch((value) => sound.setVolume(group, Number(value) / 100));

    const musicVolume = groupVolumes.find(({ group }) => group === "music")!.setting;
    const isMusicHeard = () => !game.isPlaying && power.value === "on" && masterVolume.value !== "0" && musicVolume.value !== "0";
    const playOrStopMusic = () => (isMusicHeard() ? sound.playMenuMusic() : sound.stopMenuMusic());
    let hasTapped = false;
    const followMenu = () => {
      if (hasTapped) playOrStopMusic();
    };
    for (const setting of [power, masterVolume, musicVolume]) setting.watch(followMenu);
    game.events.on("screen", followMenu);

    game.events.on("start", () => sound.start(game.bikeSpec));
    // The bike can still be downloading when a room gathers, so the engine is chosen again when the ride begins.
    game.events.on("screen", (screen) => {
      if (screen === "ride") sound.start(game.bikeSpec);
    });
    game.events.on("speaking", () => sound.setDucked([...game.speaking].some((id) => id !== game.ownId)));
    // iOS stops audio after a call or a lock, and only a finished tap may start it again.
    for (const tap of ["pointerup", "touchend", "click"]) {
      document.addEventListener(tap, () => {
        if (!hasTapped) {
          hasTapped = true;
          playOrStopMusic();
        }
        sound.resume();
      });
    }
    document.addEventListener("visibilitychange", () => (document.hidden ? sound.suspend() : sound.resume()));

    game.onFrame(() => {
      const { telemetry, controls, isPlaying, isParked, screen } = game;
      sound.update({ telemetry, isHonking: isPlaying && !isParked && controls.isHonking, isRiding: isPlaying && screen !== "pause", isEngineOn: !isParked });
    });
  },
} satisfies Feature;
