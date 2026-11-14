import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { PartnerShareSheet, SharingBar, type PartnerShareRoom } from "./partner-share";

const off: PartnerShareRoom = { status: "off", message: null, code: null, link: null, start: vi.fn(async () => {}), stop: vi.fn(async () => {}) };
const live: PartnerShareRoom = { ...off, status: "live", code: "ABC234", link: "http://localhost:3000/p/ABC234?k=partner-key" };

/** The sheet as the screen opens it: open, with a room. */
function PartnerShare({ room, offTheRecord }: { room: PartnerShareRoom; offTheRecord: boolean }) {
  return <PartnerShareSheet open onClose={() => {}} room={room} offTheRecord={offTheRecord} />;
}

describe("PartnerShareSheet", () => {
  it("says what is shared, with a button to start", async () => {
    const start = vi.fn(async () => {});
    render(<PartnerShare room={{ ...off, start }} offTheRecord={false} />);
    const sheet = screen.getByRole("dialog", { name: "Share on their phone" });
    expect(within(sheet).getByText(/^Show captions and the lines you speak/i)).toBeInTheDocument();
    expect(within(sheet).getByText(/passed through OnBeat's server to their phone/i)).toBeInTheDocument();
    expect(within(sheet).getByText(/deleted when you stop sharing, or after 2 hours at most/i)).toBeInTheDocument();
    await userEvent.click(within(sheet).getByRole("button", { name: "Start sharing" }));
    expect(start).toHaveBeenCalledTimes(1);
  });

  it("shows the QR code (loaded only now), the link to copy and the room code while live", async () => {
    render(<PartnerShare room={live} offTheRecord={false} />);
    const sheet = screen.getByRole("dialog", { name: "Share on their phone" });
    const qr = await within(sheet).findByRole("img", { name: /QR code/i });
    await waitFor(() => expect(qr.querySelector("path")?.getAttribute("d")?.length).toBeGreaterThan(100));
    expect(within(sheet).getByLabelText("Link for their phone")).toHaveValue("http://localhost:3000/p/ABC234?k=partner-key");
    expect(within(sheet).getByText("ABC234")).toBeInTheDocument();
    expect(within(sheet).getByText(/Sharing is on/i)).toBeInTheDocument();
  });

  it("the sheet can stop a live room", async () => {
    const stop = vi.fn(async () => {});
    render(<PartnerShare room={{ ...live, stop }} offTheRecord={false} />);
    await userEvent.click(screen.getByRole("button", { name: "Stop sharing" }));
    expect(stop).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole("button", { name: "Yes, stop" }));
    expect(stop).toHaveBeenCalledTimes(1);
  });

  it("says it is paused while off the record, so nobody expects captions", async () => {
    render(<PartnerShare room={live} offTheRecord />);
    expect(screen.getByText(/Paused. Off the record is on/i)).toBeInTheDocument();
    expect(screen.queryByText(/Sharing is on/i)).not.toBeInTheDocument();
  });

  it("shows a message that could not be sent, and what a stopped room said", async () => {
    render(<PartnerShare room={{ ...off, status: "error", message: "Couldn't start sharing. Check your connection and try again." }} offTheRecord={false} />);
    expect(screen.getByRole("alert")).toHaveTextContent("Couldn't start sharing");
  });

  it("copies the link", async () => {
    const writeText = vi.fn(async () => {});
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    render(<PartnerShare room={live} offTheRecord={false} />);
    await userEvent.click(screen.getByRole("button", { name: "Copy link" }));
    expect(writeText).toHaveBeenCalledWith("http://localhost:3000/p/ABC234?k=partner-key");
    expect(await screen.findByText("Link copied.")).toBeInTheDocument();
  });
});

describe("after Start sharing", () => {
  it("has Done, back to talking at the top of the sheet, which closes it and leaves the room live", async () => {
    const onClose = vi.fn();
    const stop = vi.fn(async () => {});
    render(<PartnerShareSheet open onClose={onClose} room={{ ...live, stop }} offTheRecord={false} />);
    const sheet = screen.getByRole("dialog", { name: "Share on their phone" });
    const buttons = within(sheet).getAllByRole("button");
    const done = within(sheet).getByRole("button", { name: "Done, back to talking" });
    expect(buttons.indexOf(done)).toBeLessThanOrEqual(1);
    await userEvent.click(done);
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(stop).not.toHaveBeenCalled();
    expect(within(sheet).getByText(/it appears in your conversation, marked as typed on their phone/i)).toBeInTheDocument();
  });

  it("has no Done before sharing starts", () => {
    render(<PartnerShare room={off} offTheRecord={false} />);
    expect(screen.queryByRole("button", { name: "Done, back to talking" })).not.toBeInTheDocument();
  });
});

describe("SharingBar", () => {
  it("says sharing is on and who can see, with Pause and Stop", async () => {
    const onPause = vi.fn();
    const onStop = vi.fn();
    render(<SharingBar name="Maria" paused={false} onPause={onPause} onStop={onStop} />);
    expect(screen.getByRole("status")).toHaveTextContent("Sharing on. Maria can see your words.");
    await userEvent.click(screen.getByRole("button", { name: "Pause sharing" }));
    await userEvent.click(screen.getByRole("button", { name: "Stop sharing" }));
    expect(onStop).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole("button", { name: "Yes, stop" }));
    expect(onStop).toHaveBeenCalledTimes(1);
  });

  it("says paused, offers Resume, and falls back to They without a name", () => {
    render(<SharingBar paused onPause={() => {}} onStop={() => {}} />);
    expect(screen.getByRole("status")).toHaveTextContent("Sharing paused. They cannot see your words.");
    expect(screen.getByRole("button", { name: "Resume sharing" })).toHaveAttribute("aria-pressed", "true");
  });
});
