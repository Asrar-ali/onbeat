import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { PartnerShare, type PartnerShareRoom } from "./partner-share";

const off: PartnerShareRoom = { status: "off", message: null, code: null, link: null, start: vi.fn(async () => {}), stop: vi.fn(async () => {}) };
const live: PartnerShareRoom = { ...off, status: "live", code: "ABC234", link: "http://localhost:3000/p/ABC234?k=partner-key" };

describe("PartnerShare", () => {
  it("is a button that opens a sheet saying what is shared, with a button to start", async () => {
    const start = vi.fn(async () => {});
    render(<PartnerShare room={{ ...off, start }} offTheRecord={false} />);
    await userEvent.click(screen.getByRole("button", { name: "Share on their phone" }));
    const sheet = screen.getByRole("dialog", { name: "Share on their phone" });
    expect(within(sheet).getByText(/captions of what they say/i)).toBeInTheDocument();
    expect(within(sheet).getByText(/passed through OnBeat's server to their phone/i)).toBeInTheDocument();
    expect(within(sheet).getByText(/deleted when you stop sharing, or after 2 hours at most/i)).toBeInTheDocument();
    await userEvent.click(within(sheet).getByRole("button", { name: "Start sharing" }));
    expect(start).toHaveBeenCalledTimes(1);
  });

  it("shows the QR code (loaded only now), the link to copy and the room code while live", async () => {
    render(<PartnerShare room={live} offTheRecord={false} />);
    await userEvent.click(screen.getByRole("button", { name: "Sharing on their phone" }));
    const sheet = screen.getByRole("dialog", { name: "Share on their phone" });
    const qr = await within(sheet).findByRole("img", { name: /QR code/i });
    await waitFor(() => expect(qr.querySelector("path")?.getAttribute("d")?.length).toBeGreaterThan(100));
    expect(within(sheet).getByLabelText("Link for their phone")).toHaveValue("http://localhost:3000/p/ABC234?k=partner-key");
    expect(within(sheet).getByText("ABC234")).toBeInTheDocument();
    expect(within(sheet).getByText(/Sharing is on/i)).toBeInTheDocument();
  });

  it("the button says Sharing while live, and the sheet can stop it", async () => {
    const stop = vi.fn(async () => {});
    render(<PartnerShare room={{ ...live, stop }} offTheRecord={false} />);
    expect(screen.getByRole("button", { name: "Sharing on their phone" })).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Sharing on their phone" }));
    await userEvent.click(screen.getByRole("button", { name: "Stop sharing" }));
    expect(stop).toHaveBeenCalledTimes(1);
  });

  it("says it is paused while off the record, so nobody expects captions", async () => {
    render(<PartnerShare room={live} offTheRecord />);
    await userEvent.click(screen.getByRole("button", { name: "Sharing on their phone" }));
    expect(screen.getByText(/Paused. Off the record is on/i)).toBeInTheDocument();
    expect(screen.queryByText(/Sharing is on/i)).not.toBeInTheDocument();
  });

  it("shows a message that could not be sent, and what a stopped room said", async () => {
    render(<PartnerShare room={{ ...off, status: "error", message: "Couldn't start sharing. Check your connection and try again." }} offTheRecord={false} />);
    await userEvent.click(screen.getByRole("button", { name: "Share on their phone" }));
    expect(screen.getByRole("alert")).toHaveTextContent("Couldn't start sharing");
  });

  it("copies the link", async () => {
    const writeText = vi.fn(async () => {});
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    render(<PartnerShare room={live} offTheRecord={false} />);
    await userEvent.click(screen.getByRole("button", { name: "Sharing on their phone" }));
    await userEvent.click(screen.getByRole("button", { name: "Copy link" }));
    expect(writeText).toHaveBeenCalledWith("http://localhost:3000/p/ABC234?k=partner-key");
    expect(await screen.findByText("Link copied.")).toBeInTheDocument();
  });
});
