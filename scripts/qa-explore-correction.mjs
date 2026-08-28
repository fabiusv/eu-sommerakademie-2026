import { spawn } from "node:child_process";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolve } from "node:path";

const CHROME_PATH = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const ORIGIN = process.env.EXPLORE_QA_ORIGIN ?? "http://localhost:3000";
const QUICK = process.env.EXPLORE_QA_QUICK === "1";
const REDUCED_MOTION = process.env.EXPLORE_QA_REDUCED_MOTION === "1";
const OUTPUT_DIR = resolve("artifacts/explore-correction-qa");
const DEBUG_PORT = 9500 + (process.pid % 200);
const delay = (milliseconds) => new Promise((resolveDelay) => setTimeout(resolveDelay, milliseconds));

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

async function waitForJsonVersion() {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    try {
      const response = await fetch(`http://127.0.0.1:${DEBUG_PORT}/json/version`);
      if (response.ok) return response.json();
    } catch {
      // Chrome has not exposed the debugging port yet.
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
  if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description ?? result.exceptionDetails.text);
  return result.result?.value;
}

async function setViewport(client, width, height) {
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

async function navigate(client, width, height) {
  await setViewport(client, width, height);
  const loaded = client.once("Page.loadEventFired");
  await client.send("Page.navigate", { url: ORIGIN });
  await loaded;
  await evaluate(client, "document.fonts.ready.then(() => true)");
}

async function waitForIntro(client) {
  return evaluate(
    client,
    `(async () => {
      const started = performance.now();
      while (performance.now() - started < 14000) {
        const button = [...document.querySelectorAll("button")].find((node) => node.textContent?.includes("Start experience"));
        if (button && !button.disabled && !document.querySelector('[aria-label="Loading Democratic Pulse"]')) return true;
        await new Promise((resolve) => setTimeout(resolve, 50));
      }
      throw new Error("Intro did not become ready");
    })()`
  );
}

async function waitForPreloaderExit(client) {
  return evaluate(
    client,
    `(async () => {
      const started = performance.now();
      while (performance.now() - started < 12000) {
        if (!document.querySelector('[aria-label="Loading Democratic Pulse"]')) return true;
        await new Promise((resolve) => setTimeout(resolve, 40));
      }
      throw new Error("Preloader did not exit");
    })()`
  );
}

async function startExperience(client) {
  await evaluate(
    client,
    `(() => {
      const button = [...document.querySelectorAll("button")].find((node) => node.textContent?.includes("Start experience"));
      if (!button || button.disabled) throw new Error("Start experience is unavailable");
      button.click();
      return true;
    })()`
  );
}

async function waitForExploreAndMeasureSettle(client) {
  return evaluate(
    client,
    `(async () => {
      const started = performance.now();
      while (performance.now() - started < 6000) {
        const screen = document.querySelector('.explore-screen[data-phase="explore"]');
        if (screen) {
          const marker = [...document.querySelectorAll(".world-marker-button")].find((node) => Number(getComputedStyle(node).opacity) > 0.1);
          const first = marker?.getBoundingClientRect();
          await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(resolve))));
          const second = marker?.getBoundingClientRect();
          return {
            phase: screen.dataset.phase,
            postCommitDelta: first && second ? Math.hypot(second.x - first.x, second.y - first.y) : 0,
          };
        }
        await new Promise((resolve) => requestAnimationFrame(resolve));
      }
      throw new Error("Explore did not settle");
    })()`
  );
}

async function screenshot(client, name) {
  await evaluate(client, `document.querySelectorAll("nextjs-portal").forEach((node) => { node.style.display = "none"; })`);
  const result = await client.send("Page.captureScreenshot", {
    format: "png",
    fromSurface: true,
    captureBeyondViewport: false,
  });
  const outputPath = resolve(OUTPUT_DIR, `${name}.png`);
  await writeFile(outputPath, Buffer.from(result.data, "base64"));
  return outputPath;
}

async function markerSnapshot(client) {
  return evaluate(
    client,
    `(() => [...document.querySelectorAll(".world-marker-button")]
      .filter((node) => Number(getComputedStyle(node).opacity) > 0.35 && getComputedStyle(node).pointerEvents !== "none")
      .slice(0, 5)
      .map((node) => {
        const rect = node.getBoundingClientRect();
        return { label: node.ariaLabel, x: rect.x, y: rect.y };
      }))()`
  );
}

function markerMovement(before, after) {
  for (const first of before) {
    const second = after.find((candidate) => candidate.label === first.label);
    if (second) return Math.hypot(second.x - first.x, second.y - first.y);
  }
  return 0;
}

async function mouseDrag(client, start, end) {
  await client.send("Input.dispatchMouseEvent", { type: "mousePressed", x: start.x, y: start.y, button: "left", clickCount: 1 });
  for (let step = 1; step <= 6; step += 1) {
    await client.send("Input.dispatchMouseEvent", {
      type: "mouseMoved",
      x: start.x + ((end.x - start.x) * step) / 6,
      y: start.y + ((end.y - start.y) * step) / 6,
      button: "left",
      buttons: 1,
    });
    await delay(16);
  }
  await client.send("Input.dispatchMouseEvent", { type: "mouseReleased", x: end.x, y: end.y, button: "left", clickCount: 1 });
}

async function touchDrag(client, start, end) {
  await client.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: start.x, y: start.y, id: 1 }] });
  for (let step = 1; step <= 6; step += 1) {
    await client.send("Input.dispatchTouchEvent", {
      type: "touchMove",
      touchPoints: [{ x: start.x + ((end.x - start.x) * step) / 6, y: start.y + ((end.y - start.y) * step) / 6, id: 1 }],
    });
    await delay(18);
  }
  await client.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
}

async function touchPinch(client, start, end) {
  await client.send("Input.dispatchTouchEvent", {
    type: "touchStart",
    touchPoints: [
      { x: start[0].x, y: start[0].y, id: 1 },
      { x: start[1].x, y: start[1].y, id: 2 },
    ],
  });
  for (let step = 1; step <= 6; step += 1) {
    await client.send("Input.dispatchTouchEvent", {
      type: "touchMove",
      touchPoints: [0, 1].map((index) => ({
        x: start[index].x + ((end[index].x - start[index].x) * step) / 6,
        y: start[index].y + ((end[index].y - start[index].y) * step) / 6,
        id: index + 1,
      })),
    });
    await delay(18);
  }
  await client.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
}

async function layoutDiagnostics(client) {
  return evaluate(
    client,
    `(() => {
      const rect = (selector) => {
        const value = document.querySelector(selector)?.getBoundingClientRect();
        return value && { x: value.x, y: value.y, width: value.width, height: value.height, right: value.right, bottom: value.bottom };
      };
      const canvas = document.querySelector("canvas");
      const surface = document.querySelector(".globe-interaction-surface");
      const scroller = document.querySelector(".explore-content-scroll");
      return {
        viewport: { width: innerWidth, height: innerHeight },
        scrollWidth: document.documentElement.scrollWidth,
        overflowX: document.documentElement.scrollWidth - innerWidth,
        title: rect(".explore-intro-title"),
        actions: rect(".explore-intro-actions"),
        rail: rect(".explore-rail-shell"),
        surface: rect(".globe-interaction-surface"),
        surfacePointerEvents: surface && getComputedStyle(surface).pointerEvents,
        surfaceCursor: surface && getComputedStyle(surface).cursor,
        canvasDpr: canvas ? canvas.width / canvas.clientWidth : null,
        contentScroll: scroller && { clientHeight: scroller.clientHeight, scrollHeight: scroller.scrollHeight, scrollTop: scroller.scrollTop },
        progressUiPresent: /EUROPEAN FIELD NETWORK|Opening the field|Loading editorial type|Rendering Europe/.test(document.body.innerText),
        preloaderPresent: Boolean(document.querySelector('[aria-label="Loading Democratic Pulse"]')),
        phase: document.querySelector(".globe-interaction-layer")?.dataset.phase,
      };
    })()`
  );
}

async function measureFps(client) {
  return evaluate(
    client,
    `(new Promise((resolve) => {
      const samples = [];
      let previous = performance.now();
      const frame = (now) => {
        samples.push(now - previous);
        previous = now;
        if (samples.length < 90) requestAnimationFrame(frame);
        else {
          const usable = samples.slice(10);
          const average = usable.reduce((sum, value) => sum + value, 0) / usable.length;
          resolve({ averageFrameMs: average, fps: 1000 / average, maxFrameMs: Math.max(...usable) });
        }
      };
      requestAnimationFrame(frame);
    }))`
  );
}

async function globeDebugState(client) {
  return evaluate(
    client,
    `window.__globeDebugControls?.getState?.() ?? null`
  );
}

async function wheel(client, deltaY) {
  await client.send("Input.dispatchMouseEvent", {
    type: "mouseWheel",
    x: 430,
    y: 430,
    deltaX: 0,
    deltaY,
  });
}

async function focusedDebugPoint(client, id, lat, lon) {
  await evaluate(
    client,
    `window.__globeDebugControls.flyTo(${lat}, ${lon}, 1.4)`
  );
  await delay(1450);
  await screenshot(client, `geo-${id}`);
  return evaluate(
    client,
    `(() => {
      const element = document.querySelector('[data-geo-debug-id="${id}"]');
      const rect = element?.getBoundingClientRect();
      return rect ? {
        id: "${id}",
        x: rect.x + rect.width / 2,
        y: rect.y + 5,
        opacity: Number(getComputedStyle(element).opacity),
      } : null;
    })()`
  );
}

async function runCanonicalGlobeTests(client) {
  const available = await evaluate(client, `Boolean(window.__globeDebugControls)`);
  if (!available) return null;

  const start = await globeDebugState(client);

  await mouseDrag(client, { x: 330, y: 430 }, { x: 470, y: 430 });
  await delay(80);
  const afterRight = await globeDebugState(client);

  await mouseDrag(client, { x: 470, y: 430 }, { x: 330, y: 430 });
  await delay(80);
  const afterLeft = await globeDebugState(client);

  await mouseDrag(client, { x: 400, y: 500 }, { x: 400, y: 360 });
  await delay(80);
  const afterUp = await globeDebugState(client);

  await mouseDrag(client, { x: 400, y: 360 }, { x: 400, y: 500 });
  await delay(80);
  const afterDown = await globeDebugState(client);

  await evaluate(client, `window.__globeDebugControls.flyTo(0, 0, 1.4)`);
  await delay(1450);
  const beforeDiagonal = await globeDebugState(client);
  await mouseDrag(client, { x: 340, y: 500 }, { x: 470, y: 400 });
  await delay(80);
  const afterDiagonal = await globeDebugState(client);

  // Repeated full-height gestures are more aggressive than a normal 30-second
  // manual attempt and exercise both hard stops plus vertical inertia.
  let maximumObservedPitch = 0;
  for (let attempt = 0; attempt < 8; attempt += 1) {
    await mouseDrag(client, { x: 410, y: 180 }, { x: 410, y: 780 });
    const state = await globeDebugState(client);
    maximumObservedPitch = Math.max(maximumObservedPitch, Math.abs(state.targetPitch));
  }
  for (let attempt = 0; attempt < 16; attempt += 1) {
    await mouseDrag(client, { x: 410, y: 780 }, { x: 410, y: 180 });
    const state = await globeDebugState(client);
    maximumObservedPitch = Math.max(maximumObservedPitch, Math.abs(state.targetPitch));
  }
  const afterFlipAttempts = await globeDebugState(client);

  const yawStart = afterFlipAttempts.targetYaw;
  for (let turn = 0; turn < 6; turn += 1) {
    await mouseDrag(client, { x: 190, y: 440 }, { x: 810, y: 440 });
  }
  const afterUnlimitedYaw = await globeDebugState(client);

  await wheel(client, -2400);
  await delay(750);
  const atMinimumZoom = await globeDebugState(client);
  await wheel(client, 4800);
  await delay(900);
  const atMaximumZoom = await globeDebugState(client);

  // Combined reversal case: drag → active inertia → zoom → reverse drag → zoom.
  await mouseDrag(client, { x: 260, y: 430 }, { x: 590, y: 500 });
  const combinedAfterDrag = await globeDebugState(client);
  await delay(150);
  const combinedDuringInertia = await globeDebugState(client);
  await wheel(client, -700);
  await mouseDrag(client, { x: 590, y: 500 }, { x: 310, y: 390 });
  await wheel(client, 420);
  await delay(400);
  const combinedFinal = await globeDebugState(client);
  const activePerformance = await measureFps(client);

  const cities = [
    ["london", 51.5072, -0.1276],
    ["berlin", 52.52, 13.405],
    ["tokyo", 35.6762, 139.6503],
    ["sydney", -33.8688, 151.2093],
    ["new-york", 40.7128, -74.006],
  ];
  const focusedCities = [];
  for (const [id, lat, lon] of cities) {
    focusedCities.push(await focusedDebugPoint(client, id, lat, lon));
  }
  const referencePoint = focusedCities[0];
  const focusDeviation = focusedCities
    .filter(Boolean)
    .map((point) => Math.hypot(point.x - referencePoint.x, point.y - referencePoint.y));

  await evaluate(client, `window.__globeDebugControls.flyTo(51.5072, -0.1276, 1.4)`);
  await delay(1450);
  const londonBeforeZoom = await focusedDebugPoint(client, "london", 51.5072, -0.1276);
  await wheel(client, -2600);
  await delay(850);
  const londonAtMinZoom = await evaluate(
    client,
    `(() => {
      const rect = document.querySelector('[data-geo-debug-id="london"]')?.getBoundingClientRect();
      return rect && { x: rect.x + rect.width / 2, y: rect.y + 5 };
    })()`
  );
  await wheel(client, 5200);
  await delay(950);
  const londonAtMaxZoom = await evaluate(
    client,
    `(() => {
      const rect = document.querySelector('[data-geo-debug-id="london"]')?.getBoundingClientRect();
      return rect && { x: rect.x + rect.width / 2, y: rect.y + 5 };
    })()`
  );

  const runtime = await evaluate(
    client,
    `({
      canvasCount: document.querySelectorAll('canvas').length,
      iframeCount: document.querySelectorAll('iframe').length,
      webglCanvasCount: [...document.querySelectorAll('canvas')].filter((canvas) =>
        canvas.getContext('webgl2') || canvas.getContext('webgl')
      ).length,
    })`
  );

  return {
    runtime,
    directions: {
      rightFollowsPointer: afterRight.targetYaw > start.targetYaw,
      leftFollowsPointer: afterLeft.targetYaw < afterRight.targetYaw,
      upFollowsPointer: afterUp.targetPitch < afterLeft.targetPitch,
      downFollowsPointer: afterDown.targetPitch > afterUp.targetPitch,
      diagonalChangesBoth:
        afterDiagonal.targetYaw > beforeDiagonal.targetYaw &&
        afterDiagonal.targetPitch < beforeDiagonal.targetPitch,
    },
    constraints: {
      maximumObservedPitch,
      configuredLimitRadians: (65 * Math.PI) / 180,
      hardLimitHeld: maximumObservedPitch <= (65 * Math.PI) / 180 + 1e-9,
      rollStayedZero: [
        start,
        afterRight,
        afterLeft,
        afterUp,
        afterDown,
        afterDiagonal,
        afterFlipAttempts,
        afterUnlimitedYaw,
      ].every((state) => state.renderRoll === 0),
      unlimitedYawDelta: afterUnlimitedYaw.targetYaw - yawStart,
      exceededFullTurn: Math.abs(afterUnlimitedYaw.targetYaw - yawStart) > Math.PI * 2,
    },
    zoom: {
      atMinimumZoom,
      atMaximumZoom,
      londonAttachmentDriftPx: {
        minimum: Math.hypot(
          londonAtMinZoom.x - londonBeforeZoom.x,
          londonAtMinZoom.y - londonBeforeZoom.y
        ),
        maximum: Math.hypot(
          londonAtMaxZoom.x - londonBeforeZoom.x,
          londonAtMaxZoom.y - londonBeforeZoom.y
        ),
      },
    },
    combined: {
      afterDrag: combinedAfterDrag,
      duringInertia: combinedDuringInertia,
      final: combinedFinal,
    },
    geography: {
      focusedCities,
      maximumFocusDeviationPx: Math.max(...focusDeviation),
    },
    activePerformance,
  };
}

async function testMenu(client) {
  return evaluate(
    client,
    `(async () => {
      const trigger = document.querySelector(".explore-menu-button");
      trigger?.click();
      await new Promise((resolve) => setTimeout(resolve, 120));
      const opened = Boolean(document.querySelector('[role="dialog"][aria-label="Main menu"]'));
      const close = [...document.querySelectorAll("button")].find((node) => node.ariaLabel === "Close menu");
      close?.click();
      await new Promise((resolve) => setTimeout(resolve, 520));
      const closed = !document.querySelector('[role="dialog"][aria-label="Main menu"]');
      return { opened, closed, triggerExpanded: trigger?.getAttribute("aria-expanded") };
    })()`
  );
}

async function runDesktopInteraction(client) {
  const before = await markerSnapshot(client);
  await mouseDrag(client, { x: 360, y: 430 }, { x: 485, y: 475 });
  await delay(120);
  const afterDrag = await markerSnapshot(client);
  await delay(380);
  const afterInertia = await markerSnapshot(client);

  const markerCenter = await evaluate(
    client,
    `(() => {
      const node = [...document.querySelectorAll(".world-marker-button")].find((button) =>
        Number(getComputedStyle(button).opacity) > 0.55 && getComputedStyle(button).pointerEvents !== "none" && !button.ariaLabel?.includes("opportunities near")
      );
      const rect = node?.getBoundingClientRect();
      return rect ? { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 } : null;
    })()`
  );

  let markerDragSuppressed = null;
  let markerClickSelected = null;
  if (markerCenter) {
    const selectedBefore = await evaluate(client, `document.querySelectorAll(".explore-marker--selected").length`);
    await mouseDrag(client, markerCenter, { x: markerCenter.x + 48, y: markerCenter.y + 12 });
    await delay(100);
    const selectedAfterDrag = await evaluate(client, `document.querySelectorAll(".explore-marker--selected").length`);
    markerDragSuppressed = selectedAfterDrag === selectedBefore;
    await delay(1300);
    const freshCenter = await evaluate(
      client,
      `(() => {
        const node = [...document.querySelectorAll(".world-marker-button")].find((button) =>
          Number(getComputedStyle(button).opacity) > 0.55 && getComputedStyle(button).pointerEvents !== "none" && !button.ariaLabel?.includes("opportunities near")
        );
        const rect = node?.getBoundingClientRect();
        return rect ? { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 } : null;
      })()`
    );
    if (freshCenter) {
      await client.send("Input.dispatchMouseEvent", { type: "mousePressed", x: freshCenter.x, y: freshCenter.y, button: "left", clickCount: 1 });
      await client.send("Input.dispatchMouseEvent", { type: "mouseReleased", x: freshCenter.x, y: freshCenter.y, button: "left", clickCount: 1 });
    }
    await delay(120);
    markerClickSelected = (await evaluate(client, `document.querySelectorAll(".explore-marker--selected").length`)) > 0;
  }

  return {
    dragMovement: markerMovement(before, afterDrag),
    inertiaMovement: markerMovement(afterDrag, afterInertia),
    markerDragSuppressed,
    markerClickSelected,
  };
}

async function runViewport(client, width, height, label, captureIntro = true) {
  await navigate(client, width, height);
  await delay(220);
  const loading = await layoutDiagnostics(client);
  if (label === "1440x900") await screenshot(client, "preloader-clean-1440x900");
  if (label === "1440x900") {
    await waitForPreloaderExit(client);
    await screenshot(client, "entrance-start-1440x900");
    await delay(820);
    await screenshot(client, "entrance-mid-1440x900");
  }
  await waitForIntro(client);
  const intro = await layoutDiagnostics(client);
  if (captureIntro) await screenshot(client, `intro-${label}`);
  const transitionStartedAt = performance.now();
  await startExperience(client);
  if (label === "1440x900") {
    await delay(650);
    await screenshot(client, "transition-mid-1440x900");
  }
  const settle = await waitForExploreAndMeasureSettle(client);
  settle.transitionMs = performance.now() - transitionStartedAt;
  await delay(180);
  const explore = await layoutDiagnostics(client);
  await screenshot(client, `explore-${label}`);
  return { loading, intro, settle, explore };
}

async function main() {
  await mkdir(OUTPUT_DIR, { recursive: true });
  const profile = await mkdtemp(resolve(tmpdir(), "dp-explore-qa-chrome-"));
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
      ...(REDUCED_MOTION ? ["--force-prefers-reduced-motion"] : []),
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
    await waitForJsonVersion();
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
      if (entry.level === "error" || entry.level === "warning") browserIssues.push(`${entry.level}: ${entry.text}`);
    });

    const report = { desktop: {}, mobile: {}, browserIssues };
    report.desktop["1440x900"] = await runViewport(client, 1440, 900, "1440x900");
    report.desktop["1440x900"].interaction = await runDesktopInteraction(client);
    report.desktop["1440x900"].canonicalGlobe = await runCanonicalGlobeTests(client);
    report.desktop["1440x900"].menu = await testMenu(client);
    report.desktop["1440x900"].performance = await measureFps(client);
    if (!QUICK) {
      report.desktop["1920x1080"] = await runViewport(client, 1920, 1080, "1920x1080");
      report.desktop["2560x1440"] = await runViewport(client, 2560, 1440, "2560x1440", false);

      for (const [width, height] of [[390, 844], [393, 852], [430, 932], [768, 1024]]) {
        const label = `${width}x${height}`;
        report.mobile[label] = await runViewport(client, width, height, label, label === "390x844" || label === "768x1024");
        const beforeTouch = await markerSnapshot(client);
        await touchDrag(client, { x: width * 0.32, y: height * 0.27 }, { x: width * 0.64, y: height * 0.31 });
        await delay(180);
        const afterTouch = await markerSnapshot(client);
        report.mobile[label].touchMovement = markerMovement(beforeTouch, afterTouch);
        const beforePinch = await globeDebugState(client);
        await touchPinch(
          client,
          [{ x: width * 0.42, y: height * 0.28 }, { x: width * 0.58, y: height * 0.28 }],
          [{ x: width * 0.28, y: height * 0.28 }, { x: width * 0.72, y: height * 0.28 }]
        );
        await delay(420);
        const afterPinchOut = await globeDebugState(client);
        await touchPinch(
          client,
          [{ x: width * 0.28, y: height * 0.28 }, { x: width * 0.72, y: height * 0.28 }],
          [{ x: width * 0.44, y: height * 0.28 }, { x: width * 0.56, y: height * 0.28 }]
        );
        await delay(420);
        const afterPinchIn = await globeDebugState(client);
        report.mobile[label].pinch = {
          before: beforePinch,
          afterPinchOut,
          afterPinchIn,
          zoomInWorked: afterPinchOut.targetDistance < beforePinch.targetDistance,
          zoomOutWorked: afterPinchIn.targetDistance > afterPinchOut.targetDistance,
        };
        report.mobile[label].globeState = await globeDebugState(client);
        report.mobile[label].performance = await measureFps(client);
        report.mobile[label].runtime = await evaluate(
          client,
          `({
            canvasCount: document.querySelectorAll('canvas').length,
            iframeCount: document.querySelectorAll('iframe').length,
          })`
        );
        report.mobile[label].scroll = await evaluate(
          client,
          `(async () => {
            const scroller = document.querySelector(".explore-content-scroll");
            if (!scroller) return null;
            const before = scroller.scrollTop;
            scroller.scrollTop = Math.min(520, scroller.scrollHeight - scroller.clientHeight);
            await new Promise((resolve) => setTimeout(resolve, 120));
            return { before, after: scroller.scrollTop, max: scroller.scrollHeight - scroller.clientHeight };
          })()`
        );
      }
    }

    const reportName = REDUCED_MOTION ? "qa-reduced-motion-report.json" : QUICK ? "qa-quick-report.json" : "qa-report.json";
    await writeFile(resolve(OUTPUT_DIR, reportName), JSON.stringify(report, null, 2));
    socket.close();
    process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
  } catch (error) {
    const usefulErrors = chromeErrors
      .split("\n")
      .filter((line) => /ERROR|FATAL/i.test(line) && !/registration_request|web_applications|GCM|mcs_client/i.test(line))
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
