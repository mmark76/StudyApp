import { execFileSync } from "node:child_process";
const files = execFileSync("git", ["ls-files", "-z"], { encoding: "utf8" }).split("\0");
const stems = new Map();
for (const path of files) {
  if (!/\.tsx?$/i.test(path)) continue;
  const stem = path.toLowerCase().replace(/\.tsx?$/, "");
  const previous = stems.get(stem);
  if (previous && previous !== path) throw new Error(`Case-insensitive TypeScript module collision: ${previous} / ${path}`);
  stems.set(stem, path);
}
console.log("Case-insensitive TypeScript module paths verified.");
