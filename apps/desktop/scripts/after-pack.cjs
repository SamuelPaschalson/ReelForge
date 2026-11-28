// electron-builder afterPack hook: give RinDrow.exe its icon and name.
//
// electron-builder normally does this while signing, but that step needs a
// helper archive that only unpacks on Windows with Developer Mode on (it holds
// macOS symlinks). Running rcedit ourselves works everywhere, before the
// installer is built, so the installed app has the right icon too.
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { execFileSync } = require("node:child_process");

function findRcedit() {
  if (process.env.RCEDIT && fs.existsSync(process.env.RCEDIT)) return process.env.RCEDIT;
  const cache = path.join(process.env.LOCALAPPDATA || path.join(os.homedir(), "AppData", "Local"), "electron-builder", "Cache", "winCodeSign");
  if (!fs.existsSync(cache)) return null;
  for (const dir of fs.readdirSync(cache)) {
    const exe = path.join(cache, dir, "rcedit-x64.exe");
    if (fs.existsSync(exe)) return exe;
  }
  return null;
}

exports.default = async function afterPack(context) {
  if (context.electronPlatformName !== "win32") return;
  const { productFilename, info } = context.packager.appInfo;
  const exe = path.join(context.appOutDir, `${productFilename}.exe`);
  const icon = path.join(__dirname, "..", "assets", "icon.ico");
  const rcedit = findRcedit();
  if (!rcedit) {
    console.warn("  • rcedit not found: RinDrow.exe keeps the default icon (set RCEDIT to rcedit-x64.exe)");
    return;
  }
  const version = context.packager.appInfo.version;
  execFileSync(rcedit, [
    exe,
    "--set-icon", icon,
    "--set-file-version", version,
    "--set-product-version", version,
    "--set-version-string", "ProductName", productFilename,
    "--set-version-string", "FileDescription", productFilename,
    "--set-version-string", "CompanyName", productFilename,
    "--set-version-string", "LegalCopyright", info?.metadata?.copyright || `Copyright ${new Date().getFullYear()} ${productFilename}`,
    "--set-version-string", "OriginalFilename", `${productFilename}.exe`,
  ]);
  console.log(`  • icon and details set on ${productFilename}.exe`);
};
