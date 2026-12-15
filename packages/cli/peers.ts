import { execFile } from "node:child_process";
import { globSync, mkdirSync, mkdtempSync } from "node:fs";
import { rm } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { antigravity } from "../../adapters/antigravity/index.ts";
import { antigravityModels } from "../../adapters/antigravity/models.ts";
import { codex, codexModels } from "../../adapters/codex/index.ts";
import { NotDispatched, type Member, type Peer } from "../protocol/index.ts";
import type { Team } from "./team.ts";

const execute = promisify(execFile);

async function prepareAntigravity(cwd: string, signal: AbortSignal) {
  // Global rules enter the model context before tool permissions apply.
  const rules = globSync([
    "{AGENTS,GEMINI}.md", "config/{AGENTS,GEMINI}.md", "config/rules.json",
    "config/rules/*.md", "config/plugins/*/rules/*.md",
  ], { cwd: join(homedir(), ".gemini") });
  if (rules.length) throw new NotDispatched("Antigravity 检测到全局规则。请为答疑端配置不含全局规则的独立用户目录。");

  // Stop ancestor rule discovery at this empty repo. Never inherit the host's GIT_DIR.
  await execute("git", ["init", "--quiet", "--template="], {
    cwd, signal, windowsHide: true,
    env: { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, HOME: cwd, USERPROFILE: cwd },
  });
}

export async function isolated<T>(state: string, id: Member, signal: AbortSignal, run: (cwd: string) => Promise<T>) {
  const root = join(state, "peers");
  mkdirSync(root, { recursive: true, mode: 0o700 });
  const cwd = mkdtempSync(join(root, id + "-"));
  try {
    if (id === "antigravity") await prepareAntigravity(cwd, signal);
    return await run(cwd);
  } finally {
    // On Windows agy can release the working directory after its process exits.
    await rm(cwd, { recursive: true, force: true, maxRetries: 5 });
  }
}

export async function models(id: Member, team: Team, signal: AbortSignal) {
  const { model, effort } = team[id];
  const cwd = team[id].workspace ?? process.cwd();
  const catalog = id === "codex" ? await codexModels(cwd, signal) : await antigravityModels(cwd, signal);
  return { member: id, defaults: { model, effort }, ...catalog };
}

export function member(state: string, id: Member, offline: boolean): Peer {
  return {
    id,
    async answer(prompt, signal, tool, selection) {
      if (offline) {
        const text = tool === "review"
          ? "请先区分相同文件副本和相似连拍。只有前者能用逐字节比较确认，范围会改变扫描和交互方案。"
          : "等待超时只能说明等待结束。先查原任务，状态未知时不要重发。";
        return { text: `[离线模拟 · ${id}] ${text}`, model: "offline" };
      }
      const adapter = id === "codex" ? codex : antigravity;
      return isolated(state, id, signal, cwd => adapter(cwd).answer(prompt, signal, tool, selection));
    },
  };
}
