const { spawn } = require("node:child_process");
const path = require("node:path");

const env = { ...process.env };
delete env.ELECTRON_RUN_AS_NODE;

const electronExe = require("electron");
const child = spawn(electronExe, [path.join(__dirname)], {
  env,
  stdio: "inherit",
});

child.on("exit", (code) => {
  process.exit(code || 0);
});
