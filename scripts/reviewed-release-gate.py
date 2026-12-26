"""Fail-closed decisions for the reviewed Windows release pipeline.

The workflow supplies metadata from its own GitHub REST API and exact git
checkout. This script performs no network calls or repository mutations.
"""
import json
import re
import sys
from pathlib import Path

REPO = "mmark76/StudyApp"
SHA = re.compile(r"[0-9a-f]{40}")
VERSION = re.compile(r"(0|[1-9][0-9]{0,8})\.(0|[1-9][0-9]{0,8})\.(0|[1-9][0-9]{0,8})")


def require(ok, message):
    if not ok:
        raise ValueError(message)


def version_tuple(value):
    match = VERSION.fullmatch(value) if isinstance(value, str) else None
    require(match, "Invalid release version")
    return tuple(map(int, match.groups()))


def own_run(run, sha, run_id, workflow_path, events):
    require(SHA.fullmatch(sha), "Invalid reviewed SHA")
    require(isinstance(run, dict) and run.get("id") == run_id
            and run.get("head_sha") == sha and run.get("head_branch") == "main"
            and run.get("event") in events and run.get("status") == "completed"
            and run.get("conclusion") == "success" and run.get("path") == workflow_path
            and (run.get("repository") or {}).get("full_name") == REPO
            and (run.get("head_repository") or {}).get("full_name") == REPO,
            "The workflow is not a successful exact same-repository main run")


def auto_decision(source_sha, workflow_sha, current_sha, trigger_sha, trigger_id,
                  version, previous_version, trigger_run, prs, existing_tag, release_tags):
    own_run(trigger_run, trigger_sha, trigger_id, ".github/workflows/ci.yml", {"push"})
    require(trigger_run.get("name") == "CI", "Unexpected CI workflow name")
    require(all(SHA.fullmatch(sha) for sha in (source_sha, workflow_sha, current_sha)),
            "Invalid source/current SHA")
    if len({source_sha, workflow_sha, current_sha, trigger_sha}) != 1:
        return "skip"
    new, old = version_tuple(version), version_tuple(previous_version)
    if new <= old:
        return "skip"
    require(isinstance(prs, list), "Invalid associated pull requests")
    reviewed = any(isinstance(pr, dict) and pr.get("state") == "closed"
                   and isinstance(pr.get("merged_at"), str) and pr["merged_at"]
                   and pr.get("merge_commit_sha") == source_sha
                   and (pr.get("base") or {}).get("ref") == "main"
                   and (((pr.get("base") or {}).get("repo")) or {}).get("full_name") == REPO
                   and (((pr.get("head") or {}).get("repo")) or {}).get("full_name") == REPO
                   for pr in prs)
    if not reviewed:
        return "skip"
    if existing_tag or ("v" + version) in release_tags:
        return "skip"
    return "publish"


def normalized_jobs(jobs):
    """Recognize only the single pinned reusable caller prefix or legacy jobs."""
    require(isinstance(jobs, dict) and isinstance(jobs.get("jobs"), list)
            and jobs["jobs"], "Invalid workflow jobs")
    by_name = {}
    reusable = None
    for job in jobs["jobs"]:
        require(isinstance(job, dict) and isinstance(job.get("name"), str),
                "Invalid workflow job")
        raw = job["name"]
        prefixed = raw.startswith("pipeline / ")
        if reusable is None:
            reusable = prefixed
        require(prefixed == reusable, "Mixed legacy and reusable job names")
        name = raw[len("pipeline / "):] if prefixed else raw
        require(name and name not in by_name, "Invalid or duplicate workflow job")
        by_name[name] = job
    return by_name, reusable


def classify_release_run(run, jobs, sha, run_id):
    own_run(run, sha, run_id, ".github/workflows/release.yml", {"workflow_dispatch", "workflow_run"})
    require(run.get("name") == "Publish reviewed StudyApp release", "Unexpected private release workflow name")
    by_name, reusable = normalized_jobs(jobs)

    def successful(name):
        job = by_name.get(name, {})
        return job.get("status") == "completed" and job.get("conclusion") == "success"

    def step_success(job_name, step_name):
        return any(isinstance(step, dict) and step.get("name") == step_name
                   and step.get("status") == "completed" and step.get("conclusion") == "success"
                   for step in (by_name.get(job_name, {}).get("steps") or []))

    if run["event"] == "workflow_run":
        if all(by_name.get(name, {}).get("status") == "completed"
               and by_name.get(name, {}).get("conclusion") == "skipped"
               for name in ("package", "windows-installer", "publish")):
            # Rejected workflow-level events can skip the gate itself. No
            # release artifacts exist in either no-op case.
            require((successful("gate") and step_success("gate", "Decide whether reviewed version is eligible"))
                    or (by_name.get("gate", {}).get("status") == "completed"
                        and by_name.get("gate", {}).get("conclusion") == "skipped"),
                    "Unexpected eligibility gate result for a skipped release")
            return "skip"
        require(successful("gate") and step_success("gate", "Decide whether reviewed version is eligible"),
                "Automatic release lacks a successful eligibility gate")

    require(all(successful(name) for name in ("package", "windows-installer", "publish"))
            and step_success("package", "Verify reviewed main and unique version")
            and step_success("windows-installer", "Build and verify Windows setup using the exact reviewed release ZIP")
            and step_success("publish", "Verify all artifacts and publish reviewed release"),
            "No fully verified private Windows release")
    # Older immutable Windows-only releases are valid manual retries. New
    # releases must have all three successful native package jobs when present.
    portable_jobs = ("linux-package / Build and verify Linux portable runtime",
                     "macos-package / Verify native macOS package (arm64)",
                     "macos-package / Verify native macOS package (x64)")
    if reusable or any(name.startswith(("linux-package /", "macos-package /")) for name in by_name):
        require(all(successful(name) for name in portable_jobs), "Incomplete verified portable release jobs")
    return "publish"



def classify_mirror_run(run, jobs, sha, run_id):
    own_run(run, sha, run_id, ".github/workflows/publish-public-downloads.yml",
            {"workflow_dispatch", "workflow_run"})
    require(run.get("name") == "Publish public StudyApp downloads", "Unexpected public mirror workflow name")
    by_name, _ = normalized_jobs(jobs)
    require(set(by_name) == {"publish"}, "Missing, duplicate or unexpected public mirror publish job")
    job = by_name["publish"]
    require(job.get("status") == "completed", "Public mirror job did not complete")
    if run["event"] == "workflow_run" and job.get("conclusion") == "skipped":
        return "skip"
    require(job.get("conclusion") == "success", "Public mirror job did not succeed")
    steps = job.get("steps") or []
    resolve = [step for step in steps if isinstance(step, dict)
               and step.get("name") in {"Resolve the exact successful private Windows release", "Resolve the exact successful private runtime release"}]
    promote = [step for step in steps if isinstance(step, dict)
               and step.get("name") in {"Publish only Windows runtime assets to the empty distribution repository", "Publish only verified runtime assets to the empty distribution repository"}]
    require(len(resolve) == 1 and resolve[0].get("status") == "completed"
            and resolve[0].get("conclusion") == "success" and len(promote) == 1
            and promote[0].get("status") == "completed", "Public mirror promotion result is not verified")
    if run["event"] == "workflow_run" and promote[0].get("conclusion") == "skipped":
        return "skip"
    require(promote[0].get("conclusion") == "success", "Public mirror did not promote an actual release")
    return "publish"


def read_json(path):
    return json.loads(Path(path).read_text(encoding="utf-8"))


def main(args):
    if len(args) == 12 and args[0] == "auto":
        _, source, workflow, current, trigger, run_id, version, previous, run_file, pr_file, tag_file, releases_file = args
        result = auto_decision(source, workflow, current, trigger, int(run_id), version, previous,
                               read_json(run_file), read_json(pr_file), bool(Path(tag_file).read_text().strip()),
                               Path(releases_file).read_text().splitlines())
    elif len(args) == 5 and args[0] in {"mirror", "pages"}:
        command, run_file, jobs_file, sha, run_id = args
        classify = classify_release_run if command == "mirror" else classify_mirror_run
        result = classify(read_json(run_file), read_json(jobs_file), sha, int(run_id))
    else:
        raise ValueError("Invalid reviewed-release command")
    print(result)


if __name__ == "__main__":
    try:
        main(sys.argv[1:])
    except (ValueError, KeyError, TypeError, OSError) as exc:
        print("Release gate refused: " + str(exc), file=sys.stderr)
        sys.exit(1)
