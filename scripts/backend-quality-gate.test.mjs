import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const checker = fileURLToPath(new URL("../.opendock/harness/opendock__backend-ultrawork/check.mjs", import.meta.url));

async function checkFixture(t, name, source) {
  const dir = await mkdtemp(path.join(tmpdir(), "jimin-backend-gate-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  await writeFile(path.join(dir, name), source);
  const result = spawnSync(process.execPath, [checker], { cwd: dir, encoding: "utf8" });
  if (result.error) throw result.error;
  return { status: result.status, output: result.stdout + result.stderr };
}

test("a typed credential parameter is not a credential value; an actual default beside it still fails", async (t) => {
  const safe = await checkFixture(t, "request.ts", "export function request(token: string, path: string) { return path; }");
  assert.equal(safe.status, 0, safe.output);
  const unsafe = await checkFixture(t, "request.ts", 'function request(token: string, apiKey: string = "synthetic-example-value") {}');
  assert.equal(unsafe.status, 1, unsafe.output);
  assert.match(unsafe.output, /\[hardcoded-secret\] request\.ts/);
});

test("selection labels are not SQL; a query inside the same callback is still checked", async (t) => {
  const labels = 'const ui = { selectedDate: d => `${d}의 일정`, select: (t) => `${t} 선택`, deleteSelected: n => `${n}개 삭제` };';
  const safe = await checkFixture(t, "labels.ts", labels);
  assert.equal(safe.status, 0, safe.output);
  for (const query of ['`SeLeCt * FROM tasks WHERE id = ${id}`', '"UPDATE tasks SET title = " + title']) {
    const unsafe = await checkFixture(t, "labels.ts", `${labels}\nconst actions = { select: (id) => ${query} };`);
    assert.equal(unsafe.status, 1, unsafe.output);
    assert.match(unsafe.output, /\[sql-concat\] labels\.ts/);
  }
});

test("runtime-issued values pass, but a literal fallback, adjacent secret or unquoted config value blocks release", async (t) => {
  const generated = 'const session = { accessToken: crypto.randomUUID(), refreshToken: makeValue() };';
  const safe = await checkFixture(t, "session.ts", generated);
  assert.equal(safe.status, 0, safe.output);
  for (const [file, content] of [
    ["fallback.ts", 'const session = { accessToken: makeValue() || "synthetic-example-value" };'],
    ["adjacent.js", 'const session = { accessToken: makeValue(), "apiKey": "synthetic-example-value" };'],
    ["settings.yaml", "token: synthetic-example-value"],
  ]) {
    const unsafe = await checkFixture(t, file, content);
    assert.equal(unsafe.status, 1, unsafe.output);
    assert.ok(unsafe.output.includes(`[hardcoded-secret] ${file}`), unsafe.output);
  }
});

test("a component accepts a session reference but not embedded credentials or an interpolated query", async (t) => {
  const ok = await checkFixture(t, "screen.tsx", 'const row = <View accessToken={session.accessToken} label={`${n}건 선택`} />;');
  assert.equal(ok.status, 0, ok.output);
  for (const [file, source, rule] of [
    ["screen.tsx", 'save({ tokens: { accessToken: "synthetic-example-value" } });', "hardcoded-secret"],
    ["screen.jsx", 'const row = <View accessToken={"synthetic-example-value"} />;', "hardcoded-secret"],
    ["screen.tsx", 'const query = `SELECT title FROM tasks WHERE id = ${id}`;', "sql-concat"],
  ]) {
    const unsafe = await checkFixture(t, file, source);
    assert.equal(unsafe.status, 1, unsafe.output);
    assert.ok(unsafe.output.includes(`[${rule}] ${file}`), unsafe.output);
  }
});
