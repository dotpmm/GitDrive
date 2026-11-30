import { beforeEach, describe, expect, it } from "vitest";

import { DEFAULT_PREFERENCES, isUsernameFormatValid, loadPreferences } from "@/components/gitdrive-preferences";
import { applyVisibleOrder, folderCapacity, rangeSelection, reorderItems } from "@/components/gitdrive-order";
import { THEME_INIT_SCRIPT } from "@/components/theme-init";

describe("GitDrive preferences", () => {
  beforeEach(() => localStorage.clear());

  it("falls back to defaults when nothing is saved yet", () => {
    expect(loadPreferences()).toEqual(DEFAULT_PREFERENCES);
  });

  it("keeps the username and discards legacy email data", () => {
    localStorage.setItem("gitdrive-preferences", JSON.stringify({ username: "dotpmm", email: "dotpmm@gmail.com" }));
    const saved = loadPreferences();
    expect(saved.username).toBe("dotpmm");
    expect(saved).not.toHaveProperty("email");
  });

  it("defaults the display name to the username", () => {
    localStorage.setItem("gitdrive-preferences", JSON.stringify({ username: "river" }));
    expect(loadPreferences().displayName).toBe("river");
    localStorage.setItem("gitdrive-preferences", JSON.stringify({ username: "river", displayName: "River Chen" }));
    expect(loadPreferences().displayName).toBe("River Chen");
  });

  it("matches the backend username rule", () => {
    expect(isUsernameFormatValid("river")).toBe(true);
    expect(isUsernameFormatValid("river_2")).toBe(true);
    expect(isUsernameFormatValid("ab")).toBe(false);
    expect(isUsernameFormatValid("river chen")).toBe(false);
    expect(isUsernameFormatValid("river.chen")).toBe(false);
  });
});

describe("GitDrive file types", () => {
  it("treats zip uploads as archives so they can be extracted", async () => {
    const { kindOfName } = await import("@/components/gitdrive");
    expect(kindOfName("photos.zip")).toBe("archive");
  });
  it("gives Word and PowerPoint files their own type cards", async () => {
    const { kindOfName } = await import("@/components/gitdrive");
    expect(kindOfName("report.docx")).toBe("doc");
    expect(kindOfName("deck.pptx")).toBe("slide");
  });
  it("prefers the MIME type for media and images", async () => {
    const { kindOfName } = await import("@/components/gitdrive");
    expect(kindOfName("clip.bin", "video/mp4")).toBe("media");
    expect(kindOfName("scan.bin", "image/png")).toBe("image");
  });
});

describe("GitDrive folder moves", () => {
  it("does nothing when a file is dropped into its current folder", async () => {
    const { canMoveFileBetween } = await import("@/components/gitdrive");
    expect(canMoveFileBetween("f-docs", "f-docs")).toBe(false);
    expect(canMoveFileBetween(null, "f-docs")).toBe(true);
  });

  it("rejects same-parent and circular folder moves", async () => {
    const { canMoveFolderTo } = await import("@/components/gitdrive");
    const folders = [
      { id: "parent", name: "Parent", color: "#000", parent: null, visibility: "private" as const, when: 0 },
      { id: "child", name: "Child", color: "#000", parent: "parent", visibility: "private" as const, when: 0 },
    ];
    expect(canMoveFolderTo("child", "parent", folders)).toBe(false);
    expect(canMoveFolderTo("parent", "child", folders)).toBe(false);
    expect(canMoveFolderTo("child", null, folders)).toBe(true);
  });
});

describe("GitDrive layout and folder colors", () => {
  it("uses compact folders only when a measured row is full", async () => {
    const { areFoldersCompact } = await import("@/components/gitdrive");
    expect(areFoldersCompact(6)).toBe(false);
    expect(areFoldersCompact(7)).toBe(true);
    expect(areFoldersCompact(4, folderCapacity(760))).toBe(false);
    expect(areFoldersCompact(5, folderCapacity(760))).toBe(true);
    expect(areFoldersCompact(2, folderCapacity(360))).toBe(false);
    expect(areFoldersCompact(3, folderCapacity(360))).toBe(true);
  });

  it("chooses a palette color for each imported folder", async () => {
    const { FOLDER_COLORS, randomFolderColor } = await import("@/components/gitdrive");
    expect(randomFolderColor(0)).toBe(FOLDER_COLORS[0].value);
    expect(randomFolderColor(0.999)).toBe(FOLDER_COLORS[FOLDER_COLORS.length - 1]?.value);
    expect(FOLDER_COLORS.map((color) => color.value)).toContain(randomFolderColor(0.42));
  });
});

describe("GitDrive selection and order", () => {
  it("selects an inclusive Shift range across files and folders in visible order", () => {
    expect(rangeSelection(["folder-a", "folder-b", "image", "pdf"], "folder-b", "pdf")).toEqual(["folder-b", "image", "pdf"]);
    expect(rangeSelection(["a", "b", "c"], "c", "a")).toEqual(["a", "b", "c"]);
  });
  it("reorders items left to right without losing siblings", () => {
    expect(reorderItems([{ id: "a" }, { id: "b" }, { id: "c" }], "c", "a").map((item) => item.id)).toEqual(["c", "a", "b"]);
  });
  it("moves a dragged card into the target's slot in either direction", () => {
    expect(reorderItems([{ id: "a" }, { id: "b" }, { id: "c" }], "a", "b").map((item) => item.id)).toEqual(["b", "a", "c"]);
    expect(reorderItems([{ id: "a" }, { id: "b" }, { id: "c" }], "c", "b").map((item) => item.id)).toEqual(["a", "c", "b"]);
    expect(reorderItems([{ id: "a" }, { id: "b" }, { id: "c" }], "a", "c").map((item) => item.id)).toEqual(["b", "c", "a"]);
  });
  it("rebuilds a sorted full list from the visible order without moving hidden items", () => {
    const full = [{ id: "c" }, { id: "b" }, { id: "a" }];
    const visible = [full[2]!, full[1]!, full[0]!]; // displayed a, b, c
    const next = applyVisibleOrder(full, [visible[1]!, visible[0]!, visible[2]!]); // desired b, a, c
    expect(next.map((item) => item.id)).toEqual(["b", "a", "c"]);
  });
});

describe("GitDrive theme bootstrap", () => {
  beforeEach(() => localStorage.clear());
  it("restores AMOLED and migrates the removed System mode to Dark", () => {
    localStorage.setItem("gitdrive-theme", JSON.stringify({ palette: "citrus", mode: "amoled" }));
    window.eval(THEME_INIT_SCRIPT);
    expect(document.documentElement.dataset["mode"]).toBe("amoled");
    expect(document.documentElement.classList.contains("dark")).toBe(true);
    expect(document.documentElement.dataset["palette"]).toBe("citrus");
    localStorage.setItem("gitdrive-theme", JSON.stringify({ mode: "system" }));
    window.eval(THEME_INIT_SCRIPT);
    expect(document.documentElement.dataset["mode"]).toBe("");
    expect(document.documentElement.classList.contains("dark")).toBe(true);
  });
});
