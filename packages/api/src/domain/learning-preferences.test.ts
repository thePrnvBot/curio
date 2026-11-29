import { describe, expect, it } from "vitest";

import { COURSE_LESSON_KINDS } from "./course";
import {
  DEFAULT_MODULE_KINDS,
  hasRestrictedModuleKinds,
  normalizeModuleKinds,
  sameModuleKinds,
  withModuleKindToggled,
} from "./learning-preferences";

describe("normalizeModuleKinds", () => {
  it("defaults to every kind when nothing usable is stored", () => {
    expect(normalizeModuleKinds(undefined)).toEqual([...COURSE_LESSON_KINDS]);
    expect(normalizeModuleKinds(null)).toEqual([...COURSE_LESSON_KINDS]);
    expect(normalizeModuleKinds([])).toEqual([...COURSE_LESSON_KINDS]);
    expect(normalizeModuleKinds(["unknown-kind"])).toEqual([
      ...COURSE_LESSON_KINDS,
    ]);
    expect(normalizeModuleKinds("video")).toEqual([...COURSE_LESSON_KINDS]);
  });

  it("drops unknown values and duplicates in the product order", () => {
    expect(normalizeModuleKinds(["recap", "video", "recap", "bogus"])).toEqual([
      "video",
      "recap",
    ]);
  });

  it("keeps the defaults aligned with the product kinds", () => {
    expect(DEFAULT_MODULE_KINDS).toEqual(COURSE_LESSON_KINDS);
  });
});

describe("withModuleKindToggled", () => {
  it("removes an enabled kind", () => {
    expect(withModuleKindToggled(["video", "recap"], "video")).toEqual([
      "recap",
    ]);
  });

  it("adds a disabled kind in the product order", () => {
    expect(withModuleKindToggled(["cards"], "video")).toEqual([
      "video",
      "cards",
    ]);
  });

  it("refuses to disable the last remaining kind", () => {
    expect(withModuleKindToggled(["recap"], "recap")).toEqual(["recap"]);
  });

  it("starts from the defaults when the selection is empty", () => {
    expect(withModuleKindToggled([], "animation")).toEqual([
      "video",
      "cards",
      "recap",
      "guided-explanation",
    ]);
  });
});

describe("sameModuleKinds", () => {
  it("ignores order and duplicates", () => {
    expect(
      sameModuleKinds(["recap", "video"], ["video", "recap", "video"])
    ).toBe(true);
  });

  it("treats an empty list as the defaults", () => {
    expect(sameModuleKinds([], DEFAULT_MODULE_KINDS)).toBe(true);
  });

  it("detects a narrowed selection", () => {
    expect(sameModuleKinds(["cards"], DEFAULT_MODULE_KINDS)).toBe(false);
  });
});

describe("hasRestrictedModuleKinds", () => {
  it("is false for the full set and true for a subset", () => {
    expect(hasRestrictedModuleKinds(COURSE_LESSON_KINDS)).toBe(false);
    expect(hasRestrictedModuleKinds([])).toBe(false);
    expect(hasRestrictedModuleKinds(["cards"])).toBe(true);
  });
});
