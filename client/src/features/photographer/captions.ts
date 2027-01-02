import type { Verdict } from "./spots";

/** Shown under the photo, or alone when there is none. */
const CAPTIONS: Record<Verdict, readonly string[]> = {
  clean: [
    "Fix jadi foto profil",
    "Ganteng, untung pakai helm",
    "Miringnya niat banget, Bang",
    "20 ribu, Bang. Canda, gratis",
    "Mertua auto kasih restu",
  ],
  slid: [
    "Bannya joget, lo-nya ikutan",
    "Itu ngepot apa kepeleset?",
    "Bilang aja sengaja",
    "Jantung ketinggalan di belakang",
  ],
  crashed: [
    "Kangen aspal ya, Bang?",
    "Rebahan kok di sini",
    "Motornya minta tiduran",
    "Gaya 10, mendarat 0",
    "Tenang, ini masuk album",
    "Malah turu",
  ],
  slow: [
    "Kepelanan, abang fotonya keburu ngopi",
    "Pelan amat, lagi nganter galon?",
    "Nggak difoto, dikira motor parkir",
  ],
  "off-road": [
    "Itu rumput, Bang, bukan jalan",
    "Abang fotonya nyari lo di semak",
    "Nggak difoto, dikira kambing lepas",
  ],
};

const lastShown = new Map<Verdict, string>();

/** Never the same line twice in a row. */
export function captionFor(verdict: Verdict): string {
  const fresh = CAPTIONS[verdict].filter((line) => line !== lastShown.get(verdict));
  const line = fresh[Math.floor(Math.random() * fresh.length)]!;
  lastShown.set(verdict, line);
  return line;
}
