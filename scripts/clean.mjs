// dist/ is committed: start from nothing, so a removed module does not linger.
import fs from "node:fs";
fs.rmSync(new URL("../dist", import.meta.url), { recursive: true, force: true });
