import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { z } from "zod";
import type { Delegation } from "../protocol/index.ts";

const file = z.strictObject({ path: z.string(), text: z.string() });
const delivery = z.strictObject({
  status: z.enum(["completed", "blocked"]),
  summary: z.string().trim().min(1),
  files: z.array(file),
  checks: z.array(z.strictObject({
    name: z.string().min(1), result: z.enum(["not-run", "passed", "failed", "defect-found"]),
    evidence: z.string(),
  })),
  unfinished: z.array(z.string()),
});
const { $schema, ...deliverySchema } = z.toJSONSchema(delivery);
export { deliverySchema };
export type Delivery = z.output<typeof delivery>;

// Every output directory is new, private and owned by the host. CLI tools have no write access.
// Use exact portable relative file names, never match globs or accept a parent directory grant.
export function checkPaths(paths: string[], allowed: string[]) {
  const names = new Set<string>();
  for (const path of paths) {
    const parts = path.split("/");
    if (!allowed.includes(path) || names.has(path.toLowerCase()) || parts.some(part =>
      !part || /[<>:"\\|?*\x00-\x1f]|[. ]$/.test(part) ||
      /^(?:\.git|\.libra|con|prn|aux|nul|com\d|lpt\d)(?:\.|$)/i.test(part))) {
      throw new Error("Not authorized to deliver this path");
    }
    names.add(path.toLowerCase());
  }
}

export function jobDir(state: string, dispatchId: string) {
  return join(state, "tasks", z.uuid().parse(dispatchId));
}

export function saveArtifact(filename: string, text: string) {
  mkdirSync(dirname(filename), { recursive: true, mode: 0o700 });
  writeFileSync(filename, text, { flag: "wx", mode: 0o600 });
}

export function workerPrompt(input: string, paths: string[]) {
  return [
    "你只执行本次子任务，不联系用户、评审或派工。只依据给定材料工作，不执行命令。需要负责人决定时使用 ask，收到答复再继续。",
    "只交付建议或隔离文件的完整文本，不要声称原项目已被修改。不要宣称执行过未实际运行的测试。受阻时保留已有工作和缺口。",
    paths.length ? `本次允许交付的文件名为 ${JSON.stringify(paths)}。未列出的文件不得交付。` :
      "本次只交付文字建议，写在 summary 中。不要生成代码或文件，files 必须为空数组。",
    "按交付格式返回结果。在 summary 说明实际产出。受阻时 status 填 blocked，unfinished 列出缺口。",
    "files 每项只含 path 和完整 text。checks 写明检查与证据，未运行填 not-run。没有的项目用空数组。",
    input,
  ].join("\n");
}

export function parseDelivery(text: string, paths: string[], maxBytes: number): Delivery {
  if (Buffer.byteLength(text) > maxBytes) throw new Error("Delivery exceeds the authorized byte budget");
  const raw = text.trim().replace(/^\x60{3}(?:json)?\s*/i, "").replace(/\s*\x60{3}$/, "");
  const result = delivery.parse(JSON.parse(raw));
  checkPaths(result.files.map(f => f.path), paths);
  if (result.status === "completed") {
    for (const required of paths) {
      if (!result.files.some(output => output.path === required)) {
        result.status = "blocked";
        result.unfinished.push(`缺少约定文件 ${required}`);
      }
    }
  }
  return result;
}

// Only whole, selected input snapshots can be compared. No project files are opened.
function change(path: string, before: string, after: string) {
  if (before === after) return "";
  const lines = (text: string) => text.match(/[^\n]*\n|[^\n]+$/g) ?? [];
  const oldLines = lines(before), newLines = lines(after);
  const block = (prefix: string, content: string[]) => content.map(line =>
    prefix + line + (line.endsWith("\n") ? "" : "\n\\ No newline at end of file\n")).join("");
  const range = (count: number) => count ? `1,${count}` : "0,0";
  return `--- a/${path}\n+++ b/${path}\n@@ -${range(oldLines.length)} +${range(newLines.length)} @@\n` +
    block("-", oldLines) + block("+", newLines);
}

export function storeDelivery(dir: string, result: Delivery, excerpts: Delegation["excerpts"]) {
  let diff = "";
  for (const output of result.files) {
    saveArtifact(join(dir, "files", output.path), output.text);
    const base = excerpts?.find(e => e.source === output.path);
    if (base) diff += change(output.path, base.text, output.text);
  }
  if (diff) saveArtifact(join(dir, "changes.diff"), diff);
  const report = { ...result, files: result.files.map(f => f.path), diff: diff ? "changes.diff" : null };
  saveArtifact(join(dir, "report.json"), JSON.stringify(report, null, 2));
}

export function loadDelivery(dir: string, paths: string[]): Delivery {
  const report = JSON.parse(readFileSync(join(dir, "report.json"), "utf8"));
  const names = z.array(z.string()).parse(report.files);
  checkPaths(names, paths);
  const files = names.map(path => ({ path, text: readFileSync(join(dir, "files", path), "utf8") }));
  const { diff, ...body } = report;
  return delivery.parse({ ...body, files });
}
