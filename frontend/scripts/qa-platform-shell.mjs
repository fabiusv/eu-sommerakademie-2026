import { spawn } from "node:child_process";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolve } from "node:path";

const CHROME_PATH = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const ORIGIN = process.env.PLATFORM_QA_ORIGIN ?? "http://localhost:3000";
const OUTPUT_DIR = resolve("artifacts/platform-shell-qa");
const DEBUG_PORT = 9600 + (process.pid % 200);
const delay = (ms) => new Promise((resolveDelay) => setTimeout(resolveDelay, ms));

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

  once(method, timeout = 20_000) {
    return new Promise((resolveEvent, rejectEvent) => {
      const timer = setTimeout(() => rejectEvent(new Error(`Timed out waiting for ${method}`)), timeout);
      const listener = (params) => {
        clearTimeout(timer);
        this.listeners.get(method)?.delete(listener);
        resolveEvent(params);
      };
      this.on(method, listener);
    });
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

async function viewport(client, width, height) {
  await client.send("Emulation.setDeviceMetricsOverride", {
    width,
    height,
    deviceScaleFactor: 1,
    mobile: width < 1024,
    screenWidth: width,
    screenHeight: height,
  });
  await client.send("Emulation.setScrollbarsHidden", { hidden: true });
}

async function navigate(client, path, width, height) {
  await viewport(client, width, height);
  const loaded = client.once("Page.loadEventFired");
  await client.send("Page.navigate", { url: `${ORIGIN}${path}` });
  await loaded;
}

async function waitFor(client, expression, label, timeout = 16_000) {
  return evaluate(client, `(async () => {
    const started = performance.now();
    while (performance.now() - started < ${timeout}) {
      const value = (${expression});
      if (value) return true;
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    throw new Error(${JSON.stringify(`Timed out: ${label}`)});
  })()`);
}

async function screenshot(client, name) {
  await evaluate(client, `document.querySelectorAll("nextjs-portal").forEach((node) => node.style.display = "none")`);
  const result = await client.send("Page.captureScreenshot", { format: "png", fromSurface: true, captureBeyondViewport: false });
  const path = resolve(OUTPUT_DIR, `${name}.png`);
  await writeFile(path, Buffer.from(result.data, "base64"));
  return path;
}

async function touchDrag(client, start, end) {
  await client.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ ...start, id: 1 }] });
  for (let step = 1; step <= 8; step += 1) {
    await client.send("Input.dispatchTouchEvent", {
      type: "touchMove",
      touchPoints: [{ x: start.x + ((end.x - start.x) * step) / 8, y: start.y + ((end.y - start.y) * step) / 8, id: 1 }],
    });
    await delay(18);
  }
  await client.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await delay(650);
}

async function mouseDrag(client, start, end) {
  await client.send("Input.dispatchMouseEvent", { type: "mousePressed", x: start.x, y: start.y, button: "left", clickCount: 1 });
  for (let step = 1; step <= 8; step += 1) {
    await client.send("Input.dispatchMouseEvent", {
      type: "mouseMoved",
      x: start.x + ((end.x - start.x) * step) / 8,
      y: start.y + ((end.y - start.y) * step) / 8,
      button: "left",
      buttons: 1,
    });
    await delay(18);
  }
  await client.send("Input.dispatchMouseEvent", { type: "mouseReleased", x: end.x, y: end.y, button: "left", clickCount: 1 });
}

async function clickNav(client, label) {
  await evaluate(client, `(() => {
    const button = [...document.querySelectorAll(".app-dock-item")].find((node) => node.textContent?.trim() === ${JSON.stringify(label)});
    if (!button) throw new Error("Missing nav item: ${label}");
    button.click();
  })()`);
  await delay(580);
}

async function diagnostics(client) {
  return evaluate(client, `(() => ({
    path: location.pathname,
    canvasCount: document.querySelectorAll("canvas").length,
    dockVisible: getComputedStyle(document.querySelector(".app-dock-wrap")).opacity,
    activeNav: document.querySelector(".app-dock-item[data-active='true']")?.textContent?.trim(),
    overflowX: document.documentElement.scrollWidth - innerWidth,
    preview: Boolean(document.querySelector(".world-event-preview")),
    preloader: Boolean(document.querySelector("[aria-label='Loading']")),
  }))()`);
}

async function measureFps(client) {
  return evaluate(client, `(new Promise((resolve) => {
    const frames = []; let previous = performance.now();
    const tick = (now) => {
      frames.push(now - previous); previous = now;
      if (frames.length < 100) requestAnimationFrame(tick);
      else { const values = frames.slice(10); const average = values.reduce((a, b) => a + b, 0) / values.length; resolve({ fps: 1000 / average, averageFrameMs: average, maxFrameMs: Math.max(...values) }); }
    };
    requestAnimationFrame(tick);
  }))`);
}

async function runViewport(client, width, height) {
  await navigate(client, "/", width, height);
  await waitFor(client, `(() => {
    const button = [...document.querySelectorAll("button")].find((node) => node.textContent?.includes("Start experience"));
    return button && !button.disabled && !document.querySelector("[aria-label='Loading']");
  })()`, "ready Intro");

  const intro = await evaluate(client, `(() => ({
    canvasCount: document.querySelectorAll("canvas").length,
    dockOpacity: getComputedStyle(document.querySelector(".app-dock-wrap")).opacity,
    dockInert: document.querySelector(".app-chrome").inert,
    startEnabled: ![...document.querySelectorAll("button")].find((node) => node.textContent?.includes("Start experience"))?.disabled,
    overflowX: document.documentElement.scrollWidth - innerWidth,
  }))()`);
  const introShot = await screenshot(client, `intro-${width}x${height}`);

  await evaluate(client, `[...document.querySelectorAll("button")].find((node) => node.textContent?.includes("Start experience")).click()`);
  await waitFor(client, `document.querySelector(".app-chrome[data-visible='true']") && location.pathname === "/world"`, "World after Intro", 8_000);
  await delay(300);
  const world = await diagnostics(client);
  const worldShot = await screenshot(client, `world-${width}x${height}`);

  const markerResult = await evaluate(client, `(async () => {
    const visible = () => [...document.querySelectorAll(".world-marker-button")].filter((node) => {
      const style = getComputedStyle(node); const rect = node.getBoundingClientRect();
      return Number(style.opacity) > .35 && style.pointerEvents !== "none" && rect.left > 0 && rect.right < innerWidth;
    });
    let button = visible().find((node) => !node.ariaLabel?.includes("opportunities near"));
    if (!button) { visible().find((node) => node.ariaLabel?.includes("opportunities near"))?.click(); await new Promise((resolve) => setTimeout(resolve, 1400)); button = visible().find((node) => !node.ariaLabel?.includes("opportunities near")); }
    button?.click(); await new Promise((resolve) => setTimeout(resolve, 450));
    return { clicked: Boolean(button), preview: Boolean(document.querySelector(".world-event-preview")) };
  })()`);

  const beforeDrag = await evaluate(client, `document.querySelector(".world-marker-button")?.getBoundingClientRect().x ?? null`);
  await touchDrag(client, { x: width * 0.43, y: height * 0.5 }, { x: width * 0.68, y: height * 0.53 });
  const afterDrag = await evaluate(client, `document.querySelector(".world-marker-button")?.getBoundingClientRect().x ?? null`);
  const globeGesture = { path: await evaluate(client, "location.pathname"), markerDelta: beforeDrag === null || afterDrag === null ? null : Math.abs(afterDrag - beforeDrag) };

  await touchDrag(client, { x: width - 3, y: height * 0.48 }, { x: width * 0.35, y: height * 0.48 });
  await waitFor(client, `location.pathname === "/feed"`, "edge swipe to Feed", 3_000);
  const feed = await diagnostics(client);

  await evaluate(client, `[...document.querySelectorAll(".feed-switcher button")].find((node) => node.textContent?.includes("Community")).click()`);
  await delay(450);
  const community = await evaluate(client, `({ selected: document.querySelector(".feed-switcher button[data-active='true']")?.textContent, stories: document.querySelectorAll(".feed-community-story").length })`);
  const feedShot = await screenshot(client, `feed-community-${width}x${height}`);

  await evaluate(client, `document.querySelector(".app-surface[aria-label='Feed'] .app-surface-scroll").scrollTop = 240`);
  const feedScrollTop = await evaluate(client, `document.querySelector(".app-surface[aria-label='Feed'] .app-surface-scroll").scrollTop`);
  await touchDrag(client, { x: width * 0.2, y: height * 0.55 }, { x: width * 0.82, y: height * 0.55 });
  await waitFor(client, `location.pathname === "/world"`, "Feed swipe back to World", 3_000);

  for (const label of ["Feed", "News", "Institutions", "World"]) await clickNav(client, label);
  const navCycle = await diagnostics(client);
  await evaluate(client, "history.back()");
  await waitFor(client, `location.pathname === "/institutions"`, "browser history", 3_000);
  const browserBack = await diagnostics(client);
  await clickNav(client, "World");

  return { width, height, intro, world, markerResult, globeGesture, feed, community, feedScrollTop, navCycle, browserBack, screenshots: [introShot, worldShot, feedShot] };
}

async function main() {
  await mkdir(OUTPUT_DIR, { recursive: true });
  const profile = await mkdtemp(resolve(tmpdir(), "dp-platform-qa-"));
  const chrome = spawn(CHROME_PATH, [
    "--headless=new", "--no-first-run", "--no-default-browser-check", "--hide-scrollbars", "--enable-webgl", "--ignore-gpu-blocklist",
    `--remote-debugging-port=${DEBUG_PORT}`, `--user-data-dir=${profile}`, "about:blank",
  ], { stdio: ["ignore", "ignore", "pipe"] });
  const errors = [];

  try {
    await waitForChrome();
    const response = await fetch(`http://127.0.0.1:${DEBUG_PORT}/json/new?${encodeURIComponent("about:blank")}`, { method: "PUT" });
    const target = await response.json();
    const socket = new WebSocket(target.webSocketDebuggerUrl);
    await new Promise((resolveSocket, rejectSocket) => { socket.addEventListener("open", resolveSocket, { once: true }); socket.addEventListener("error", rejectSocket, { once: true }); });
    const client = new CdpClient(socket);
    await client.send("Page.enable");
    await client.send("Runtime.enable");
    client.on("Runtime.exceptionThrown", (event) => errors.push(event.exceptionDetails?.text ?? "Runtime exception"));
    client.on("Runtime.consoleAPICalled", (event) => {
      if (event.type === "error") errors.push(event.args?.map((arg) => arg.value ?? arg.description).join(" "));
    });

    const results = [];
    for (const [width, height] of [[390, 844], [430, 932], [768, 1024], [1440, 900]]) {
      results.push(await runViewport(client, width, height));
    }

    await navigate(client, "/world?geoDebug=1", 1440, 900);
    await waitFor(client, `document.querySelector(".app-chrome[data-visible='true']") && window.__globeDebugControls`, "direct World");
    const controlInitial = await evaluate(client, "window.__globeDebugControls.getState()");
    await client.send("Input.dispatchMouseEvent", { type: "mouseWheel", x: 720, y: 450, deltaX: 0, deltaY: -260 });
    await delay(260);
    const controlZoomed = await evaluate(client, "window.__globeDebugControls.getState()");
    await mouseDrag(client, { x: 650, y: 430 }, { x: 910, y: 500 });
    const controlReleased = await evaluate(client, "window.__globeDebugControls.getState()");
    await delay(700);
    const controlSettling = await evaluate(client, "window.__globeDebugControls.getState()");
    await mouseDrag(client, { x: 720, y: 450 }, { x: 720, y: 850 });
    await delay(180);
    const controlPitch = await evaluate(client, "window.__globeDebugControls.getState()");
    const globeControls = {
      zoomChanged: controlZoomed.targetDistance < controlInitial.targetDistance,
      releasedVelocity: Math.hypot(controlReleased.yawVelocity, controlReleased.pitchVelocity),
      settlingVelocity: Math.hypot(controlSettling.yawVelocity, controlSettling.pitchVelocity),
      inertiaDecayed: Math.hypot(controlSettling.yawVelocity, controlSettling.pitchVelocity) < Math.hypot(controlReleased.yawVelocity, controlReleased.pitchVelocity),
      pitchConstrained: Math.abs(controlPitch.targetPitch) <= (65 * Math.PI) / 180 + 0.0001,
      states: { initial: controlInitial, zoomed: controlZoomed, released: controlReleased, settling: controlSettling, pitch: controlPitch },
    };
    const fps = await measureFps(client);
    await client.send("Input.dispatchMouseEvent", { type: "mouseWheel", x: 720, y: 450, deltaX: 480, deltaY: 5 });
    await waitFor(client, `location.pathname === "/feed"`, "desktop trackpad transition", 3_000);
    const desktopTrackpad = await diagnostics(client);

    const report = { generatedAt: new Date().toISOString(), origin: ORIGIN, results, globeControls, fps, desktopTrackpad, consoleErrors: errors };
    await writeFile(resolve(OUTPUT_DIR, "report.json"), `${JSON.stringify(report, null, 2)}\n`);
    process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
    socket.close();
  } finally {
    chrome.kill("SIGTERM");
    await rm(profile, { recursive: true, force: true });
  }
}

await main();
