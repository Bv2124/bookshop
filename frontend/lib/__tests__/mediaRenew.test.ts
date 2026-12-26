import { describe, expect, it, vi } from "vitest";
import { swapSource } from "../mediaRenew";

function fakeMedia(src: string, paused: boolean) {
  const target = new EventTarget();
  const el = Object.assign(target, {
    src,
    currentTime: 421,
    playbackRate: 1.5,
    paused,
    play: vi.fn(() => Promise.resolve()),
    getAttribute: () => el.src,
  });
  return el;
}

/** What a real element does when its source changes. */
function load(el: ReturnType<typeof fakeMedia>) {
  el.currentTime = 0;
  el.playbackRate = 1;
  el.dispatchEvent(new Event("loadedmetadata"));
}

describe("swapSource", () => {
  it("keeps position, speed and playback across the new URL", () => {
    const el = fakeMedia("/a?ticket=old", false);
    expect(swapSource(el as unknown as HTMLMediaElement, "/a?ticket=new")).toBe(true);
    load(el);
    expect(el.src).toBe("/a?ticket=new");
    expect(el.currentTime).toBe(421);
    expect(el.playbackRate).toBe(1.5);
    expect(el.play).toHaveBeenCalledOnce();
  });

  it("stays paused if it was paused", () => {
    const el = fakeMedia("/a?ticket=old", true);
    swapSource(el as unknown as HTMLMediaElement, "/a?ticket=new");
    load(el);
    expect(el.play).not.toHaveBeenCalled();
  });

  it("refuses the URL already in use, so a broken file cannot loop", () => {
    const el = fakeMedia("/a?ticket=same", false);
    expect(swapSource(el as unknown as HTMLMediaElement, "/a?ticket=same")).toBe(false);
  });

  it("reloads the same URL once when the stream broke off, then gives up", () => {
    const el = Object.assign(fakeMedia("/a?ticket=same", false), { error: { code: 3 } });
    const media = el as unknown as HTMLMediaElement;
    expect(swapSource(media, "/a?ticket=same")).toBe(true);
    load(el);
    expect(el.currentTime).toBe(421);
    expect(swapSource(media, "/a?ticket=same")).toBe(false);
    el.currentTime = 500; // played on, then the stream broke off again
    expect(swapSource(media, "/a?ticket=same")).toBe(true);
  });

  it("does not reload the same URL for an unsupported file", () => {
    const el = Object.assign(fakeMedia("/a?ticket=same", false), { error: { code: 4 } });
    expect(swapSource(el as unknown as HTMLMediaElement, "/a?ticket=same")).toBe(false);
  });
});
