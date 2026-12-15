import { execFile } from "node:child_process";
import { stripVTControlCharacters } from "node:util";
import { NotDispatched, type ModelChoice } from "../../packages/protocol/index.ts";

function query(cwd: string, args: string[], signal: AbortSignal) {
  return new Promise<string>((resolve, reject) => {
    const child = execFile("agy", args, { cwd, signal, windowsHide: true }, (error, out, err) => {
      if (error) reject(new NotDispatched(stripVTControlCharacters(err).trim() || error.message));
      else resolve(stripVTControlCharacters(out.trim() || err));
    });
    child.stdin?.end();
  });
}

// agy models returns a slug and a display name. Only interpret a suffix as a
// tier if this installation actually advertises it as an effort option.
export function parseModels(list: string, help: string) {
  const efforts = help.match(/--effort\s+[^\n]*?\(([\w|.-]+)\)/)?.[1].split("|") ?? [];
  const models = [];
  for (const line of list.split("\n")) {
    const match = line.trim().match(/^([\w./:-]+)\s+(.+)$/);
    if (!match || match[1] === "Fetching" || match[1].endsWith(":")) continue;
    const [, model, name] = match;
    const effort = efforts.find(e => model.endsWith("-" + e));
    const family = effort ? model.slice(0, -effort.length - 1) : model;
    models.push({ model, name, family, effort });
  }
  if (!models.length) throw new NotDispatched("agy models 未返回可识别的模型列表");
  return { models, efforts };
}

export async function antigravityModels(cwd: string, signal: AbortSignal) {
  const list = await query(cwd, ["models"], signal);
  return parseModels(list, await query(cwd, ["--help"], signal));
}

export function resolveAntigravity({ model, effort }: ModelChoice, catalog: ReturnType<typeof parseModels>): ModelChoice {
  const { models, efforts } = catalog;
  const selected = models.find(m => m.model === model);
  const variants = models.filter(m => m.family === (selected?.family ?? model) && m.effort);
  if (model && !selected && (!effort || !variants.length)) {
    throw new NotDispatched(`agy 不提供 ${model}。可选模型 ${models.map(m => m.model).join(", ")}`);
  }
  if (!effort) return model ? { model } : {};
  if (variants.length) {
    const variant = variants.find(m => m.effort === effort);
    if (variant) return { model: variant.model };
    throw new NotDispatched(`${model} 不支持 ${effort}。可选强度 ${variants.map(m => m.effort).join(", ")}`);
  }
  if (!efforts.includes(effort)) {
    throw new NotDispatched(`agy 不支持 ${effort}。本机 --effort 可选值 ${efforts.join(", ")}`);
  }
  // For the native default or an unsuffixed ID, agy owns the per-model check.
  return model ? { model, effort } : { effort };
}

export function modelArgs({ model, effort }: ModelChoice) {
  return [...(model ? ["--model", model] : []), ...(effort ? ["--effort", effort] : [])];
}

export async function antigravityChoice(cwd: string, choice: ModelChoice, signal: AbortSignal) {
  if (choice.model || choice.effort) return resolveAntigravity(choice, await antigravityModels(cwd, signal));
  // Print mode can open a browser and wait for OAuth. An explicitly configured
  // Gemini key provider, unlike an account session, has no login to check.
  if (!process.env.GEMINI_API_KEY) await query(cwd, ["login", "--status"], signal);
  return {};
}
