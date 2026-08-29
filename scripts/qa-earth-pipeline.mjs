// One-off profiling harness for the staged Earth-preparation pipeline
// (hyperspace -> Intro -> background Earth prep -> entrance). Uses the same
// "--headless=new" + raw CDP approach as qa-platform-shell.mjs, not
// Playwright MCP - see that script's own note (and this repo's memory) on why
// Playwright MCP's rAF sampling is not trustworthy for FPS claims (its
// headless mode does not throttle to real vsync), while --headless=new does.
import { spawn } from "node:child_process";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolve } from "node:path";

const CHROME_PATH = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const ORIGIN = process.env.PLATFORM_QA_ORIGIN ?? "http://localhost:3000";
const PATH_UNDER_TEST = process.env.PLATFORM_QA_PATH ?? "/";
const DEBUG_PORT = 9800 + (process.pid % 200);
const SAMPLE_MS = Number(process.env.PLATFORM_QA_SAMPLE_MS ?? 9000);
const delay = (ms) => new Promise((r) => setTimeout(r, ms));

class CdpClient {
  constructor(socket) {
    this.socket = socket;
    this.nextId = 1;
    this.pending = new Map();
    this.listeners = new Map();
    socket.addEventListener("message", (event) => {
      const message = JSON.parse(event.data);
      if (message.id) {
        const pending = this.pending.get(message.id);
        if (!pending) return;
        this.pending.delete(message.id);
        if (message.error) pending.reject(new Error(message.error.message));
        else pending.resolve(message.result);
        return;
      }
      this.listeners.get(message.method)?.forEach((listener) => listener(message.params));
    });
  }
  send(method, params = {}) {
    const id = this.nextId++;
    return new Promise((resolveRequest, rejectRequest) => {
      this.pending.set(id, { resolve: resolveRequest, reject: rejectRequest });
      this.socket.send(JSON.stringify({ id, method, params }));
    });
  }
  on(method, listener) {
    if (!this.listeners.has(method)) this.listeners.set(method, new Set());
    this.listeners.get(method).add(listener);
  }
}

async function waitForChrome() {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    try {
      const response = await fetch(`http://127.0.0.1:${DEBUG_PORT}/json/version`);
      if (response.ok) return;
    } catch {}
    await delay(100);
  }
  throw new Error("Chrome debugging endpoint did not open");
}

async function evaluate(client, expression) {
  const result = await client.send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
  if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description ?? result.exceptionDetails.text);
  return result.result?.value;
}

function bucket(frames, marks, fromName, toName) {
  const from = marks[fromName] ?? 0;
  const to = toName ? (marks[toName] ?? Infinity) : Infinity;
  const inRange = frames.filter((f) => f.t >= from && f.t < to).map((f) => f.dt);
  if (inRange.length < 2) return null;
  const avg = inRange.reduce((a, b) => a + b, 0) / inRange.length;
  return {
    frames: inRange.length,
    avgFrameMs: +avg.toFixed(2),
    fps: +(1000 / avg).toFixed(1),
    maxFrameMs: +Math.max(...inRange).toFixed(2),
    windowMs: Math.round(to === Infinity ? inRange.length * avg : to - from),
  };
}

async function main() {
  const profile = await mkdtemp(resolve(tmpdir(), "dp-earth-qa-"));
  const chrome = spawn(CHROME_PATH, [
    "--headless=new", "--no-first-run", "--no-default-browser-check", "--hide-scrollbars",
    "--enable-webgl", "--ignore-gpu-blocklist",
    `--remote-debugging-port=${DEBUG_PORT}`, `--user-data-dir=${profile}`, "about:blank",
  ], { stdio: ["ignore", "ignore", "pipe"] });

  try {
    await waitForChrome();
    const response = await fetch(`http://127.0.0.1:${DEBUG_PORT}/json/new?${encodeURIComponent("about:blank")}`, { method: "PUT" });
    const target = await response.json();
    const socket = new WebSocket(target.webSocketDebuggerUrl);
    await new Promise((res, rej) => {
      socket.addEventListener("open", res, { once: true });
      socket.addEventListener("error", rej, { once: true });
    });
    const client = new CdpClient(socket);
    await client.send("Page.enable");
    await client.send("Runtime.enable");
    await client.send("Profiler.enable");
    await client.send("Profiler.setSamplingInterval", { interval: 100 });
    const consoleErrors = [];
    client.on("Runtime.exceptionThrown", (event) => consoleErrors.push(event.exceptionDetails?.text ?? "Runtime exception"));
    client.on("Runtime.consoleAPICalled", (event) => {
      if (event.type === "error") consoleErrors.push(event.args?.map((a) => a.value ?? a.description).join(" "));
    });

    await client.send("Emulation.setDeviceMetricsOverride", {
      width: 1440, height: 900, deviceScaleFactor: 1, mobile: false, screenWidth: 1440, screenHeight: 900,
    });

    // Inject the frame-sampler as an init script so it starts recording from
    // navigation start, before any app code runs - otherwise the hyperspace
    // establishing frames would be missed.
    await client.send("Page.addScriptToEvaluateOnNewDocument", {
      source: `
        window.__frameLog = [];
        (function loop() {
          let previous = performance.now();
          function tick(now) {
            window.__frameLog.push({ t: now, dt: now - previous });
            previous = now;
            requestAnimationFrame(tick);
          }
          requestAnimationFrame(tick);
        })();
      `,
    });

    const loaded = new Promise((res) => {
      const listener = () => { client.listeners.get("Page.loadEventFired")?.delete(listener); res(); };
      client.on("Page.loadEventFired", listener);
    });
    await client.send("Page.navigate", { url: `${ORIGIN}${PATH_UNDER_TEST}` });
    await loaded;
    await client.send("Profiler.start");
    const anchorPerfNow = await evaluate(client, "performance.now()");
    await delay(SAMPLE_MS);

    const frames = await evaluate(client, "window.__frameLog");
    const marksRaw = await evaluate(
      client,
      `performance.getEntriesByType("mark").reduce((acc, m) => { acc[m.name] = m.startTime; return acc; }, {})`
    );
    const measures = await evaluate(
      client,
      `performance.getEntriesByType("measure").filter(m => m.name.startsWith("earth:")).map(m => ({ name: m.name, dur: +m.duration.toFixed(1) }))`
    );

    const phases = {
      "0. hyperspace (mount -> intro:revealed)": bucket(frames, marksRaw, "app:mount", "intro:revealed"),
      "1. intro visible + background prep (intro:revealed -> earth:entrance-start)": bucket(frames, marksRaw, "intro:revealed", "earth:entrance-start"),
      "2. earth entrance (earth:entrance-start -> +1200ms)": bucket(
        frames,
        { ...marksRaw, __entranceEnd: (marksRaw["earth:entrance-start"] ?? 0) + 1200 },
        "earth:entrance-start",
        "__entranceEnd"
      ),
      "3. settled explore (last 1500ms of sample)": (() => {
        const lastT = frames.length ? frames[frames.length - 1].t : 0;
        return bucket(frames, { __from: lastT - 1500 }, "__from", null);
      })(),
    };

    const markOrder = Object.entries(marksRaw).sort((a, b) => a[1] - b[1]);
    const slowFrames = frames
      .filter((f) => f.dt > 40)
      .sort((a, b) => b.dt - a.dt)
      .slice(0, 12)
      .map((f) => ({ t: Math.round(f.t), dt: +f.dt.toFixed(1) }));

    const { profile } = await client.send("Profiler.stop");
    // Isolate the single worst frame found above and ask the real V8 sampling
    // profiler what was actually running during it - far more reliable than
    // guessing from adjacent performance.mark gaps alone.
    const worst = slowFrames[0];
    let hotFunctions = [];
    if (worst) {
      const windowStart = worst.t - worst.dt - 5;
      const windowEnd = worst.t + 5;
      const { nodes, samples, timeDeltas, startTime } = profile;
      const nodeById = new Map(nodes.map((n) => [n.id, n]));
      const toPerfMs = (profilerUs) => anchorPerfNow + (profilerUs - startTime) / 1000;
      let t = startTime;
      const selfTimeByFn = new Map();
      let windowTotalUs = 0;
      for (let i = 0; i < samples.length; i += 1) {
        t += timeDeltas[i] ?? 0;
        const perfMs = toPerfMs(t);
        if (perfMs < windowStart || perfMs > windowEnd) continue;
        const node = nodeById.get(samples[i]);
        const cf = node?.callFrame;
        const name = cf ? `${cf.functionName || "(anonymous)"} @ ${(cf.url || "?").split("/").pop()}:${cf.lineNumber}` : "unknown";
        const dt = timeDeltas[i] ?? 0;
        selfTimeByFn.set(name, (selfTimeByFn.get(name) ?? 0) + dt);
        windowTotalUs += dt;
      }
      hotFunctions = [...selfTimeByFn.entries()]
        .sort((a, b) => b[1] - a[1])
        .slice(0, 15)
        .map(([name, us]) => ({ name, ms: +(us / 1000).toFixed(2), pct: windowTotalUs ? +((us / windowTotalUs) * 100).toFixed(1) : 0 }));
      hotFunctions = { window: { fromMs: Math.round(windowStart), toMs: Math.round(windowEnd) }, totalSampledMs: +(windowTotalUs / 1000).toFixed(1), top: hotFunctions };
    }

    console.log(JSON.stringify({ path: PATH_UNDER_TEST, markOrder, measures, phases, slowFrames, hotFunctions, consoleErrors, totalFrames: frames.length }, null, 2));

    chrome.kill("SIGKILL");
  } catch (error) {
    chrome.kill("SIGKILL");
    throw error;
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
