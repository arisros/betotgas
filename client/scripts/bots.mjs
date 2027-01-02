import { createServer } from "vite";

const [address = "ws://127.0.0.1:8080", code = "ABC234", botCount = "9", seconds = "60"] = process.argv.slice(2);
const BOT_COLORS = ["#f2a413", "#2f7d4f", "#2a62b8", "#e9e4d6"];
const SEND_INTERVAL_MS = 100;

const vite = await createServer({ server: { middlewareMode: true, watch: null }, appType: "custom", logLevel: "error" });
const { createRoad } = await vite.ssrLoadModule("/src/sim/road/road.ts");
const { startingState, step, STEP_SECONDS } = await vite.ssrLoadModule("/src/sim/ride/bike.ts");
const { autopilotInput } = await vite.ssrLoadModule("/src/sim/ride/autopilot.ts");
const { BIKES, ROUTES } = await vite.ssrLoadModule("/src/content/catalog.ts");
const { encodeRideState, decodeSnapshot, PROTOCOL_VERSION } = await vite.ssrLoadModule("/src/net/codec.ts");
const { telemetryOf } = await vite.ssrLoadModule("/src/sim/ride/telemetry.ts");
const STEPS_PER_SEND = Math.round(SEND_INTERVAL_MS / 1000 / STEP_SECONDS);
const route = ROUTES.get(undefined);
const road = createRoad(route);
const { id: bike, tuning } = BIKES.get(undefined);

function startBot(index) {
  const report = { bot: index, joined: false, snapshots: 0, mostPlayers: 0, longestGapMs: 0 };
  let ride = startingState(20 + index * 7);
  let sequence = 0;
  let lastSnapshotAt = 0;
  const socket = new WebSocket(`${address}/ws/${code}`);
  socket.binaryType = "arraybuffer";
  socket.onopen = () =>
    socket.send(JSON.stringify({
      type: "join", version: PROTOCOL_VERSION, route: route.id, name: `Bot ${index + 1}`, color: BOT_COLORS[index % 4],
      bike, outfit: "touring", plate: `B ${index + 1} OT`,
    }));
  socket.onmessage = ({ data }) => {
    if (typeof data === "string") {
      report.joined ||= JSON.parse(data).type === "welcome";
      return;
    }
    const now = performance.now();
    if (lastSnapshotAt) report.longestGapMs = Math.max(report.longestGapMs, Math.round(now - lastSnapshotAt));
    lastSnapshotAt = now;
    report.snapshots++;
    report.mostPlayers = Math.max(report.mostPlayers, decodeSnapshot(data).length);
  };
  const timer = setInterval(() => {
    const input = autopilotInput(ride, road, tuning, 10 + index * 0.4);
    for (let count = 0; count < STEPS_PER_SEND; count++) ride = step(ride, input, road, tuning);
    if (ride.finished) ride = startingState();
    if (report.joined && socket.readyState === WebSocket.OPEN) {
      socket.send(encodeRideState({
        ...ride, flags: input.frontBrake > 0 ? 1 : 0, sequence: ++sequence & 0xffff,
        steer: input.steer, gesture: 0, engine: telemetryOf(ride, input, road, tuning).engineSpeed,
      }));
    }
  }, SEND_INTERVAL_MS);
  return () => {
    clearInterval(timer);
    socket.close();
    return report;
  };
}

const stopBots = Array.from({ length: Number(botCount) }, (_, index) => startBot(index));
await new Promise((resolve) => setTimeout(resolve, Number(seconds) * 1000));
console.table(stopBots.map((stop) => stop()));
await vite.close();
