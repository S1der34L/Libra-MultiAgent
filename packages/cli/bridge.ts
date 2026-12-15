// Spawned only by a managed native CLI. The host owns policy, credentials and MCP state.
import { createConnection } from "node:net";

const pipe = createConnection(process.argv[2]);
process.stdin.pipe(pipe).pipe(process.stdout);
pipe.once("close", () => process.stdin.destroy());
process.stdin.once("end", () => pipe.end());
