import { execFile } from "node:child_process";
import { copyFile, mkdir, mkdtemp, rm } from "node:fs/promises";
import { existsSync, realpathSync, statSync } from "node:fs";
import { isAbsolute, join, relative, sep } from "node:path";
import { promisify } from "node:util";

const execute = promisify(execFile);

export function authorizedRoot(workspace: string, projectId: string) {
  const root = isAbsolute(workspace) && realpathSync(workspace);
  if (!root || !isAbsolute(projectId) || relative(root, realpathSync(projectId)) !== "" || !statSync(root).isDirectory()) {
    throw new Error("Native workspace must match the authorized project root");
  }
  return root;
}

// Compare the files on disk, including staged and untracked input, without
// updating the user's index, refs or object store. Keep only the resulting diff.
export async function observeWorkspace<T>(cwd: string, state: string, dir: string, work: () => Promise<T>) {
  const env = { ...process.env, GIT_OPTIONAL_LOCKS: "0" } as NodeJS.ProcessEnv;
  for (const key of ["GIT_DIR", "GIT_WORK_TREE", "GIT_INDEX_FILE", "GIT_OBJECT_DIRECTORY", "GIT_ALTERNATE_OBJECT_DIRECTORIES"]) {
    delete env[key];
  }
  await mkdir(state, { recursive: true, mode: 0o700 });
  const localState = relative(cwd, realpathSync(state));
  if (!localState) throw new Error("LIBRA_HOME must be separate from the authorized project root");
  const scratch = await mkdtemp(join(state, "snapshot-"));
  const git = async (...args: string[]) => (await execute("git", [
    "-c", `core.hooksPath=${scratch}`, "-c", "core.fsmonitor=false", "-c", "core.splitIndex=false", ...args,
  ], { cwd, env, windowsHide: true, maxBuffer: 16 * 1024 * 1024 })).stdout;
  try {
    if (existsSync(join(cwd, ".git"))) {
      const paths = await git("rev-parse", "--path-format=absolute", "--git-path", "index", "--git-path", "objects");
      const [index, objects] = paths.trimEnd().split(/\r?\n/);
      env.GIT_INDEX_FILE = join(scratch, "index");
      env.GIT_OBJECT_DIRECTORY = join(scratch, "objects");
      env.GIT_ALTERNATE_OBJECT_DIRECTORIES = JSON.stringify(objects);
      await mkdir(env.GIT_OBJECT_DIRECTORY);
      if (existsSync(index)) await copyFile(index, env.GIT_INDEX_FILE);
    } else {
      // A selected subdirectory must not discover the parent repository.
      await git("init", "--bare", "--quiet", "--template=", scratch);
      env.GIT_DIR = scratch;
      env.GIT_WORK_TREE = cwd;
    }
    const excludes = [":(exclude,glob)**/.libra/**"];
    if (localState !== ".libra" && localState !== ".." && !isAbsolute(localState) && !localState.startsWith(".." + sep)) {
      const literal = localState.split(sep).join("/").replace(/[?*[\]\\]/g, "\\$&");
      excludes.push(`:(exclude,glob)${literal}/**`);
    }
    const snapshot = async () => {
      await git("add", "-A", "--", ".", ...excludes);
      return (await git("write-tree")).trim();
    };
    const before = await snapshot();
    const dirty = new Set((await git("diff", "--cached", "--name-only", "--no-renames", "-z")).split("\0"));
    const result = await work();
    const after = await snapshot();
    const files = (await git("diff", "--name-only", "--no-renames", "-z", before, after)).split("\0").filter(Boolean);
    const diff = files.length ? join(dir, "changes.diff") : null;
    if (diff) {
      await mkdir(dir, { recursive: true, mode: 0o700 });
      await git("diff", "--no-textconv", "--no-ext-diff", "--binary", "--no-renames", `--output=${diff}`, before, after);
    }
    return { result, files, diff, existingChanges: files.filter(path => dirty.has(path)) };
  } finally {
    await rm(scratch, { recursive: true, force: true });
  }
}
