// tick y close-round no dejan cerrar una ronda sin sus comprobaciones.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { run as checks } from "../.apm/skills/delivery-workflow/scripts/checks.mjs";
import { hashTop, run as spec } from "../.apm/skills/issue-spec/scripts/issue-spec.mjs";

const TOP = "## Qué hay que hacer\n\nAlgo.";
const task = (id, agent, round) => `- [ ] **${id}:** Algo\n  - **Agente:** \`${agent}\`${round ? `\n  - **Ronda:** ${round}` : ""}`;
const BODY = [
  TOP, "## Spec", "> Estado: **Borrador** · Creada: 2026-12-28 · Aprobada: —", "## Tasks",
  task("TASK-01", "code-tester", "0"), task("TASK-02", "code-developer", "1"), task("TASK-03", "concept-developer"),
  task("TASK-04", "code-tester"), task("TASK-05", "concept-tester"), task("TASK-06", "orquestador"), task("TASK-07", "manage-commit"),
].join("\n\n");

const git = (root, ...args) => execFileSync("git", args, { cwd: root, stdio: "pipe" });

function repo({ lint = "true", tests = "true" } = {}) {
  const root = mkdtempSync(join(tmpdir(), "receipt-"));
  git(root, "init", "-q");
  mkdirSync(join(root, "docs"));
  writeFileSync(join(root, "AGENTS.md"), `## Comandos\n\n- Lint: ${lint}\n- Formato: no hay\n- Tests: ${tests}\n`);
  writeFileSync(join(root, "docs", "ARCHITECTURE.md"), "- Comando: no hay\n");
  writeFileSync(join(root, ".gitignore"), "ignorado/\n");
  writeFileSync(join(root, "a.js"), "1\n");
  return root;
}

function issue(root) {
  const writes = [];
  const file = join(mkdtempSync(join(tmpdir(), "receipt-note-")), "ronda.md");
  const call = async (args) => {
    if (args[1] === "view") return JSON.stringify({ body: BODY });
    writes.push(args[1]);
    return "";
  };
  const send = (...args) => spec([...args, "--expect-top", hashTop(TOP)], { run: call, cwd: root });
  return {
    writes,
    tick: (...tasks) => send("tick", "7", ...tasks),
    close: (first, ...tasks) => {
      writeFileSync(file, `<!-- ${first} -->\nTasks: ${tasks.join(" ")}\n`);
      return send("close-round", "7", file, ...tasks);
    },
  };
}
const blocked = (pattern) => (error) => error.code === 8 && pattern.test(error.message);

test("tick rechaza las tasks de ronda y de cierre y no escribe nada", async () => {
  for (const tasks of [["TASK-02"], ["TASK-03"], ["TASK-04"], ["TASK-05"], ["TASK-01", "TASK-02", "TASK-03", "TASK-04", "TASK-05"]]) {
    const { tick, writes } = issue(repo());
    await assert.rejects(tick(...tasks), (error) => error.code === 1 && /close-round/.test(error.message) && !/TASK-01/.test(error.message));
    assert.deepEqual(writes, []);
  }
});

test("tick marca la partida y las tasks de la fase Pull request", async () => {
  const { tick, writes } = issue(repo());
  assert.match(await tick("TASK-01", "TASK-06", "TASK-07"), /marcadas/);
  assert.deepEqual(writes, ["edit"]);
});

test("close-round sin comprobaciones no publica ni marca nada", async () => {
  const { close, writes } = issue(repo());
  await assert.rejects(close("Ronda 1", "TASK-02", "TASK-04"), blocked(/faltan por ejecutar: lint, format, boundaries, tests/));
  assert.deepEqual(writes, []);
});

test("la ronda completa del ciclo se cierra, y la siguiente pide sus comprobaciones", async () => {
  const root = repo();
  const { close, writes } = issue(root);
  await checks(["run", "--only", "lint,format,boundaries"], { cwd: root });
  await checks(["run"], { cwd: root });
  writeFileSync(join(root, "a.test.js"), "nuevo\n");
  await assert.rejects(close("Ronda 1", "TASK-02", "TASK-04"), blocked(/cambiaron después de ejecutar: tests/));
  await checks(["run", "--only", "tests"], { cwd: root });
  assert.match(await close("Ronda 1", "TASK-02", "TASK-04"), /TASK-02, TASK-04 marcadas/);
  assert.deepEqual(writes, ["comment", "edit"]);
  await assert.rejects(close("Ronda 2", "TASK-02"), blocked(/faltan por ejecutar/));
});

test("una ronda solo de código no pide la suite, pero sí lint, formato y fronteras de los ficheros actuales", async () => {
  const root = repo();
  const { close } = issue(root);
  await checks(["run", "--only", "lint,format,boundaries"], { cwd: root });
  writeFileSync(join(root, "a.js"), "2\n");
  await assert.rejects(close("Ronda 1", "TASK-02"), blocked(/cambiaron después/));
  await checks(["run", "--only", "lint,format,boundaries"], { cwd: root });
  assert.match(await close("Ronda 1", "TASK-02"), /TASK-02 marcada/);
});

test("una comprobación que falla impide cerrar, salvo si ya fallaba en la partida", async () => {
  const root = repo({ tests: "false" });
  const { close } = issue(root);
  await checks(["run"], { cwd: root });
  await assert.rejects(close("Ronda 1", "TASK-04"), blocked(/fallan: tests/));
  const baseline = join(mkdtempSync(join(tmpdir(), "receipt-base-")), "b.json");
  await checks(["run", "--save-baseline", baseline], { cwd: root });
  await assert.rejects(close("Ronda 1", "TASK-04"), blocked(/faltan por ejecutar/));
  await checks(["run", "--baseline", baseline], { cwd: root });
  assert.match(await close("Ronda 1", "TASK-04"), /TASK-04 marcada/);
});

test("un commit y un fichero ignorado no invalidan la constancia; un borrado sí", async () => {
  const root = repo();
  const { close } = issue(root);
  const commit = () => {
    git(root, "add", "AGENTS.md", "docs", ".gitignore", "a.js");
    git(root, "-c", "user.name=a", "-c", "user.email=a@b.c", "commit", "-qm", "x");
  };
  await checks(["run"], { cwd: root });
  commit();
  mkdirSync(join(root, "ignorado"));
  writeFileSync(join(root, "ignorado", "x"), "x");
  assert.match(await close("Ronda 1", "TASK-02"), /marcada/);
  await checks(["run"], { cwd: root });
  rmSync(join(root, "a.js"));
  await assert.rejects(close("Ronda 1", "TASK-02"), blocked(/cambiaron después/));
});

test("el cierre de documentación y una ronda sin tasks no piden comprobaciones", async () => {
  const { close, writes } = issue(repo());
  assert.match(await close("Cierre", "TASK-03", "TASK-05"), /marcadas/);
  assert.match(await close("Ronda 1"), /publicado/);
  assert.deepEqual(writes, ["comment", "edit", "comment"]);
});

test("cada worktree lleva su constancia", async () => {
  const root = repo();
  git(root, "add", "AGENTS.md", "docs", ".gitignore", "a.js");
  git(root, "-c", "user.name=a", "-c", "user.email=a@b.c", "commit", "-qm", "x");
  const other = `${root}-wt`;
  git(root, "worktree", "add", "-q", other);
  await checks(["run"], { cwd: root });
  assert.ok(existsSync(join(root, ".git", "delivery-workflow-checks.json")));
  await assert.rejects(issue(other).close("Ronda 1", "TASK-02"), blocked(/faltan por ejecutar/));
  assert.match(await issue(root).close("Ronda 1", "TASK-02"), /marcada/);
});
