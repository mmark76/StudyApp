import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

describe("reviewed automatic release and manual recovery", () => {
  it("runs the actual gate CLI against eligible and skipped workflow data", () => {
    const run = spawnSync(process.platform === "win32" ? "python" : "python3", ["scripts/test_reviewed_release_gate.py"], { encoding: "utf8" });
    expect(run.error, run.error?.message).toBeUndefined();
    expect(run.status, run.stdout + run.stderr).toBe(0);
  });

  it("only automates same-repository successful main push CI with explicit eligibility", () => {
    const flow = read(".github/workflows/release.yml");
    expect(flow).toContain("workflow_dispatch:");
    expect(flow).toContain("workflows: [CI]");
    expect(flow).toContain("branches: [main]");
    expect(flow).toContain("github.repository == 'mmark76/StudyApp'");
    expect(flow).toContain("github.event.workflow_run.event == 'push'");
    expect(flow).toContain("github.event.workflow_run.head_repository.full_name == github.repository");
    expect(flow).toContain('git show "$sha^1:VERSION"');
    expect(flow).toContain('commits/$sha/pulls?per_page=100');
    expect(flow).toContain("scripts/reviewed-release-gate.py auto");
    expect(flow).toContain("needs: gate");
    expect(flow).toContain("if: needs.gate.outputs.eligible == 'true'");
    expect(flow).toContain('test "$sha" = "$GATED_SHA"');
    expect(flow).toContain('test "$sha" = "$GITHUB_SHA"');
    expect(flow).toContain('test "$SOURCE_SHA" = "$(git -C "$GITHUB_WORKSPACE" ls-remote origin refs/heads/main | cut -f1)"');
    expect(flow).toContain("--draft --latest=false");
    expect(flow).toContain("Build and verify Windows setup using the exact reviewed release ZIP");
    expect(flow).not.toContain("actions: write");
  });

  it("public promotion accepts real manual or auto releases, but never a successful no-op", () => {
    const flow = read(".github/workflows/publish-public-downloads.yml");
    expect(flow).toContain("github.event.workflow_run.event == 'workflow_dispatch' || github.event.workflow_run.event == 'workflow_run'");
    expect(flow).toContain("scripts/reviewed-release-gate.py mirror");
    expect(flow).toContain('echo "should_publish=false" >> "$GITHUB_OUTPUT"');
    expect(flow).toContain("if: steps.resolve.outputs.should_publish == 'true'");
    expect(flow).toContain("while IFS= read -r candidate");
    expect(flow).toContain('test "$decision" = skip');
    expect(flow).toContain("verify-public-release.py private");
    expect(flow).toContain("Cannot promote a non-newer public release.");
    expect(flow).toContain("secrets.STUDYAPP_PUBLIC_RELEASE_TOKEN");
    expect(flow).not.toContain("contents: write");
  });
  it("only refreshes Pages after a real mirror promotion or ordinary green main CI", () => {
    const flow = read(".github/workflows/deploy-pages.yml");
    expect(flow).toContain("workflows: [CI, Publish public StudyApp downloads]");
    expect(flow).toContain("github.event.workflow_run.name == 'CI' && github.event.workflow_run.event == 'push'");
    expect(flow).toContain('test "$TRIGGER_NAME" = CI');
    expect(flow).toContain("scripts/reviewed-release-gate.py pages");
    expect(flow).toContain('echo "eligible=false" >> "$GITHUB_OUTPUT"');
    expect(flow.match(/if: steps\.pages_gate\.outputs\.eligible == 'true'/g)).toHaveLength(3);
    expect(flow).toContain("node scripts/public-pages-tree.mjs");
    expect(flow).toContain("secrets.STUDYAPP_PUBLIC_RELEASE_TOKEN");
  });
});
