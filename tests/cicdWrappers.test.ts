import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const headers = {
  "ci.yml": "name: CI\n\non:\n  pull_request:\n  push:\n    branches: [main]\n    paths-ignore:\n      - '**/*.md'\n  workflow_dispatch:\n\npermissions:\n  contents: read\n\nconcurrency:\n  group: ci-${{ github.workflow }}-${{ github.ref }}\n  cancel-in-progress: true\n\n",
  "deploy-pages.yml": "name: Deploy public StudyApp download page\n\non:\n  workflow_run:\n    workflows: [CI, Publish public StudyApp downloads]\n    types: [completed]\n    branches: [main]\n\npermissions:\n  contents: read\n  actions: read\n\nconcurrency:\n  group: studyapp-public-pages\n  cancel-in-progress: false\n\n",
  "linux-package.yml": "name: Verify Linux desktop package\n\non:\n  workflow_call:\n    inputs:\n      source_sha:\n        type: string\n        required: true\n  workflow_dispatch:\n\npermissions:\n  contents: read\n\nconcurrency:\n  group: linux-package-${{ inputs.source_sha && github.run_id || github.ref }}\n  cancel-in-progress: true\n\n",
  "macos-package.yml": "name: Verify macOS desktop packages\n\non:\n  workflow_call:\n    inputs:\n      source_sha:\n        type: string\n        required: true\n  workflow_dispatch:\n\npermissions:\n  contents: read\n\nconcurrency:\n  group: macos-package-${{ inputs.source_sha && github.run_id || github.ref }}\n  cancel-in-progress: true\n\n",
  "publish-public-downloads.yml": "name: Publish public StudyApp downloads\n\non:\n  workflow_run:\n    workflows: [Publish reviewed StudyApp release]\n    types: [completed]\n    branches: [main]\n  workflow_dispatch:\n    inputs:\n      version_tag:\n        description: \"Retry only an already reviewed private release (vX.Y.Z)\"\n        required: true\n        type: string\n\n# This workflow cannot write to the private source repository. The scoped\n# public-repository credential is exposed only to the final promotion step.\npermissions:\n  contents: read\n  actions: read\n\nconcurrency:\n  group: studyapp-public-downloads\n  cancel-in-progress: false\n\n",
  "release.yml": "name: Publish reviewed StudyApp release\n\non:\n  workflow_dispatch:\n  workflow_run:\n    workflows: [CI]\n    types: [completed]\n    branches: [main]\n\npermissions:\n  contents: read\n  actions: read\n\nconcurrency:\n  group: studyapp-reviewed-release\n  cancel-in-progress: false\n\n",
  "verify-portable-release.yml": "name: Verify portable release artifact workflow\n\non:\n  pull_request:\n    paths:\n      - '.github/workflows/verify-portable-release.yml'\n      - '.github/workflows/linux-package.yml'\n      - '.github/workflows/macos-package.yml'\n      - '.github/workflows/release.yml'\n      - '.github/workflows/publish-public-downloads.yml'\n      - 'packaging/**'\n      - 'scripts/**'\n      - 'local-companion/**'\n      - 'src/**'\n      - 'public/**'\n      - 'package*.json'\n      - 'VERSION'\n      - 'vite.config.ts'\n  workflow_dispatch:\n\npermissions:\n  contents: read\n\nconcurrency:\n  group: verify-portable-release-${{ github.ref }}\n  cancel-in-progress: true\n\n"
} as const;
const pin = "03f659b15d56195722c47d52aa94f0e6d506ab9e";
const repo = "mmark76/Markellos-Ecosystem-CICD";
describe("private pinned reusable CI/CD caller wrappers", () => {
  for (const [file, header] of Object.entries(headers)) {
    it(`preserves the reviewed trigger and concurrency for ${file}`, () => {
      const flow = readFileSync(new URL("../.github/workflows/" + file, import.meta.url), "utf8");
      expect(flow.startsWith(header + "jobs:\n  pipeline:\n")).toBe(true);
      expect(flow.match(/^    uses: .*$/gm)).toEqual([`    uses: ${repo}/.github/workflows/studyapp-${file}@${pin}`]);
      expect(flow).not.toContain("runs-on:");
      expect(flow).not.toContain("secrets: inherit");
      const secret = "      STUDYAPP_PUBLIC_RELEASE_TOKEN: ${{ secrets.STUDYAPP_PUBLIC_RELEASE_TOKEN }}";
      if (file === "publish-public-downloads.yml" || file === "deploy-pages.yml") {
        expect(flow).toContain(secret);
        expect(flow).not.toContain("contents: write");
      } else {
        expect(flow).not.toContain(secret);
      }
      if (file === "release.yml") expect(flow).toContain("    permissions:\n      contents: write\n      actions: read\n      pull-requests: read");
      else expect(flow).not.toContain("contents: write");
      if (file === "ci.yml") {
        const lock = JSON.parse(readFileSync(new URL("../package-lock.json", import.meta.url), "utf8"));
        const version = lock.packages["node_modules/@playwright/test"].version;
        expect(version).toMatch(/^\d+\.\d+\.\d+$/u);
        expect(flow).toContain(`playwright_version: '${version}'`);
      }
    });
  }
});
