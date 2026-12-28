// La constancia de checks.mjs: qué comprobaciones pasaron y con qué ficheros. La escribe `checks.mjs run` y la exige `close-round`.
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { lstat, readFile, readlink, rm, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { promisify } from "node:util";

const exec = promisify(execFile);
const NAME = "delivery-workflow-checks.json";
const CODE = ["lint", "format", "boundaries"];

async function git(cwd, ...args) {
  return (await exec("git", args, { cwd, maxBuffer: 64 * 1024 * 1024 })).stdout;
}

// Dentro de .git: no se sube, y cada worktree tiene la suya. Fuera de un repositorio, null.
async function receiptPath(cwd) {
  try {
    return resolve(cwd, (await git(cwd, "rev-parse", "--git-path", NAME)).trim());
  } catch {
    return null;
  }
}

// La huella de los ficheros del repositorio, con los nuevos y sin los ignorados. Un commit sin más cambios no la altera.
export async function treeFingerprint(cwd) {
  const root = (await git(cwd, "rev-parse", "--show-toplevel")).trim();
  const listed = await git(root, "ls-files", "-z", "--cached", "--others", "--exclude-standard");
  const hash = createHash("sha256");
  for (const path of [...new Set(listed.split("\0").filter(Boolean))].sort()) {
    const full = join(root, path);
    const info = await lstat(full).catch(() => null);
    // Un fichero borrado no cuenta. Un submódulo es una carpeta y tampoco.
    if (!info || info.isDirectory()) continue;
    const content = info.isSymbolicLink() ? await readlink(full) : await readFile(full);
    hash.update(`${path}\0${createHash("sha256").update(content).digest("hex")}\0`);
  }
  return hash.digest("hex");
}

async function readReceipt(path) {
  try {
    const { checks } = JSON.parse(await readFile(path, "utf8"));
    return checks && typeof checks === "object" ? checks : {};
  } catch {
    return {};
  }
}

// Suma los resultados de esta ejecución a los que ya había: una ronda reparte sus comprobaciones en varias.
export async function recordChecks(cwd, results) {
  const path = await receiptPath(cwd);
  if (!path) return;
  const checks = await readReceipt(path);
  const tree = await treeFingerprint(cwd);
  for (const { name, status } of results) checks[name] = { status, tree };
  await writeFile(path, `${JSON.stringify({ checks }, null, 2)}\n`, "utf8");
}

// La partida y cada ronda cerrada empiezan de cero.
export async function clearChecks(cwd) {
  const path = await receiptPath(cwd);
  if (path) await rm(path, { force: true });
}

// Lo que falta para cerrar una ronda con tasks de estos agentes. null si no falta nada.
export async function missingChecks(cwd, agents) {
  const withTests = agents.includes("code-tester");
  if (!withTests && !agents.includes("code-developer")) return null;
  const path = await receiptPath(cwd);
  const checks = path ? await readReceipt(path) : {};
  const needed = withTests ? [...CODE, "tests"] : CODE;
  const absent = needed.filter((name) => !checks[name]);
  if (absent.length) return `faltan por ejecutar: ${absent.join(", ")}`;
  const failed = needed.filter((name) => checks[name].status === "fail");
  if (failed.length) return `fallan: ${failed.join(", ")}`;
  // Con code-tester, lint, formato y fronteras van antes de sus tests: solo la suite tiene que ser de los ficheros de ahora.
  const current = withTests ? ["tests"] : CODE;
  const tree = await treeFingerprint(cwd);
  const stale = current.filter((name) => checks[name].tree !== tree);
  return stale.length ? `los ficheros cambiaron después de ejecutar: ${stale.join(", ")}` : null;
}
