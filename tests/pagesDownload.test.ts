import { describe, expect, it } from "vitest";
import { mkdtemp, readdir, readFile, rm, writeFile, symlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { renderDownloadPage, stageDownloadPage } from "../scripts/stage-pages-download.mjs";
import { makePublicPagesTree } from "../scripts/public-pages-tree.mjs";

const tag = "v1.7.1";
const name = `StudyApp-Local-Windows-Stable-${tag}.zip`;
const browser_download_url = `https://github.com/mmark76/StudyApp-Releases/releases/download/${tag}/${name}`;
const setupName = `StudyApp-Local-Windows-Setup-${tag}.exe`;
const setupUrl = `https://github.com/mmark76/StudyApp-Releases/releases/download/${tag}/${setupName}`;
const release = { tag_name: tag, draft: false, prerelease: false, assets: [name, `${name}.sha256`, setupName, `${setupName}.sha256`].map(asset => ({ name: asset, browser_download_url: `https://github.com/mmark76/StudyApp-Releases/releases/download/${tag}/${asset}`, size: 1024 })) };
const template = await readFile(new URL("../ops/pages-download.html", import.meta.url), "utf8");

describe("StudyApp download-only site", () => {
  it("renders a complete English default and a complete Greek alternative", () => {
    const english = renderDownloadPage(template, release);
    const greek = renderDownloadPage(template, release, "el");
    expect(english).toContain('<html lang="en">');
    expect(english).toContain('href="/el/">Ελληνικά</a>');
    expect(english).toContain("© 2026 Markellos Markides. All rights reserved.");
    expect(greek).toContain("© 2026 Markellos Markides. Με επιφύλαξη παντός δικαιώματος.");
    for (const html of [english, greek]) {
      expect(html.match(/<img src="data:image\/webp;base64,/gu)).toHaveLength(7);
      expect(html.match(/<figure class="preview-wide">/gu)).toHaveLength(3);
      expect(html.indexOf('class="landing-copy"')).toBeLessThan(html.indexOf('class="app-preview"'));
    }
    expect(english).toContain("Updating to a newer version");
    expect(english).toContain('aria-labelledby="migration"');
    expect(english).toContain("Already using StudyApp? One-time update required");
    expect(english).toContain("1.7.8 or earlier");
    expect(english).toContain("Do not overwrite or delete the existing folder.");
    expect(english.indexOf('aria-labelledby="migration"')).toBeLessThan(english.indexOf('aria-labelledby="start"'));
    expect(english).toContain(`href="${setupUrl}"`);
    expect(greek).toContain('<html lang="el">');
    expect(greek).toContain('href="/">English</a>');
    expect(greek).toContain("Αναβάθμιση σε νεότερη έκδοση");
    expect(greek).toContain("Χρησιμοποιείς ήδη το StudyApp; Απαιτείται μία ενημέρωση");
    expect(greek).toContain("Μην αντικαταστήσεις ή διαγράψεις τον υπάρχοντα φάκελο.");
    expect(greek).toContain(`href="${browser_download_url}"`);
    for (const html of [english, greek]) {
      expect(html).toContain(`href="${setupUrl}.sha256" aria-label="Windows Setup SHA-256">SHA-256</a>`);
      expect(html).toContain(`href="${browser_download_url}.sha256" aria-label="Windows ZIP SHA-256">SHA-256</a>`);
    }
    expect(greek).not.toContain("__STUDYAPP_");
    expect(() => renderDownloadPage(template, release, "unknown")).toThrow();
  });

  it("uses the verified stable Windows download, not the source archive", () => {
    const html = renderDownloadPage(template, release);
    expect(html).toContain(`href="${browser_download_url}"`);
    expect(html).toContain(`/blob/main/README.md`);
    expect(html).toContain(`/releases/tag/${tag}`);
    expect(html).toContain(`href="${setupUrl}"`);
    expect(html).not.toContain("github.com/mmark76/StudyApp/");
    expect(html.match(/class="download"/gu)).toHaveLength(1);
    expect(html).not.toMatch(/__STUDYAPP_|manifest\.webmanifest|<iframe/iu);
    expect(html.match(/<script>/gu)).toHaveLength(1);
    expect(html).toContain('window.location.hash === "#/workspace-beta"');
    expect(html).toContain('window.history.replaceState(window.history.state, "", url.href)');
  });

  it("shows all three verified portable platforms only when the complete official asset set is present", () => {
    const bases = [`StudyApp-Local-Linux-${tag}.tar.gz`, `StudyApp-Local-macOS-Unsigned-${tag}-arm64.zip`, `StudyApp-Local-macOS-Unsigned-${tag}-x64.zip`];
    const portable = bases.flatMap(name => [name, `${name}.sha256`]).map(asset => ({
      name: asset, browser_download_url: `https://github.com/mmark76/StudyApp-Releases/releases/download/${tag}/${asset}`, size: 1024
    }));
    expect(renderDownloadPage(template, release)).not.toContain('aria-labelledby="portable-platforms"');
    for (const language of ["en", "el"]) {
      const html = renderDownloadPage(template, { ...release, assets: [...release.assets, ...portable] }, language);
      expect(html).toContain('aria-labelledby="portable-platforms"');
      for (const asset of portable) expect(html).toContain(`href="${asset.browser_download_url}"`);
      expect(html).toContain("Gatekeeper");
    }
    expect(() => renderDownloadPage(template, { ...release, assets: [...release.assets, ...portable.slice(0, -1)] })).toThrow();
    expect(() => renderDownloadPage(template, { ...release, assets: [...release.assets, ...portable, portable[0]] })).toThrow();
  });

  it.each([
    { ...release, tag_name: 'v1.7.1"broken' },
    { ...release, prerelease: true },
    { ...release, draft: true },
    { ...release, assets: [] },
    { ...release, assets: release.assets.filter(asset => asset.name !== `${setupName}.sha256`) },
    { ...release, assets: release.assets.map(asset => ({ ...asset, browser_download_url: asset.browser_download_url.replace("StudyApp-Releases", "StudyApp") })) },
    { ...release, assets: [{ name, browser_download_url: "https://example.com/other.zip", size: 1024 }] },
  ])("rejects malformed or unavailable downloads", (invalidRelease) => {
    expect(() => renderDownloadPage(template, invalidRelease)).toThrow();
  });

  it("stages only the landing, fallback and retired Web worker", async () => {
    const dir = await mkdtemp(join(tmpdir(), "studyapp-pages-"));
    const output = join(dir, "pages");
    try {
      await stageDownloadPage(release, output);
      expect((await readdir(output)).sort()).toEqual([".nojekyll", "404.html", "CNAME", "el", "index.html", "sw.js"]);
      expect(await readFile(join(output, "404.html"), "utf8")).toBe(await readFile(join(output, "index.html"), "utf8"));
      expect(await readdir(join(output, "el"))).toEqual(["index.html"]);
    expect(await readFile(join(output, "CNAME"), "utf8")).toBe("studyapp.markellosecosystem.com\n");
    expect(await readFile(join(output, ".nojekyll"), "utf8")).toBe("");
    expect(await readFile(join(output, "el", "index.html"), "utf8")).toContain('<html lang="el">');
    expect(await readFile(join(output, "sw.js"), "utf8")).toContain("self.registration.unregister()");
      const tree = await makePublicPagesTree(output);
      expect(tree.tree.map(entry => entry.path)).toEqual([".nojekyll", "404.html", "CNAME", "el/index.html", "index.html", "sw.js"]);
      expect(tree.tree.every(entry => entry.mode === "100644" && entry.type === "blob")).toBe(true);
      // The public mirror accepts only the exact retired-route cleanup script.
      const greekPath = join(output, "el", "index.html");
      const greek = await readFile(greekPath, "utf8");
      for (const tampered of [
        greek.replace('window.location.hash === "#/workspace-beta"', 'true'),
        greek.replace(/<script>.*?<\/script>/u, ""),
        greek.replace("</body>", '<script src="/other.js"></script></body>'),
        greek.replace(/<img src="data:image\/webp;base64,[A-Za-z0-9+/=]+"/u, '<img src="https://example.com/image.webp"'),
        greek.replace(/data:image\/webp;base64,[A-Za-z0-9+/=]+/u, 'data:image/webp;base64,AAAA'),
        greek.replace("</body>", '<img src="https://example.com/image.webp" alt="Unexpected"></body>'),
        greek.replace("</body>", greek.match(/<script>.*?<\/script>/u)![0] + "</body>"),
      ]) {
        await writeFile(greekPath, tampered);
        await expect(makePublicPagesTree(output)).rejects.toThrow("Unexpected content in public landing");
      }
      await writeFile(greekPath, greek);
      await writeFile(join(output, "private-source.ts"), "do not publish");
      await expect(makePublicPagesTree(output)).rejects.toThrow("Unexpected public landing entry");
      await rm(join(output, "private-source.ts"));
      await writeFile(join(output, "CNAME"), "attacker.example\n");
      await expect(makePublicPagesTree(output)).rejects.toThrow("Unexpected public landing metadata");
      await writeFile(join(output, "CNAME"), "studyapp.markellosecosystem.com\n");
      await rm(join(output, "sw.js"));
      await symlink(join(output, "index.html"), join(output, "sw.js"));
      await expect(makePublicPagesTree(output)).rejects.toThrow("Unexpected public landing entry");
      await expect(stageDownloadPage(release, output)).rejects.toThrow();
    } finally { await rm(dir, { recursive: true, force: true }); }
  });
});
