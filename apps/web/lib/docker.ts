import { execFile } from "child_process";
import { promisify } from "util";
import path from "path";

const execFileAsync = promisify(execFile);

const ALLOWED = new Set([
  "kafka",
  "kafka-connect",
  "mongodb",
  "mysql",
  "kafka-ui",
] as const);

export type InfraService = "kafka" | "kafka-connect" | "mongodb" | "mysql" | "kafka-ui";

function composeDir() {
  // apps/web -> project root (also works if cwd is already root)
  const cwd = process.cwd();
  if (cwd.replace(/\\/g, "/").endsWith("/apps/web")) {
    return path.resolve(cwd, "..", "..");
  }
  return cwd;
}

async function docker(args: string[]) {
  const { stdout, stderr } = await execFileAsync("docker", args, {
    cwd: composeDir(),
    timeout: 120_000,
    maxBuffer: 2 * 1024 * 1024,
  });
  return { stdout: stdout.trim(), stderr: stderr.trim() };
}

export function assertService(name: string): InfraService {
  if (!ALLOWED.has(name as InfraService)) {
    throw new Error(`Serviciu nepermis: ${name}`);
  }
  return name as InfraService;
}

export async function stopService(name: string) {
  const svc = assertService(name);
  const container = `zilnic-${svc === "kafka-connect" ? "connect" : svc === "kafka-ui" ? "kafka-ui" : svc}`;
  return docker(["stop", container]);
}

export async function startService(name: string) {
  const svc = assertService(name);
  const container = `zilnic-${svc === "kafka-connect" ? "connect" : svc === "kafka-ui" ? "kafka-ui" : svc}`;
  return docker(["start", container]);
}

export async function restartService(name: string) {
  const svc = assertService(name);
  const container = `zilnic-${svc === "kafka-connect" ? "connect" : svc === "kafka-ui" ? "kafka-ui" : svc}`;
  return docker(["restart", container]);
}

export async function listInfra() {
  const { stdout } = await docker([
    "ps",
    "-a",
    "--filter",
    "name=zilnic-",
    "--format",
    "{{.Names}}\t{{.Status}}",
  ]);
  const services = stdout
    .split("\n")
    .filter(Boolean)
    .map((line) => {
      const [name, ...rest] = line.split("\t");
      return { name, status: rest.join("\t") };
    });
  return services;
}
