import { afterEach, describe, expect, it } from "vitest";
import { safeStorage } from "../storage";
import { installWindow, memoryStorage, removeWindow } from "./helpers";

afterEach(removeWindow);

describe("safeStorage", () => {
  it("round-trips values when storage works", () => {
    installWindow(memoryStorage());
    safeStorage.set("k", "v");
    expect(safeStorage.get("k")).toBe("v");
    safeStorage.remove("k");
    expect(safeStorage.get("k")).toBeNull();
  });

  it("degrades when accessing localStorage throws", () => {
    installWindow(() => {
      throw new DOMException("blocked", "SecurityError");
    });
    expect(safeStorage.get("k")).toBeNull();
    expect(() => safeStorage.set("k", "v")).not.toThrow();
    expect(() => safeStorage.remove("k")).not.toThrow();
  });

  it("degrades when every method throws (quota / private mode)", () => {
    const boom = () => {
      throw new Error("QuotaExceededError");
    };
    installWindow({ ...memoryStorage(), getItem: boom, setItem: boom, removeItem: boom });
    expect(safeStorage.get("k")).toBeNull();
    expect(() => safeStorage.set("k", "v")).not.toThrow();
    expect(() => safeStorage.remove("k")).not.toThrow();
  });

  it("returns null on the server (no window)", () => {
    removeWindow();
    expect(safeStorage.get("k")).toBeNull();
  });
});
