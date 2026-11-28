import { spawn } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const mode = process.argv[2];
if (mode !== "dev" && mode !== "start") {
  console.error("Use this launcher with `dev` or `start`.");
  process.exit(2);
}

const nextCli = path.join(root, "node_modules/next/dist/bin/next");
const tsxCli = path.join(root, "node_modules/tsx/dist/cli.mjs");
const workerMode = mode === "dev" ? "dev" : "start";
const nextArgs = [mode, ...process.argv.slice(3)];
let web;
let worker;
let workerRestartTimer;
let webStartTimer;
let stopping = false;
let startedWeb = false;
let restartDelay = 1_000;

function startWeb(reason) {
  if (stopping || startedWeb) return;
  startedWeb = true;
  clearTimeout(webStartTimer);
  if (reason) console.warn(`[SamePage] ${reason}`);
  console.log(`[SamePage] Starting the ${mode === "dev" ? "preview" : "app"}…`);
  web = spawn(process.execPath, [nextCli, ...nextArgs], { cwd: root, stdio: "inherit", env: process.env });
  web.once("error", (error) => {
    console.error(`[SamePage] Could not start Next.js: ${error.message}`);
    void shutdown(1);
  });
  web.once("exit", (code, signal) => {
    if (stopping) return;
    const exitCode = code ?? (signal ? 1 : 0);
    void shutdown(exitCode);
  });
}

function launchWorker() {
  if (stopping) return;
  console.log("[Tina] Starting the call assistant…");
  worker = spawn(process.execPath, [tsxCli, "src/agent/tina.ts", workerMode], {
    cwd: root,
    stdio: ["ignore", "pipe", "pipe"],
    env: process.env,
  });
  let startupBuffer = "";
  const showWorkerOutput = (stream, chunk) => {
    const output = chunk.toString();
    stream.write(output.split(/\r?\n/).filter(Boolean).map((line) => `[Tina] ${line}\n`).join(""));
    startupBuffer = (startupBuffer + output).slice(-8_000);
    if (/registered worker/i.test(startupBuffer)) {
      restartDelay = 1_000;
      startWeb("Tina is connected and ready for calls.");
    }
  };
  worker.stdout.on("data", (chunk) => showWorkerOutput(process.stdout, chunk));
  worker.stderr.on("data", (chunk) => showWorkerOutput(process.stderr, chunk));
  worker.once("error", (error) => {
    console.error(`[Tina] Could not start: ${error.message}`);
    startWeb("Tina could not start yet. The rest of SamePage will still open while she retries.");
  });
  worker.once("exit", (code, signal) => {
    worker = undefined;
    if (stopping) return;
    if (!startedWeb) startWeb("Tina is reconnecting. The rest of SamePage will still open.");
    console.warn(`[Tina] Assistant stopped (${signal ?? code ?? "unknown"}); retrying shortly.`);
    workerRestartTimer = setTimeout(launchWorker, restartDelay);
    restartDelay = Math.min(restartDelay * 2, 15_000);
  });
}

async function shutdown(code = 0) {
  if (stopping) return;
  stopping = true;
  clearTimeout(workerRestartTimer);
  clearTimeout(webStartTimer);
  const children = [web, worker].filter(Boolean);
  for (const child of children) child.kill("SIGTERM");
  await Promise.race([
    Promise.all(children.map((child) => new Promise((resolve) => child.once("exit", resolve)))),
    new Promise((resolve) => setTimeout(resolve, 4_000)),
  ]);
  for (const child of children) if (child.exitCode === null && child.signalCode === null) child.kill("SIGKILL");
  process.exitCode = code;
}

process.once("SIGINT", () => void shutdown(130));
process.once("SIGTERM", () => void shutdown(143));

launchWorker();
// A misconfigured or offline assistant should not prevent the app itself from opening.
webStartTimer = setTimeout(() => startWeb("Tina is taking longer than usual to connect. SamePage will keep retrying in the background."), 18_000);
