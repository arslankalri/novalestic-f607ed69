import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NecklaceTryOn } from "./NecklaceTryOn";
import { inspectNecklaceImage } from "./necklacePreview";

vi.mock("./necklacePreview", async (importOriginal) => ({
  ...await importOriginal<typeof import("./necklacePreview")>(),
  inspectNecklaceImage: vi.fn(),
}));
vi.mock("./TrackedNecklaceOverlay", () => ({ TrackedNecklaceOverlay: () => null }));

describe("necklace preview privacy and selected images", () => {
  const getUserMedia = vi.fn();
  const stop = vi.fn();
  const stream = { getTracks: () => [{ stop }] } as unknown as MediaStream;
  const props = { productName: "Selected necklace", productImageUrl: "selected-photo.jpg", open: true, onClose: vi.fn() };

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(inspectNecklaceImage).mockResolvedValue("photo");
    Object.defineProperty(navigator, "mediaDevices", { configurable: true, value: { getUserMedia } });
    vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue();
  });

  afterEach(() => { cleanup(); vi.restoreAllMocks(); });

  it("prepares the selected image without requesting the camera on opening", async () => {
    render(<NecklaceTryOn {...props} />);
    await waitFor(() => expect(inspectNecklaceImage).toHaveBeenCalledWith("selected-photo.jpg"));
    expect(getUserMedia).not.toHaveBeenCalled();
  });

  it("falls back to that product's photo when its cutout fails to load", async () => {
    vi.mocked(inspectNecklaceImage).mockRejectedValueOnce(new Error("Unavailable")).mockResolvedValueOnce("photo");
    render(<NecklaceTryOn {...props} tryOnImageUrl="selected-cutout.png" />);
    await waitFor(() => expect(inspectNecklaceImage).toHaveBeenCalledTimes(2));
    expect(vi.mocked(inspectNecklaceImage).mock.calls.map(([url]) => url)).toEqual(["selected-cutout.png", "selected-photo.jpg"]);
  });

  it("requests video only and stops every track when the dialog closes", async () => {
    getUserMedia.mockResolvedValue(stream);
    const view = render(<NecklaceTryOn {...props} />);
    fireEvent.click(screen.getByRole("button", { name: "Start camera" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Stop camera" })).toBeEnabled());
    expect(getUserMedia).toHaveBeenCalledWith({
      audio: false,
      video: { facingMode: "user", width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30, max: 30 } },
    });
    view.rerender(<NecklaceTryOn {...props} open={false} />);
    expect(stop).toHaveBeenCalledOnce();
  });

  it("stops a stream whose permission resolves after closing", async () => {
    let resolveStream: ((stream: MediaStream) => void) | undefined;
    getUserMedia.mockImplementation(() => new Promise<MediaStream>((resolve) => { resolveStream = resolve; }));
    const view = render(<NecklaceTryOn {...props} />);
    fireEvent.click(screen.getByRole("button", { name: "Start camera" }));
    view.rerender(<NecklaceTryOn {...props} open={false} />);
    await act(async () => { resolveStream?.(stream); });
    expect(stop).toHaveBeenCalledOnce();
  });
});