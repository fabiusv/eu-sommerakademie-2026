import { spawn } from "node:child_process";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolve } from "node:path";

const CHROME_PATH = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const ORIGIN = process.env.EARTH_QA_ORIGIN ?? "http://localhost:3000";
const LABEL = process.env.EARTH_QA_LABEL ?? "current";
const OUTPUT_DIR = resolve("artifacts/earth-material-qa", LABEL);
const DEBUG_PORT = 9700 + (process.pid % 200);
const delay = (milliseconds) =>
  new Promise((resolveDelay) => setTimeout(resolveDelay, milliseconds));

const CITIES = [
  ["london", 51.5072, -0.1276],
  ["berlin", 52.52, 13.405],
  ["paris", 48.8566, 2.3522],
  ["rome", 41.9028, 12.4964],
  ["madrid", 40.4168, -3.7038],
  ["tokyo", 35.6762, 139.6503],
  ["sydney", -33.8688, 151.2093],
  ["new-york", 40.7128, -74.006],
  ["san-francisco", 37.7749, -122.4194],
];

// flyTo's third argument is a camera-distance multiplier: smaller is a closer
// (maximum-zoom) view and larger is a farther (minimum-zoom) view.
const ZOOM_LEVELS = [
  ["minimum", 99],
  ["normal", 1.4],
  ["maximum", 0.1],
];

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
      this.listeners.get(message.method)?.forEach((listener) =>
        listener(message.params)
      );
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
      const timer = setTimeout(() => {
        this.listeners.get(method)?.delete(listener);
        rejectEvent(new Error(`Timed out waiting for ${method}`));
      }, timeout);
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
    } catch {
      // Chrome has not exposed its debugging port yet.
    }
    await delay(100);
  }
  throw new Error("Chrome did not expose its debugging endpoint");
}

async function evaluate(client, expression) {
  const result = await client.send("Runtime.evaluate", {
    expression,
    awaitPromise: true,
    returnByValue: true,
  });
  if (result.exceptionDetails) {
    throw new Error(
      result.exceptionDetails.exception?.description ?? result.exceptionDetails.text
    );
  }
  return result.result?.value;
}

async function waitForExperience(client) {
  await evaluate(
    client,
    `(async () => {
      const started = performance.now();
      while (performance.now() - started < 18000) {
        const button = [...document.querySelectorAll("button")].find((node) =>
          node.textContent?.includes("Start experience")
        );
        if (button && !button.disabled && !document.querySelector('[aria-label="Loading Democratic Pulse"]')) {
          button.click();
          break;
        }
        await new Promise((resolve) => setTimeout(resolve, 50));
      }
      while (performance.now() - started < 24000) {
        if (document.querySelector('.explore-screen[data-phase="explore"]') && window.__globeDebugControls) return true;
        await new Promise((resolve) => requestAnimationFrame(resolve));
      }
      throw new Error("Explore/debug controls did not become ready");
    })()`
  );
  await delay(220);
}

async function screenshot(client, name) {
  await evaluate(
    client,
    `document.querySelectorAll("nextjs-portal").forEach((node) => { node.style.display = "none"; })`
  );
  const result = await client.send("Page.captureScreenshot", {
    format: "png",
    fromSurface: true,
    captureBeyondViewport: false,
  });
  await writeFile(resolve(OUTPUT_DIR, `${name}.png`), Buffer.from(result.data, "base64"));
}

async function debugState(client) {
  return evaluate(client, `window.__globeDebugControls.getState()`);
}

async function markerPosition(client, id) {
  return evaluate(
    client,
    `(() => {
      const element = document.querySelector('[data-geo-debug-id="${id}"]');
      const dot = element?.firstElementChild?.getBoundingClientRect();
      return dot ? {
        x: dot.x + dot.width / 2,
        y: dot.y + dot.height / 2,
        opacity: Number(getComputedStyle(element).opacity),
      } : null;
    })()`
  );
}

async function focus(client, id, lat, lon, zoom) {
  await evaluate(client, `window.__globeDebugControls.flyTo(${lat}, ${lon}, ${zoom})`);
  await delay(1350);
  return {
    marker: await markerPosition(client, id),
    state: await debugState(client),
  };
}

async function mouseDrag(client, start, end, steps = 12, stepDelay = 14) {
  await client.send("Input.dispatchMouseEvent", {
    type: "mousePressed",
    x: start.x,
    y: start.y,
    button: "left",
    clickCount: 1,
  });
  for (let step = 1; step <= steps; step += 1) {
    await client.send("Input.dispatchMouseEvent", {
      type: "mouseMoved",
      x: start.x + ((end.x - start.x) * step) / steps,
      y: start.y + ((end.y - start.y) * step) / steps,
      button: "left",
    });
    await delay(stepDelay);
  }
  await client.send("Input.dispatchMouseEvent", {
    type: "mouseReleased",
    x: end.x,
    y: end.y,
    button: "left",
    clickCount: 1,
  });
}

function beginFrameSample(client, durationMs = 1200) {
  return client.send("Runtime.evaluate", {
    expression: `(new Promise((resolve) => {
      const samples = [];
      const started = performance.now();
      let previous = started;
      const frame = (now) => {
        samples.push(now - previous);
        previous = now;
        if (now - started < ${durationMs}) requestAnimationFrame(frame);
        else {
          const usable = samples.slice(3);
          const averageFrameMs = usable.reduce((sum, value) => sum + value, 0) / usable.length;
          resolve({
            frameCount: usable.length,
            averageFrameMs,
            fps: 1000 / averageFrameMs,
            maxFrameMs: Math.max(...usable),
          });
        }
      };
      requestAnimationFrame(frame);
    }))`,
    awaitPromise: true,
    returnByValue: true,
  });
}

async function finishFrameSample(sample) {
  const result = await sample;
  if (result.exceptionDetails) throw new Error(result.exceptionDetails.text);
  return result.result?.value;
}

async function measureIdle(client) {
  return finishFrameSample(beginFrameSample(client));
}

async function measureDrag(client) {
  const sample = beginFrameSample(client);
  await delay(50);
  await client.send("Input.dispatchMouseEvent", {
    type: "mousePressed",
    x: 220,
    y: 440,
    button: "left",
    clickCount: 1,
  });
  for (let step = 0; step < 64; step += 1) {
    await client.send("Input.dispatchMouseEvent", {
      type: "mouseMoved",
      x: 220 + (step % 32) * 16,
      y: 420 + Math.sin(step * 0.25) * 70,
      button: "left",
    });
    await delay(16);
  }
  await client.send("Input.dispatchMouseEvent", {
    type: "mouseReleased",
    x: 716,
    y: 420,
    button: "left",
    clickCount: 1,
  });
  return finishFrameSample(sample);
}

async function measureZoom(client) {
  const sample = beginFrameSample(client);
  await delay(50);
  for (let step = 0; step < 36; step += 1) {
    await client.send("Input.dispatchMouseEvent", {
      type: "mouseWheel",
      x: 430,
      y: 430,
      deltaX: 0,
      deltaY: step % 12 < 6 ? -90 : 90,
    });
    await delay(28);
  }
  return finishFrameSample(sample);
}

async function measureDragAndZoom(client) {
  const sample = beginFrameSample(client);
  await delay(50);
  await client.send("Input.dispatchMouseEvent", {
    type: "mousePressed",
    x: 250,
    y: 450,
    button: "left",
    clickCount: 1,
  });
  for (let step = 0; step < 42; step += 1) {
    await client.send("Input.dispatchMouseEvent", {
      type: "mouseMoved",
      x: 250 + step * 10,
      y: 450 + Math.sin(step * 0.3) * 55,
      button: "left",
    });
    if (step % 3 === 0) {
      await client.send("Input.dispatchMouseEvent", {
        type: "mouseWheel",
        x: 430,
        y: 430,
        deltaX: 0,
        deltaY: step % 6 === 0 ? -100 : 100,
      });
    }
    await delay(23);
  }
  await client.send("Input.dispatchMouseEvent", {
    type: "mouseReleased",
    x: 670,
    y: 450,
    button: "left",
    clickCount: 1,
  });
  return finishFrameSample(sample);
}

async function measureInertia(client) {
  await mouseDrag(client, { x: 240, y: 430 }, { x: 720, y: 500 }, 7, 12);
  return finishFrameSample(beginFrameSample(client));
}

async function validateCities(client) {
  const matrix = {};
  for (const [id, lat, lon] of CITIES) {
    matrix[id] = {};
    for (const [zoomLabel, zoom] of ZOOM_LEVELS) {
      matrix[id][zoomLabel] = await focus(client, id, lat, lon, zoom);
      if (zoomLabel === "maximum") await screenshot(client, `${id}-maximum`);
    }
    const positions = Object.values(matrix[id]).map(({ marker }) => marker);
    matrix[id].attachmentSpreadPx = Math.max(
      ...positions.map((point) =>
        Math.hypot(point.x - positions[0].x, point.y - positions[0].y)
      )
    );
  }
  return matrix;
}

async function validateRotation(client) {
  await evaluate(client, `window.__globeDebugControls.flyTo(0, 0, 1.4)`);
  await delay(1350);
  const beforeTurns = await debugState(client);
  for (let turn = 0; turn < 12; turn += 1) {
    await mouseDrag(client, { x: 190, y: 440 }, { x: 810, y: 440 }, 8, 4);
  }
  const afterTurns = await debugState(client);

  let maximumObservedPitch = 0;
  for (let attempt = 0; attempt < 8; attempt += 1) {
    await mouseDrag(client, { x: 410, y: 180 }, { x: 410, y: 780 }, 6, 4);
    maximumObservedPitch = Math.max(
      maximumObservedPitch,
      Math.abs((await debugState(client)).targetPitch)
    );
  }
  for (let attempt = 0; attempt < 16; attempt += 1) {
    await mouseDrag(client, { x: 410, y: 780 }, { x: 410, y: 180 }, 6, 4);
    maximumObservedPitch = Math.max(
      maximumObservedPitch,
      Math.abs((await debugState(client)).targetPitch)
    );
  }

  await evaluate(client, `window.__globeDebugControls.flyTo(0, 0, 1.4)`);
  await delay(1350);
  const beforeDiagonal = await debugState(client);
  await mouseDrag(client, { x: 310, y: 520 }, { x: 630, y: 330 });
  const afterDiagonal = await debugState(client);
  await delay(160);
  const duringInertia = await debugState(client);

  return {
    horizontalTurnsRadians: afterTurns.targetYaw - beforeTurns.targetYaw,
    atLeastFiveFullTurns:
      Math.abs(afterTurns.targetYaw - beforeTurns.targetYaw) >= Math.PI * 10,
    maximumObservedPitch,
    pitchLimitHeld: maximumObservedPitch <= (65 * Math.PI) / 180 + 1e-9,
    diagonalChangedBoth:
      afterDiagonal.targetYaw !== beforeDiagonal.targetYaw &&
      afterDiagonal.targetPitch !== beforeDiagonal.targetPitch,
    inertiaContinued:
      duringInertia.targetYaw !== afterDiagonal.targetYaw ||
      duringInertia.targetPitch !== afterDiagonal.targetPitch,
    rollStayedZero: [beforeTurns, afterTurns, beforeDiagonal, afterDiagonal, duringInertia].every(
      (state) => state.renderRoll === 0
    ),
  };
}

async function main() {
  await mkdir(OUTPUT_DIR, { recursive: true });
  const profile = await mkdtemp(resolve(tmpdir(), "earth-material-qa-chrome-"));
  const chrome = spawn(
    CHROME_PATH,
    [
      "--headless=new",
      "--no-first-run",
      "--no-default-browser-check",
      "--hide-scrollbars",
      "--enable-webgl",
      "--ignore-gpu-blocklist",
      "--disable-background-timer-throttling",
      "--window-size=1440,900",
      `--remote-debugging-port=${DEBUG_PORT}`,
      `--user-data-dir=${profile}`,
      "about:blank",
    ],
    { stdio: ["ignore", "ignore", "pipe"] }
  );

  let chromeErrors = "";
  chrome.stderr.on("data", (chunk) => {
    chromeErrors += chunk.toString();
  });

  try {
    await waitForChrome();
    const targetResponse = await fetch(
      `http://127.0.0.1:${DEBUG_PORT}/json/new?${encodeURIComponent("about:blank")}`,
      { method: "PUT" }
    );
    const target = await targetResponse.json();
    const socket = new WebSocket(target.webSocketDebuggerUrl);
    await new Promise((resolveSocket, rejectSocket) => {
      socket.addEventListener("open", resolveSocket, { once: true });
      socket.addEventListener("error", rejectSocket, { once: true });
    });
    const client = new CdpClient(socket);
    const browserIssues = [];
    await client.send("Page.enable");
    await client.send("Runtime.enable");
    await client.send("Log.enable");
    client.on("Log.entryAdded", ({ entry }) => {
      if (entry.level === "error") browserIssues.push(`${entry.level}: ${entry.text}`);
    });
    client.on("Runtime.exceptionThrown", ({ exceptionDetails }) => {
      browserIssues.push(`exception: ${exceptionDetails.text}`);
    });

    await client.send("Emulation.setDeviceMetricsOverride", {
      width: 1440,
      height: 900,
      deviceScaleFactor: 1,
      mobile: false,
      screenWidth: 1440,
      screenHeight: 900,
    });
    const separator = ORIGIN.includes("?") ? "&" : "?";
    const loaded = client.once("Page.loadEventFired");
    await client.send("Page.navigate", { url: `${ORIGIN}${separator}geoDebug=1` });
    await loaded;
    await evaluate(client, `document.fonts.ready.then(() => true)`);
    await waitForExperience(client);

    const report = {
      label: LABEL,
      runtime: await evaluate(
        client,
        `({
          canvasCount: document.querySelectorAll("canvas").length,
          iframeCount: document.querySelectorAll("iframe").length,
          webglCanvasCount: [...document.querySelectorAll("canvas")].filter((canvas) =>
            canvas.getContext("webgl2") || canvas.getContext("webgl")
          ).length,
          canvasDpr: (() => {
            const canvas = document.querySelector("canvas");
            return canvas ? canvas.width / canvas.clientWidth : null;
          })(),
        })`
      ),
      performance: {
        idle: await measureIdle(client),
        drag: await measureDrag(client),
        zoom: await measureZoom(client),
        dragAndZoom: await measureDragAndZoom(client),
        inertia: await measureInertia(client),
      },
      rotation: await validateRotation(client),
      cities: await validateCities(client),
      browserIssues,
    };

    const allCitySamples = Object.values(report.cities);
    report.summary = {
      maximumAttachmentSpreadPx: Math.max(
        ...allCitySamples.map((city) => city.attachmentSpreadPx)
      ),
      allMarkersOpaque: allCitySamples.every((city) =>
        ZOOM_LEVELS.every(([zoomLabel]) => city[zoomLabel].marker.opacity === 1)
      ),
      noBrowserErrors: browserIssues.length === 0,
    };

    await writeFile(
      resolve(OUTPUT_DIR, "report.json"),
      JSON.stringify(report, null, 2)
    );
    process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
    socket.close();
  } catch (error) {
    const usefulErrors = chromeErrors
      .split("\n")
      .filter((line) => /ERROR|FATAL/i.test(line))
      .slice(-12)
      .join("\n");
    if (usefulErrors) process.stderr.write(`${usefulErrors}\n`);
    throw error;
  } finally {
    const exited = new Promise((resolveExit) => chrome.once("exit", resolveExit));
    chrome.kill("SIGTERM");
    await Promise.race([exited, delay(1500)]);
    await rm(profile, { recursive: true, force: true, maxRetries: 3, retryDelay: 140 });
  }
}

await main();
