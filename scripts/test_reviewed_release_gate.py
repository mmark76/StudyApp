import importlib.util
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest

SCRIPT = Path(__file__).with_name("reviewed-release-gate.py")
spec = importlib.util.spec_from_file_location("reviewed_release_gate", SCRIPT)
gate = importlib.util.module_from_spec(spec)
spec.loader.exec_module(gate)

SHA = "a" * 40
OTHER = "b" * 40
CI_ID = 101
RELEASE_ID = 102
REPO = "mmark76/StudyApp"


def run_fixture(path, name, event, run_id):
    return {"id": run_id, "head_sha": SHA, "head_branch": "main", "event": event,
            "status": "completed", "conclusion": "success", "path": path, "name": name,
            "repository": {"full_name": REPO}, "head_repository": {"full_name": REPO}}


def ci_fixture():
    return run_fixture(".github/workflows/ci.yml", "CI", "push", CI_ID)


def merged_pr():
    return {"state": "closed", "merged_at": "2026-01-01T00:00:00Z", "merge_commit_sha": SHA,
            "head": {"repo": {"full_name": REPO}},
            "base": {"ref": "main", "repo": {"full_name": REPO}}}


def auto(**changes):
    data = {"source_sha": SHA, "workflow_sha": SHA, "current_sha": SHA, "trigger_sha": SHA,
            "trigger_id": CI_ID, "version": "1.7.12", "previous_version": "1.7.11",
            "trigger_run": ci_fixture(), "prs": [merged_pr()], "existing_tag": False, "release_tags": []}
    data.update(changes)
    return gate.auto_decision(**data)


def job(name, step, conclusion="success"):
    return {"name": name, "status": "completed", "conclusion": conclusion,
            "steps": [{"name": step, "status": "completed", "conclusion": conclusion}]}


def release_fixture(event="workflow_run"):
    return run_fixture(".github/workflows/release.yml", "Publish reviewed StudyApp release", event, RELEASE_ID)


def published_jobs(with_gate=True):
    jobs = [
        job("package", "Verify reviewed main and unique version"),
        job("windows-installer", "Build and verify Windows setup using the exact reviewed release ZIP"),
        job("publish", "Verify all artifacts and publish reviewed release"),
    ]
    if with_gate:
        jobs.insert(0, job("gate", "Decide whether reviewed version is eligible"))
    return {"jobs": jobs}


def skipped_jobs():
    jobs = published_jobs()
    for entry in jobs["jobs"][1:]:
        entry["conclusion"] = "skipped"
        entry["steps"] = []
    return jobs


def reusable_jobs(jobs):
    return {"jobs": [{**entry, "name": "pipeline / " + entry["name"]}
                     for entry in jobs["jobs"]]}


class AutoEligibility(unittest.TestCase):
    def test_release_bump_on_reviewed_exact_main(self):
        self.assertEqual(auto(), "publish")
        self.assertEqual(auto(version="1.10.0", previous_version="1.9.9"), "publish")

    def test_ordinary_or_stale_commit_never_releases(self):
        self.assertEqual(auto(version="1.7.11"), "skip")
        self.assertEqual(auto(version="1.6.99"), "skip")
        self.assertEqual(auto(current_sha=OTHER), "skip")
        self.assertEqual(auto(workflow_sha=OTHER), "skip")
        self.assertEqual(auto(source_sha=OTHER), "skip")

    def test_unreviewed_or_fork_pr_never_releases(self):
        self.assertEqual(auto(prs=[]), "skip")
        for pr in ({**merged_pr(), "merged_at": None}, {**merged_pr(), "merge_commit_sha": OTHER},
                   {**merged_pr(), "base": {"ref": "other", "repo": {"full_name": REPO}}},
                   {**merged_pr(), "head": {"repo": {"full_name": "fork/StudyApp"}}}):
            self.assertEqual(auto(prs=[pr]), "skip")

    def test_duplicate_tag_or_draft_skips(self):
        self.assertEqual(auto(existing_tag=True), "skip")
        self.assertEqual(auto(release_tags=["v1.7.10", "v1.7.12"]), "skip")
        self.assertEqual(auto(release_tags=["v1.7.10"]), "publish")

    def test_invalid_ci_cannot_release(self):
        for changed in ({"event": "pull_request"}, {"event": "workflow_dispatch"},
                        {"head_branch": "other"}, {"head_sha": OTHER}, {"conclusion": "failure"},
                        {"head_repository": {"full_name": "fork/StudyApp"}}, {"id": 99},
                        {"repository": {"full_name": "other/repo"}}, {"path": ".github/workflows/other.yml"}):
            with self.assertRaises(ValueError):
                auto(trigger_run={**ci_fixture(), **changed})
        with self.assertRaises(ValueError):
            auto(version="1.07.12")

    def test_actual_cli_entrypoint_with_synthetic_metadata(self):
        with tempfile.TemporaryDirectory() as name:
            folder = Path(name)
            sources = {"ci": json.dumps(ci_fixture()), "prs": json.dumps([merged_pr()]), "tag": "", "releases": ""}
            for path, content in sources.items():
                (folder / path).write_text(content, encoding="utf-8")
            def invoke(version, previous):
                return subprocess.run([sys.executable, str(SCRIPT), "auto", SHA, SHA, SHA, SHA, str(CI_ID),
                                       version, previous, *(str(folder / path) for path in sources)],
                                      capture_output=True, text=True, check=True).stdout.strip()
            self.assertEqual(invoke("1.7.12", "1.7.11"), "publish")
            self.assertEqual(invoke("1.7.12", "1.7.12"), "skip")


class MirrorEligibility(unittest.TestCase):
    def test_actual_automatic_or_legacy_manual_release(self):
        self.assertEqual(gate.classify_release_run(release_fixture(), published_jobs(), SHA, RELEASE_ID), "publish")
        self.assertEqual(gate.classify_release_run(release_fixture("workflow_dispatch"),
                                                  published_jobs(with_gate=False), SHA, RELEASE_ID), "publish")

    def test_exact_native_release_jobs_are_required_when_present(self):
        jobs = published_jobs()
        names = ("linux-package / Build and verify Linux portable runtime",
                 "macos-package / Verify native macOS package (arm64)",
                 "macos-package / Verify native macOS package (x64)")
        jobs["jobs"].extend(job(name, "Verify native archive") for name in names)
        self.assertEqual(gate.classify_release_run(release_fixture(), jobs, SHA, RELEASE_ID), "publish")
        jobs["jobs"].pop()
        with self.assertRaises(ValueError):
            gate.classify_release_run(release_fixture(), jobs, SHA, RELEASE_ID)

    def test_reusable_release_requires_all_native_jobs_and_preserves_noop(self):
        jobs = published_jobs()
        names = ("linux-package / Build and verify Linux portable runtime",
                 "macos-package / Verify native macOS package (arm64)",
                 "macos-package / Verify native macOS package (x64)")
        jobs["jobs"].extend(job(name, "Verify native archive") for name in names)
        self.assertEqual(gate.classify_release_run(release_fixture(), reusable_jobs(jobs), SHA, RELEASE_ID), "publish")
        self.assertEqual(gate.classify_release_run(release_fixture(), reusable_jobs(skipped_jobs()), SHA, RELEASE_ID), "skip")
        for bad in (reusable_jobs(published_jobs()), {"jobs": reusable_jobs(jobs)["jobs"] + [jobs["jobs"][0]]},
                    {"jobs": reusable_jobs(jobs)["jobs"] + [reusable_jobs(jobs)["jobs"][0]]}):
            with self.assertRaises(ValueError):
                gate.classify_release_run(release_fixture(), bad, SHA, RELEASE_ID)

    def test_auto_noop_skips_without_assets(self):
        jobs = skipped_jobs()
        self.assertEqual(gate.classify_release_run(release_fixture(), jobs, SHA, RELEASE_ID), "skip")
        jobs["jobs"][0]["conclusion"] = "skipped"
        jobs["jobs"][0]["steps"] = []
        self.assertEqual(gate.classify_release_run(release_fixture(), jobs, SHA, RELEASE_ID), "skip")
        with self.assertRaises(ValueError):
            gate.classify_release_run(release_fixture("workflow_dispatch"), jobs, SHA, RELEASE_ID)

    def test_release_without_real_gate_installer_or_publish_never_mirrors(self):
        for indexes in (0, 1, 2, 3):
            jobs = published_jobs()
            jobs["jobs"][indexes]["conclusion"] = "failure"
            with self.assertRaises(ValueError):
                gate.classify_release_run(release_fixture(), jobs, SHA, RELEASE_ID)
        jobs = published_jobs()
        jobs["jobs"][2]["steps"] = []
        with self.assertRaises(ValueError):
            gate.classify_release_run(release_fixture(), jobs, SHA, RELEASE_ID)
        with self.assertRaises(ValueError):
            gate.classify_release_run(release_fixture(), published_jobs(with_gate=False), SHA, RELEASE_ID)
        with self.assertRaises(ValueError):
            gate.classify_release_run({**release_fixture(), "head_sha": OTHER}, published_jobs(), SHA, RELEASE_ID)
        with self.assertRaises(ValueError):
            gate.classify_release_run(release_fixture("pull_request"), published_jobs(), SHA, RELEASE_ID)

    def test_actual_mirror_cli_entrypoint(self):
        with tempfile.TemporaryDirectory() as name:
            folder = Path(name)
            run, jobs = folder / "run.json", folder / "jobs.json"
            run.write_text(json.dumps(release_fixture()), encoding="utf-8")
            def invoke(data):
                jobs.write_text(json.dumps(data), encoding="utf-8")
                return subprocess.run([sys.executable, str(SCRIPT), "mirror", str(run), str(jobs), SHA, str(RELEASE_ID)],
                                      capture_output=True, text=True, check=True).stdout.strip()
            self.assertEqual(invoke(skipped_jobs()), "skip")
            self.assertEqual(invoke(published_jobs()), "publish")



class PagesEligibility(unittest.TestCase):
    def fixture(self, event="workflow_run", conclusion="success"):
        run = run_fixture(".github/workflows/publish-public-downloads.yml",
                          "Publish public StudyApp downloads", event, RELEASE_ID)
        jobs = {"jobs": [{"name": "publish", "status": "completed", "conclusion": "success",
                          "steps": [
                              {"name": "Resolve the exact successful private Windows release",
                               "status": "completed", "conclusion": "success"},
                              {"name": "Publish only Windows runtime assets to the empty distribution repository",
                               "status": "completed", "conclusion": conclusion},
                          ]}]}
        return run, jobs

    def test_real_mirror_refreshes_and_noop_skips_pages(self):
        for event in ("workflow_dispatch", "workflow_run"):
            run, jobs = self.fixture(event)
            self.assertEqual(gate.classify_mirror_run(run, jobs, SHA, RELEASE_ID), "publish")
        run, jobs = self.fixture(conclusion="skipped")
        self.assertEqual(gate.classify_mirror_run(run, jobs, SHA, RELEASE_ID), "skip")
        jobs["jobs"][0]["conclusion"] = "skipped"
        jobs["jobs"][0]["steps"] = []
        self.assertEqual(gate.classify_mirror_run(run, jobs, SHA, RELEASE_ID), "skip")

    def test_reusable_mirror_name_and_duplicate_rejection(self):
        run, jobs = self.fixture()
        self.assertEqual(gate.classify_mirror_run(run, reusable_jobs(jobs), SHA, RELEASE_ID), "publish")
        run, skipped = self.fixture(conclusion="skipped")
        self.assertEqual(gate.classify_mirror_run(run, reusable_jobs(skipped), SHA, RELEASE_ID), "skip")
        with self.assertRaises(ValueError):
            gate.classify_mirror_run(run, {"jobs": jobs["jobs"] + reusable_jobs(jobs)["jobs"]}, SHA, RELEASE_ID)

    def test_new_runtime_mirror_step_names_refresh_pages(self):
        run, jobs = self.fixture()
        jobs["jobs"][0]["steps"][0]["name"] = "Resolve the exact successful private runtime release"
        jobs["jobs"][0]["steps"][1]["name"] = "Publish only verified runtime assets to the empty distribution repository"
        self.assertEqual(gate.classify_mirror_run(run, jobs, SHA, RELEASE_ID), "publish")

    def test_unverified_or_failed_mirror_cannot_refresh_pages(self):
        run, jobs = self.fixture(conclusion="failure")
        with self.assertRaises(ValueError):
            gate.classify_mirror_run(run, jobs, SHA, RELEASE_ID)
        run, jobs = self.fixture("workflow_dispatch", "skipped")
        with self.assertRaises(ValueError):
            gate.classify_mirror_run(run, jobs, SHA, RELEASE_ID)
        run, jobs = self.fixture()
        with self.assertRaises(ValueError):
            gate.classify_mirror_run({**run, "head_repository": {"full_name": "fork/StudyApp"}}, jobs, SHA, RELEASE_ID)


if __name__ == "__main__":
    unittest.main()
