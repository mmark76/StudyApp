import type { FsrsMemory } from "../types/models";

/** Strict, version-aware validation shared by both backup formats and scheduler. */
export function isFsrsMemory(value: unknown): value is FsrsMemory {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const v = value as Record<string, unknown>;
  return Object.keys(v).length === 5 &&
    v.version === 1 &&
    typeof v.stability === "number" && Number.isFinite(v.stability) &&
    v.stability >= 0.001 && v.stability <= 36500 &&
    typeof v.difficulty === "number" && Number.isFinite(v.difficulty) &&
    v.difficulty >= 1 && v.difficulty <= 10 &&
    (v.state === 1 || v.state === 2 || v.state === 3) &&
    v.learningSteps === 0;
}
