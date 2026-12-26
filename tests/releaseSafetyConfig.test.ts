import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

function readRepositoryFile(path: string): string {
  return readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
}

describe("release safety configuration", () => {
  it("precaches offline PDF and import resources", () => {
    const config = readRepositoryFile("vite.config.ts");

    expect(config).toContain("mjs");
    expect(config).toContain("templates/*.csv");
    expect(config).toContain("templates/*.json");
    expect(config).toContain("study-assistant-avatar.svg");
  });

  it("keeps a keyboard skip target and responsive Structured Study grid", () => {
    const layout = readRepositoryFile("src/shared/components/AppLayout.tsx");
    const structuredStudy = readRepositoryFile("src/features/study/StudyTheoryPage.tsx");
    const styles = readRepositoryFile("src/styles/global.css");

    expect(layout).toContain('className="skip-link"');
    expect(layout).toContain('id="main-content"');
    expect(structuredStudy).not.toContain('style={{ gridTemplateColumns: "repeat(3');
    expect(styles).toContain("--blue-600: #b45309;");
    expect(styles).toContain("--blue-600: #047857;");
    expect(styles).toContain("outline: 3px solid var(--focus-ring)");
  });
});
