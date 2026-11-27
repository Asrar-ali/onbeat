import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { PrivacySheet } from "./privacy-sheet";

const captions = () => screen.getByRole("checkbox", { name: "Clearer captions" });
const notes = () => screen.getByRole("checkbox", { name: "Suggest notes from my conversations" });

describe("PrivacySheet", () => {
  it("shows nothing until it is opened", () => {
    render(<PrivacySheet open={false} cloudCaptions={false} learning={false} onConfirm={vi.fn()} onClose={vi.fn()} />);
    expect(screen.queryByRole("checkbox")).toBeNull();
  });

  it("explains what leaves the device and offers both choices, off for someone who has not chosen", () => {
    render(<PrivacySheet open cloudCaptions={false} learning={false} onConfirm={vi.fn()} onClose={vi.fn()} />);
    expect(screen.getByRole("dialog", { name: "Before you listen" })).toBeInTheDocument();
    expect(screen.getByText(/Captions are made on this device/)).toBeInTheDocument();
    expect(captions()).not.toBeChecked();
    expect(notes()).not.toBeChecked();
    expect(captions()).toHaveAccessibleDescription(/a caption service/);
    expect(notes()).toHaveAccessibleDescription(/AI service/);
    expect(screen.getByText(/What leaves this device/)).toBeInTheDocument();
  });

  it("says whether the voice leaves the device, by where it is made", () => {
    const { rerender } = render(<PrivacySheet open cloudCaptions={false} learning={false} onConfirm={vi.fn()} onClose={vi.fn()} />);
    expect(screen.getByText(/Your voice also goes through OnBeat's server/)).toBeInTheDocument();
    rerender(<PrivacySheet open voiceEngine="device" cloudCaptions={false} learning={false} onConfirm={vi.fn()} onClose={vi.fn()} />);
    expect(screen.queryByText(/goes through OnBeat's server/)).toBeNull();
    expect(screen.getByText(/Your voice is made by this device, so nothing is sent for it/)).toBeInTheDocument();
    rerender(<PrivacySheet open voiceEngine="on-device-ai" cloudCaptions={false} learning={false} onConfirm={vi.fn()} onClose={vi.fn()} />);
    expect(screen.getByText(/Your voice is made on this device, so nothing is sent for it/)).toBeInTheDocument();
  });

  it("starts with both ticked on a trial deployment, and either can still be unticked", async () => {
    vi.stubEnv("NEXT_PUBLIC_TRIAL_DEFAULTS", "1");
    try {
      const onConfirm = vi.fn();
      render(<PrivacySheet open cloudCaptions={false} learning={false} onConfirm={onConfirm} onClose={vi.fn()} />);
      expect(captions()).toBeChecked();
      expect(notes()).toBeChecked();
      await userEvent.click(notes());
      expect(notes()).not.toBeChecked();
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it("preselects the choices already saved", () => {
    render(<PrivacySheet open cloudCaptions learning={false} onConfirm={vi.fn()} onClose={vi.fn()} />);
    expect(captions()).toBeChecked();
    expect(notes()).not.toBeChecked();
  });

  it("changes nothing until Save and listen, then gives both choices", async () => {
    const onConfirm = vi.fn();
    render(<PrivacySheet open cloudCaptions={false} learning onConfirm={onConfirm} onClose={vi.fn()} />);
    await userEvent.click(captions());
    await userEvent.click(notes());
    expect(onConfirm).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole("button", { name: "Save and listen" }));
    expect(onConfirm).toHaveBeenCalledExactlyOnceWith({ cloudCaptions: true, learning: false });
  });

  it("confirms the choices as they were when nothing is touched", async () => {
    const onConfirm = vi.fn();
    render(<PrivacySheet open cloudCaptions learning onConfirm={onConfirm} onClose={vi.fn()} />);
    await userEvent.click(screen.getByRole("button", { name: "Save and listen" }));
    expect(onConfirm).toHaveBeenCalledExactlyOnceWith({ cloudCaptions: true, learning: true });
  });

  it("keeps Save and listen in a pinned footer, with a way to listen without either choice", async () => {
    const onConfirm = vi.fn();
    render(<PrivacySheet open cloudCaptions learning onConfirm={onConfirm} onClose={vi.fn()} />);
    const save = screen.getByRole("button", { name: "Save and listen" });
    expect(save.parentElement).toHaveClass("sticky", "bottom-0");
    await userEvent.click(screen.getByRole("button", { name: "Listen without these" }));
    expect(onConfirm).toHaveBeenCalledExactlyOnceWith({ cloudCaptions: false, learning: false });
  });

  it("is short at first and keeps the full sentences under More detail", () => {
    render(<PrivacySheet open cloudCaptions={false} learning={false} onConfirm={vi.fn()} onClose={vi.fn()} />);
    const detail = screen.getByText("More detail").closest("details")!;
    expect(detail).not.toHaveAttribute("open");
    expect(detail).toHaveTextContent(/OnBeat doesn't store it/);
    expect(screen.getByText(/The X closes this without listening/)).toBeInTheDocument();
  });

  it("closes without confirming, and forgets what was ticked", async () => {
    const onConfirm = vi.fn();
    const onClose = vi.fn();
    const { rerender } = render(<PrivacySheet open cloudCaptions={false} learning={false} onConfirm={onConfirm} onClose={onClose} />);
    await userEvent.click(captions());
    await userEvent.click(screen.getByRole("button", { name: "Close privacy choices" }));
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(onConfirm).not.toHaveBeenCalled();
    rerender(<PrivacySheet open={false} cloudCaptions={false} learning={false} onConfirm={onConfirm} onClose={onClose} />);
    rerender(<PrivacySheet open cloudCaptions={false} learning={false} onConfirm={onConfirm} onClose={onClose} />);
    expect(captions()).not.toBeChecked();
  });
});
