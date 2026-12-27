import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { configureTestDatabaseEnv } from "../auth/__tests__/test-env.js";

const testDbUrl = configureTestDatabaseEnv();

const serverDir = resolve(import.meta.dirname, "../..");
const require = createRequire(resolve(serverDir, "package.json"));
const prismaEntry = require.resolve("prisma/build/index.js");

execFileSync(process.execPath, [prismaEntry, "migrate", "deploy"], {
  cwd: serverDir,
  stdio: "inherit",
  env: {
    ...process.env,
    DATABASE_URL: testDbUrl,
    DIRECT_URL: testDbUrl,
  },
});
