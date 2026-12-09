// Snapvere by Brendigo — build-time only source materialization.
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
const root = fileURLToPath(new URL("../", import.meta.url));
const script = fileURLToPath(new URL("./prepare_rustsec_backports.py", import.meta.url));
const python = process.platform === "win32" ? "python" : "python3";
const result = spawnSync(python, [script, root], { stdio: "inherit", cwd: root });
if (result.error) throw result.error;
process.exit(result.status ?? 1);
