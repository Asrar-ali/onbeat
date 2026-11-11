import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AccessGate } from "./access-gate";

const reload = vi.fn();
const realFetch = globalThis.fetch;

beforeEach(() => {
  document.cookie = "onbeat_gate=; Max-Age=0; Path=/";
  vi.stubGlobal("location", { ...window.location, reload });
  reload.mockClear();
});
afterEach(() => {
  document.cookie = "onbeat_gate=; Max-Age=0; Path=/";
  globalThis.fetch = realFetch;
  vi.unstubAllGlobals();
});

const showGate = () => (document.cookie = "onbeat_gate=1; Path=/");
const reply = (status: number, body: unknown) => vi.fn(async () => Response.json(body, { status }));

describe("AccessGate", () => {
  it("shows the app and no card when no code is asked for", () => {
    render(<AccessGate><p>The app</p></AccessGate>);
    expect(screen.getByText("The app")).toBeVisible();
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("shows a labelled card, with Emergency still reachable, and keeps the app out of reach", async () => {
    showGate();
    render(<AccessGate><button>Behind</button></AccessGate>);
    const dialog = await screen.findByRole("dialog", { name: "Enter your access code" });
    const input = screen.getByLabelText("Access code");
    expect(dialog).toContainElement(input);
    await waitFor(() => expect(input).toHaveFocus());
    expect(screen.getByRole("button", { name: "Continue" })).toBeInTheDocument();
    // Emergency needs no sign-in: the call link is on the card.
    expect(screen.getByRole("link", { name: /^Call / })).toBeInTheDocument();
    expect(screen.getByText("Behind").closest("[inert]")).not.toBeNull();
  });

  it("says so when the code is wrong, keeps the card, and keeps what was typed", async () => {
    showGate();
    globalThis.fetch = reply(401, { error: "wrong_code" }) as unknown as typeof fetch;
    render(<AccessGate><p>The app</p></AccessGate>);
    await userEvent.type(await screen.findByLabelText("Access code"), "nope{Enter}");
    expect(await screen.findByRole("alert")).toHaveTextContent("That code did not work");
    expect(screen.getByLabelText("Access code")).toHaveValue("nope");
    expect(screen.getByLabelText("Access code")).toHaveAccessibleDescription(/That code did not work/);
    expect(reload).not.toHaveBeenCalled();
  });

  it("says to wait after too many tries, and when it cannot reach the server", async () => {
    showGate();
    globalThis.fetch = reply(429, { error: "rate_limited" }) as unknown as typeof fetch;
    render(<AccessGate><p>The app</p></AccessGate>);
    await userEvent.type(await screen.findByLabelText("Access code"), "x");
    await userEvent.click(screen.getByRole("button", { name: "Continue" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Too many tries");
    globalThis.fetch = vi.fn(async () => {
      throw new TypeError("offline");
    }) as unknown as typeof fetch;
    await userEvent.click(screen.getByRole("button", { name: "Continue" }));
    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent("Could not reach OnBeat"));
  });

  it("posts only the code to /api/access and reloads when it is accepted", async () => {
    showGate();
    const fetchMock = reply(200, { ok: true });
    globalThis.fetch = fetchMock as unknown as typeof fetch;
    render(<AccessGate><p>The app</p></AccessGate>);
    await userEvent.type(await screen.findByLabelText("Access code"), "Blue-Heron-42{Enter}");
    await waitFor(() => expect(reload).toHaveBeenCalled());
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("/api/access");
    expect(init.method).toBe("POST");
    expect(JSON.parse(String(init.body))).toEqual({ code: "Blue-Heron-42" });
  });

  it("does not ask for a blank code", async () => {
    showGate();
    const fetchMock = reply(200, { ok: true });
    globalThis.fetch = fetchMock as unknown as typeof fetch;
    render(<AccessGate><p>The app</p></AccessGate>);
    await userEvent.click(await screen.findByRole("button", { name: "Continue" }));
    expect(fetchMock).not.toHaveBeenCalled();
    expect(await screen.findByRole("alert")).toHaveTextContent("Type the access code");
  });

  it("shows the card when an API call answers 401 access_code (a code that changed, an old session)", async () => {
    globalThis.fetch = reply(401, { error: "access_code" }) as unknown as typeof fetch;
    render(<AccessGate><p>The app</p></AccessGate>);
    expect(screen.queryByRole("dialog")).toBeNull();
    await fetch("/api/suggest", { method: "POST" });
    expect(await screen.findByRole("dialog", { name: "Enter your access code" })).toBeInTheDocument();
  });

  it("leaves other 401s and other addresses alone", async () => {
    globalThis.fetch = reply(401, { error: "access_code" }) as unknown as typeof fetch;
    render(<AccessGate><p>The app</p></AccessGate>);
    await fetch("https://example.org/api/x");
    await fetch("/not-api");
    globalThis.fetch = reply(401, { error: "session" }) as unknown as typeof fetch;
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});
