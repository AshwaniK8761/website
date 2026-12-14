export const SNOW_GLOBE_WIDTH = 128;
export const SNOW_GLOBE_HEIGHT = 56;

export type SnowGlobePhase = "day" | "dusk" | "night";

type PixelRect = [x: number, y: number, width: number, height: number];
type RidgePoint = [x: number, y: number];

const landscapes = {
  day: {
    sky: ["#5da5db", "#a9daff", "#c3ddf3"],
    ridges: ["#9ab0d5", "#91a8cf"],
    ground: ["#80af55", "#659640", "#598737", "#add05c", "#e7e984"],
    path: ["#b2a15c", "#cfbb73"],
    fence: ["#946539", "#b89a59"],
    cottage: ["#f5ead4", "#fff8e7", "#d8d3bf", "#17335f", "#345784", "#4a6fa2", "#af6747", "#d2e5ee"],
    tree: ["#73452b", "#503822", "#275628", "#3d722f", "#619341"],
    celestial: { x: 101, y: 8, color: "#ffdc90", glow: "rgba(255, 222, 148, .55)", center: "#ffe3a2" },
  },
  dusk: {
    sky: ["#4a3c68", "#ca7073", "#ff9e61", "#ffc669"],
    ridges: ["#a77f98", "#98728e"],
    ground: ["#b09237", "#a37b26", "#896222", "#c1a048", "#d8b344"],
    path: ["#ae7933", "#d3a153"],
    fence: ["#8b5a36", "#b58645"],
    cottage: ["#f6d494", "#ffe0a6", "#d4a974", "#252b4e", "#434a76", "#5b5d8b", "#a65835", "#ffe8a5"],
    tree: ["#864825", "#623820", "#4a4c21", "#67672a", "#8b7a35"],
    celestial: { x: 74, y: 27, color: "#fff390", glow: "rgba(255, 208, 83, .68)", center: "#fffbd1" },
  },
  night: {
    sky: ["#0c1029", "#182651", "#293e70"],
    ridges: ["#30457b", "#202e5c"],
    ground: ["#172544", "#101c36", "#182647", "#263958", "#b2b772"],
    path: ["#212941", "#555046"],
    fence: ["#424b64", "#566179"],
    cottage: ["#354566", "#455576", "#2b395a", "#101a38", "#23365f", "#304775", "#423641", "#ffdc83"],
    tree: ["#25263a", "#151b2e", "#121e38", "#264471", "#406495"],
    celestial: { x: 19, y: 9, color: "#f5e7ba", glow: "rgba(223, 224, 255, .25)", center: "#fff5d1" },
  },
};

const distantRidge: RidgePoint[] = [
  [0, 34], [13, 33], [28, 36], [39, 34], [43, 32], [47, 30], [51, 28],
  [59, 29], [62, 30], [65, 31], [70, 32], [74, 33], [82, 32],
  [89, 33], [95, 34], [104, 35], [111, 34], [116, 31], [123, 30],
];

const nearRidge: RidgePoint[] = [
  [0, 42], [13, 40], [26, 40], [40, 41], [50, 40], [54, 40], [61, 39],
  [66, 39], [70, 38], [75, 38], [78, 37], [88, 37], [92, 38], [100, 39],
  [108, 40], [122, 41],
];

const stars: PixelRect[] = [
  [36, 15, 1, 1], [39, 7, 1, 1], [41, 5, 1, 1], [51, 13, 1, 2],
  [61, 5, 1, 1], [61, 15, 1, 1], [70, 17, 1, 1], [72, 23, 1, 1],
  [84, 25, 1, 1], [106, 7, 1, 1], [123, 20, 1, 1],
];

export function drawSnowGlobeLandscape(context: CanvasRenderingContext2D, phase: SnowGlobePhase): void {
  const { sky, ridges, ground, path, fence, cottage, tree, celestial } = landscapes[phase];
  const width = SNOW_GLOBE_WIDTH;
  const height = SNOW_GLOBE_HEIGHT;

  const paint = (color: string | CanvasGradient, ...rectangles: PixelRect[]) => {
    context.fillStyle = color;
    rectangles.forEach(([x, y, pixelWidth, pixelHeight]) => {
      context.fillRect(x, y, pixelWidth, pixelHeight);
    });
  };

  const ridge = (points: RidgePoint[], color: string, verticalOffset = 0) => {
    context.fillStyle = color;
    for (let index = 0; index < points.length; index += 1) {
      const [x, y] = points[index];
      const end = points[index + 1]?.[0] ?? width;
      context.fillRect(x, y + verticalOffset, end - x, height - y - verticalOffset);
    }
  };

  const glow = (x: number, y: number, radius: number, color: string) => {
    const gradient = context.createRadialGradient(x, y, 0, x, y, radius);
    gradient.addColorStop(0, color);
    gradient.addColorStop(1, "transparent");
    paint(gradient, [x - radius, y - radius, radius * 2, radius * 2]);
  };

  const skyGradient = context.createLinearGradient(0, 0, 0, 38);
  sky.forEach((color, index) => skyGradient.addColorStop(index / (sky.length - 1), color));
  paint(skyGradient, [0, 0, width, height]);

  if (phase === "dusk") {
    for (let y = 3; y < 32; y += 4) {
      paint("rgba(41, 29, 72, .09)", [0, y, width, 1]);
      for (let x = y % 3; x < width; x += 4) {
        paint("rgba(41, 29, 72, .14)", [x, y + 1, 1, 1]);
      }
    }
    paint("#633c43", [65, 10, 1, 1], [66, 11, 1, 1], [67, 12, 1, 1],
      [68, 11, 1, 1], [69, 10, 1, 1], [80, 11, 1, 1], [81, 12, 1, 1], [82, 11, 1, 1]);
  } else if (phase === "night") {
    paint("#bec8e7", ...stars);
    paint("#8190bd", [47, 6, 1, 5], [45, 8, 5, 1], [77, 9, 1, 5], [75, 11, 5, 1]);
    paint("#e7eeff", [46, 7, 2, 2], [76, 10, 2, 2]);
  } else {
    paint("#fcffff", [66, 18, 7, 2], [68, 17, 3, 1], [4, 11, 6, 1], [6, 10, 3, 1]);
    paint("#d9efff", [68, 20, 4, 1], [5, 12, 3, 1]);
  }

  const { x: sunX, y: sunY } = celestial;
  glow(sunX, sunY, 10, celestial.glow);
  paint(celestial.color, [sunX - 3, sunY - 5, 6, 10], [sunX - 4, sunY - 4, 8, 8],
    [sunX - 5, sunY - 2, 10, 4]);
  paint(celestial.center, [sunX - 2, sunY - 3, 4, 5], [sunX - 3, sunY - 2, 6, 3]);
  if (phase === "night") {
    paint("#ded6b9", [sunX - 3, sunY - 2, 2, 2], [sunX + 1, sunY + 2, 2, 1]);
  }

  ridge(distantRidge, ridges[0]);
  ridge(distantRidge, ridges[1], phase === "night" ? 1 : 3);
  ridge(nearRidge, ground[0]);
  paint(ground[1], [0, 48, width, 8]);

  for (let x = 0; x < width; x += 2) {
    const seed = (x * 73 + 29) % 101;
    paint(ground[seed < 47 ? 1 : 2], [x, 47 + seed % 8, 1, 1]);
    if (x > 64 && seed % 6 === 0) {
      paint(ground[phase === "night" ? 3 : 4], [x, 48 + seed % 6, 1, 1]);
    }
  }

  paint(path[0], [16, 46, 8, 3], [16, 49, 29, 3], [32, 51, 25, 1]);
  paint(path[1], [18, 46, 7, 2], [18, 49, 15, 1], [31, 50, 20, 1]);
  paint(fence[0], [45, 42, 33, 1], [45, 45, 33, 1]);
  for (let x = 45; x <= 78; x += 4) {
    paint(fence[1], [x, 41, 1, 6]);
  }

  const [siding, trim, sidingShade, roof, roofMid, roofLight, chimney, windowLight] = cottage;
  paint(sidingShade, [8, 30, 26, 18]);
  paint(siding, [8, 31, 26, 2], [8, 34, 26, 2], [8, 38, 26, 3], [8, 42, 26, 2], [8, 45, 26, 2]);
  paint(trim, [8, 30, 26, 1], [8, 37, 26, 1], [8, 44, 26, 1]);
  paint(chimney, [27, 13, 4, 10], [26, 12, 6, 1]);
  paint(roof, [4, 29, 35, 1], [6, 27, 31, 2], [8, 25, 27, 2], [10, 23, 23, 2],
    [12, 21, 19, 2], [14, 19, 15, 2], [16, 17, 11, 2], [18, 16, 7, 1], [20, 15, 4, 1]);
  paint(roofMid, [8, 25, 26, 1], [12, 21, 18, 1], [16, 17, 10, 1], [6, 27, 29, 1]);
  paint(roofLight, [10, 23, 12, 1], [14, 19, 8, 1], [19, 16, 4, 1]);

  if (phase === "night") {
    glow(13, 36, 8, "rgba(255, 198, 99, .30)");
    glow(29, 36, 8, "rgba(255, 198, 99, .30)");
    paint(sidingShade, [19, 19, 6, 7]);
    paint(trim, [19, 19, 6, 1]);
  }

  paint(roofMid, [10, 33, 7, 6], [25, 33, 7, 6], [17, 38, 8, 10]);
  paint(roof, [11, 34, 5, 4], [26, 34, 5, 4], [18, 39, 6, 8], [20, 20, 4, 4]);
  paint(windowLight, [12, 34, 1, 3], [14, 34, 1, 3], [27, 34, 1, 3],
    [29, 34, 1, 3], [21, 21, 1, 2]);
  paint(phase === "night" ? "#b7996e" : "#b39852", [22, 43, 1, 1]);

  // The small figure and bench sit just in front of the fence.
  paint(fence[0], [49, 44, 12, 2], [48, 46, 14, 1], [49, 47, 1, 2], [60, 47, 1, 2]);
  paint(phase === "night" ? "#8a94ad" : "#fff1d4", [54, 41, 3, 5]);
  paint(phase === "night" ? "#73798a" : "#edbd91", [54, 40, 2, 2]);
  paint(roof, [53, 39, 3, 1], [53, 40, 1, 2], [55, 46, 4, 1], [57, 47, 1, 3]);

  const [bark, barkShade, leaves, leavesMid, leavesLight] = tree;
  paint(bark, [106, 33, 4, 15], [105, 47, 6, 1]);
  paint(barkShade, [108, 36, 2, 11]);
  paint(leaves, [106, 14, 5, 3], [104, 16, 9, 4], [102, 19, 13, 5],
    [100, 22, 17, 5], [98, 25, 21, 5], [96, 28, 23, 6], [98, 33, 19, 3], [103, 35, 10, 2]);
  paint(leavesMid, [106, 14, 4, 3], [104, 16, 7, 4], [102, 19, 8, 4],
    [100, 22, 8, 4], [98, 25, 9, 5], [96, 28, 8, 4], [100, 30, 4, 3],
    [109, 18, 4, 3], [108, 22, 3, 3], [106, 25, 3, 3]);
  paint(leavesLight, [106, 15, 2, 2], [104, 18, 2, 2], [109, 18, 1, 2],
    [102, 20, 2, 2], [106, 22, 2, 2], [100, 24, 2, 2], [104, 26, 2, 2], [98, 28, 2, 2]);
}
