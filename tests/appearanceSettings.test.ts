import { describe, expect, it } from "vitest";
import {
  defaultAppearanceSettings,
  parseAppearanceSettings,
} from "../src/features/appearance/appearanceSettings";

describe("parseAppearanceSettings", () => {
  it("returns the approved defaults for non-object values", () => {
    expect(parseAppearanceSettings(null)).toEqual(defaultAppearanceSettings);
    expect(parseAppearanceSettings("blue")).toEqual(defaultAppearanceSettings);
    expect(defaultAppearanceSettings).toMatchObject({
      colorScheme: "blue",
      backgroundTone: "sky",
      fontChoice: "mono",
      textSize: "extra-large",
      uiDensity: "spacious",
    });
  });

  it("uses Paper white in Dark and preserves an explicit background across themes", () => {
    expect(parseAppearanceSettings({}, "dark").backgroundTone).toBe("paper");
    expect(parseAppearanceSettings({ backgroundTone: "sand" }, "dark").backgroundTone).toBe("sand");
    expect(parseAppearanceSettings({ backgroundTone: "sand" }, "light").backgroundTone).toBe("sand");
  });

  it("keeps a saved option when other fields are absent", () => {
    expect(parseAppearanceSettings({ fontChoice: "system" })).toEqual({
      ...defaultAppearanceSettings,
      fontChoice: "system",
    });
  });

  it("keeps supported appearance options", () => {
    expect(parseAppearanceSettings({
      colorScheme: "purple",
      backgroundTone: "sand",
      fontChoice: "serif",
      textSize: "large",
      uiDensity: "spacious",
    })).toEqual({
      colorScheme: "purple",
      backgroundTone: "sand",
      fontChoice: "serif",
      textSize: "large",
      uiDensity: "spacious",
    });
  });

  it("falls back per field for unsupported options", () => {
    expect(parseAppearanceSettings({
      colorScheme: "neon",
      backgroundTone: "blacklight",
      fontChoice: "mono",
      textSize: "tiny",
      uiDensity: "comfortable",
    })).toEqual({
      ...defaultAppearanceSettings,
      fontChoice: "mono",
      uiDensity: "comfortable",
    });
  });
});
