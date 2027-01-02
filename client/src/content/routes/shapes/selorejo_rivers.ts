/** The Kali Konto and an irrigation channel, © OpenStreetMap contributors, ODbL 1.0. Moved with the road shape and thinned. */
export default {
  river: {
    halfWidth: 9,
    /** Downstream, as world x and z. */
    points: [
      [-292, 24], [-255, -13], [-214, -50], [-187, -87], [-174, -124], [-174, -158],
      [-184, -176], [-193, -199], [-206, -238], [-207, -268], [-197, -276], [-153, -266],
      [-144, -273], [-123, -284], [-61, -318], [51, -364], [116, -407],
    ],
    bridge: { start: 400, end: 440 },
  },
  channel: {
    halfWidth: 0.9,
    points: [
      [-160, -44], [-159, -57], [-151, -76], [-142, -87], [-134, -95], [-105, -113],
      [-89, -143], [-61, -150], [-49, -157], [-33, -171],
    ],
    bridge: { start: 174, end: 188 },
  },
  /** Placed by hand, from how the place looks: metres along the road and from its middle, positive to the right. */
  fields: [
    { crop: "rice", from: 262, to: 344, near: -24, far: -7 },
    { crop: "rice", from: 344, to: 386, near: -24, far: -14.4 },
    { crop: "maize", from: 300, to: 388, near: 9, far: 22 },
    { crop: "maize", from: 448, to: 512, near: -23, far: -8 },
    { crop: "rice", from: 548, to: 632, near: 9, far: 24 },
    { crop: "rice", from: 548, to: 632, near: -24, far: -7 },
  ],
  hut: { s: 395, d: -9 },
  houses: [{ s: 462, d: 14 }, { s: 478, d: 19 }, { s: 494, d: 13 }, { s: 513, d: 18 }, { s: 530, d: 14 }],
} as const;
