import { spawn } from "node:child_process";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolve } from "node:path";

const CHROME_PATH = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const ORIGIN = process.env.PHASE5A_ORIGIN ?? "http://localhost:3001";
const OUTPUT_DIR = resolve("artifacts/phase-5a");
const DEBUG_PORT = 9300 + (process.pid % 300);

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

      const listeners = this.listeners.get(message.method);
      if (listeners) listeners.forEach((listener) => listener(message.params));
    });
  }

  send(method, params = {}) {
    const id = this.nextId++;
    return new Promise((resolveRequest, rejectRequest) => {
      this.pending.set(id, { resolve: resolveRequest, reject: rejectRequest });
      this.socket.send(JSON.stringify({ id, method, params }));
    });
  }

  once(method, timeout = 15_000) {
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
      if (!this.listeners.has(method)) this.listeners.set(method, new Set());
      this.listeners.get(method).add(listener);
    });
  }
}

async function waitForJsonVersion() {
  for (let attempt = 0; attempt < 80; attempt += 1) {
    try {
      const response = await fetch(`http://127.0.0.1:${DEBUG_PORT}/json/version`);
      if (response.ok) return response.json();
    } catch {
      // Chrome has not opened its debugging port yet.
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
  if (result.exceptionDetails) throw new Error(result.exceptionDetails.text);
  return result.result?.value;
}

async function setViewport(client, width, height) {
  await client.send("Emulation.setDeviceMetricsOverride", {
    width,
    height,
    deviceScaleFactor: 1,
    mobile: width <= 480,
    screenWidth: width,
    screenHeight: height,
  });
  await client.send("Emulation.setScrollbarsHidden", { hidden: true });
}

async function navigate(client, path, width, height) {
  await setViewport(client, width, height);
  const loaded = client.once("Page.loadEventFired");
  await client.send("Page.navigate", { url: `${ORIGIN}${path}` });
  await loaded;
  await evaluate(client, "document.fonts.ready.then(() => true)");
  // The World surface needs real time for its client-only WebGL scene and decoded land
  // mask. A virtual-time budget can advance timers before those GPU resources settle.
  await delay(path === "/world" ? 4_500 : 2_500);
  await evaluate(
    client,
    `(() => {
      document.querySelectorAll("nextjs-portal").forEach((node) => { node.style.display = "none"; });
      return { width: window.innerWidth, height: window.innerHeight, path: location.pathname };
    })()`
  );
}

async function selectVisibleOpportunity(client) {
  return evaluate(
    client,
    `(async () => {
      const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
      const visible = (button) => {
        const rect = button.getBoundingClientRect();
        const style = getComputedStyle(button);
        return style.pointerEvents !== "none" && Number(style.opacity) > 0.45 &&
          rect.right > 0 && rect.left < innerWidth && rect.bottom > 0 && rect.top < innerHeight;
      };
      const buttons = () => [...document.querySelectorAll(".world-marker-button")].filter(visible);
      let singles = buttons().filter((button) => !button.ariaLabel?.includes("opportunities near"));
      if (!singles.length) {
        const cluster = buttons().find((button) => button.ariaLabel?.includes("opportunities near"));
        cluster?.click();
        await wait(1_500);
        singles = buttons().filter((button) => !button.ariaLabel?.includes("opportunities near"));
      }
      let selected = null;
      for (const button of singles) {
        button.click();
        await wait(220);
        selected = button.ariaLabel;
        if (document.querySelector(".event-preview__media")) break;
      }
      return { selected, preview: Boolean(document.querySelector(".event-preview")) };
    })()`
  );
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
  const path = resolve(OUTPUT_DIR, `${name}.png`);
  await writeFile(path, Buffer.from(result.data, "base64"));
  return path;
}

async function chromeDiagnostics(client) {
  return evaluate(
    client,
    `(() => {
      const chrome = document.querySelector(".experience-chrome");
      const rect = chrome?.getBoundingClientRect();
      const style = chrome ? getComputedStyle(chrome) : null;
      return {
        rect: rect && { x: rect.x, y: rect.y, width: rect.width, height: rect.height },
        display: style?.display,
        opacity: style?.opacity,
        visibility: style?.visibility,
        zIndex: style?.zIndex,
        scrollX,
        scrollY,
        visualOffsetTop: visualViewport?.offsetTop,
        activeClass: document.activeElement?.className,
        topLeftClass: document.elementFromPoint(24, 24)?.className,
      };
    })()`
  );
}

async function main() {
  await mkdir(OUTPUT_DIR, { recursive: true });
  const profile = await mkdtemp(resolve(tmpdir(), "dp-phase5a-chrome-"));
  const chrome = spawn(
    CHROME_PATH,
    [
      "--headless=new",
      "--no-first-run",
      "--no-default-browser-check",
      "--hide-scrollbars",
      "--enable-webgl",
      "--ignore-gpu-blocklist",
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
    await client.send("Page.enable");
    await client.send("Runtime.enable");

    const captures = [];

    await navigate(client, "/world", 1920, 1080);
    captures.push(await screenshot(client, "01-world-fresh-1920"));

    await navigate(client, "/world", 1440, 900);
    captures.push(await screenshot(client, "02-world-clusters-1440"));
    const desktopSelection = await selectVisibleOpportunity(client);
    if (!desktopSelection.preview) throw new Error("Could not open the desktop opportunity preview");
    await delay(650);
    const desktopChrome = await chromeDiagnostics(client);
    captures.push(await screenshot(client, "03-world-selected-1440"));

    await navigate(client, "/feed", 1024, 768);
    captures.push(await screenshot(client, "04-feed-1024"));

    await navigate(client, "/world", 390, 844);
    captures.push(await screenshot(client, "05-world-mobile-390"));
    const mobileSelection = await selectVisibleOpportunity(client);
    if (!mobileSelection.preview) throw new Error("Could not open the mobile opportunity preview");
    await delay(650);
    const mobileChrome = await chromeDiagnostics(client);
    captures.push(await screenshot(client, "06-world-mobile-selected-390"));

    socket.close();
    process.stdout.write(
      `${JSON.stringify({ captures, desktopSelection, mobileSelection, desktopChrome, mobileChrome }, null, 2)}\n`
    );
  } catch (error) {
    const usefulErrors = chromeErrors
      .split("\n")
      .filter((line) => /ERROR|FATAL/i.test(line) && !/registration_request|web_applications/i.test(line))
      .slice(-12)
      .join("\n");
    if (usefulErrors) process.stderr.write(`${usefulErrors}\n`);
    throw error;
  } finally {
    const exited = new Promise((resolveExit) => chrome.once("exit", resolveExit));
    chrome.kill("SIGTERM");
    await Promise.race([exited, delay(1_500)]);
    // Chrome can release extension-storage files a beat after its main process exits.
    // A second explicit attempt keeps the disposable profile from making a successful
    // capture run fail during cleanup.
    try {
      await rm(profile, { recursive: true, force: true, maxRetries: 2, retryDelay: 120 });
    } catch {
      await delay(250);
      await rm(profile, { recursive: true, force: true, maxRetries: 3, retryDelay: 160 });
    }
  }
}

await main();
