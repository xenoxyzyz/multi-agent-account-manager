import { cpSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const source = new URL("../src-tauri/icons/android/", import.meta.url);
const destination = new URL("../src-tauri/gen/android/app/src/main/res/", import.meta.url);
const configPath = new URL("../src-tauri/tauri.android.conf.json", import.meta.url);
const { productName } = JSON.parse(readFileSync(configPath, "utf8"));
const appLabel = productName.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");

cpSync(source, destination, { recursive: true });

const stringsPath = new URL("values/strings.xml", destination);
const strings = readFileSync(stringsPath, "utf8");
const updatedStrings = strings.replace(
  /(<string name="(?:app_name|main_activity_title)">)[^<]*(<\/string>)/g,
  (_match, openingTag, closingTag) => `${openingTag}${appLabel}${closingTag}`,
);

if (updatedStrings !== strings) {
  writeFileSync(stringsPath, updatedStrings);
}

const javaRoot = fileURLToPath(new URL("../src-tauri/gen/android/app/src/main/java/", import.meta.url));
function findMainActivity(directory) {
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const entryPath = join(directory, entry.name);
    if (entry.isDirectory()) {
      const nestedMatch = findMainActivity(entryPath);
      if (nestedMatch) return nestedMatch;
    } else if (entry.name === "MainActivity.kt") {
      return entryPath;
    }
  }
  return null;
}

const mainActivityPath = findMainActivity(javaRoot);
if (!mainActivityPath) {
  throw new Error(`Could not find generated Android MainActivity under ${javaRoot}`);
}
const mainActivity = readFileSync(mainActivityPath, "utf8");
const backOverride = "  override val handleBackNavigation: Boolean = true";
if (!mainActivity.includes(backOverride)) {
  const lineEnding = mainActivity.includes("\r\n") ? "\r\n" : "\n";
  const activityDeclaration = /(class MainActivity\s*:\s*TauriActivity\(\)\s*\{\r?\n)/;
  if (!activityDeclaration.test(mainActivity)) {
    throw new Error(`Could not locate the Tauri MainActivity declaration in ${mainActivityPath}`);
  }
  const updatedActivity = mainActivity.replace(
    activityDeclaration,
    (_match) => `${_match}${backOverride}${lineEnding}`,
  );
  writeFileSync(mainActivityPath, updatedActivity);
}
