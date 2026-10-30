import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PartnerView } from "./partner-view";

class FakeSource {
  static all: FakeSource[] = [];
  readyState = 0;
  onopen: (() => void) | null = null;
  onmessage: ((e: { data: string; lastEventId: string }) => void) | null = null;
  onerror: (() => void) | null = null;
  closed = false;
  constructor(public url: string) {
    FakeSource.all.push(this);
  }
  close() {
    this.closed = true;
    this.readyState = 2;
  }
  open() {
    this.readyState = 1;
    this.onopen?.();
  }
  emit(data: object, id = "1") {
    this.onmessage?.({ data: JSON.stringify(data), lastEventId: id });
  }
}
const source = () => FakeSource.all.at(-1)!;
const emit = (data: object, id?: string) => act(() => source().emit(data, id));

let fetchMock: ReturnType<typeof vi.fn>;

beforeEach(() => {
  FakeSource.all = [];
  fetchMock = vi.fn(async () => new Response(null, { status: 204 }));
  vi.stubGlobal("fetch", fetchMock);
  vi.stubGlobal("EventSource", FakeSource);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

function setup() {
  render(<PartnerView code="ABC234" partnerKey="the-key" />);
  act(() => source().open());
}

describe("PartnerView", () => {
  it("opens the stream for its room with its key", () => {
    setup();
    expect(source().url).toBe("/api/partner/ABC234?k=the-key");
  });

  it("gives tips for talking with them", () => {
    setup();
    const tips = screen.getByRole("region", { name: "Tips for talking with them" });
    expect(within(tips).getByText("Give them time. Ask one question at a time.")).toBeInTheDocument();
  });

  it("shows captions in large text, replacing them as they change, and clears them", () => {
    setup();
    emit({ t: "caption", text: "Where does it hurt", at: 1 });
    const captions = screen.getByRole("region", { name: "Captions" });
    const text = within(captions).getByText("Where does it hurt");
    expect(text.className).toContain("text-caption");
    emit({ t: "caption", text: "Where does it hurt?", at: 2 });
    expect(within(captions).queryByText("Where does it hurt")).not.toBeInTheDocument();
    expect(within(captions).getByText("Where does it hurt?")).toBeInTheDocument();
    emit({ t: "caption", at: 3 });
    expect(within(captions).queryByText("Where does it hurt?")).not.toBeInTheDocument();
    expect(within(captions).getByText(/appear here/i)).toBeInTheDocument();
  });

  it("lists the lines they speak, in order", () => {
    setup();
    emit({ t: "spoken", text: "My left knee.", at: 1 }, "1");
    emit({ t: "spoken", text: "Since Tuesday.", at: 2 }, "2");
    const replies = screen.getByRole("log", { name: "Their replies" });
    expect(within(replies).getAllByRole("listitem").map((li) => li.textContent)).toEqual(["My left knee.", "Since Tuesday."]);
  });

  it("shows that they are typing, for a few seconds, and not once their line arrives", () => {
    vi.useFakeTimers();
    setup();
    emit({ t: "typing", at: 1 });
    expect(screen.getByRole("status", { name: "Typing" })).toHaveTextContent("They are typing…");
    act(() => void vi.advanceTimersByTime(4100));
    expect(screen.getByRole("status", { name: "Typing" })).toBeEmptyDOMElement();
    emit({ t: "typing", at: 2 });
    emit({ t: "spoken", text: "Done.", at: 3 });
    expect(screen.getByRole("status", { name: "Typing" })).toBeEmptyDOMElement();
  });

  it("sends what is typed in the type it to me box, with the key, and says so", async () => {
    setup();
    await userEvent.type(screen.getByLabelText("Your message"), "Take a deep breath");
    await userEvent.click(screen.getByRole("button", { name: "Send" }));
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("/api/partner/ABC234?k=the-key");
    expect(init.method).toBe("POST");
    expect(JSON.parse(String(init.body))).toEqual({ text: "Take a deep breath" });
    expect(await screen.findByText("Sent.")).toBeInTheDocument();
    expect(screen.getByLabelText("Your message")).toHaveValue("");
  });

  it("does not send an empty message", async () => {
    setup();
    await userEvent.click(screen.getByRole("button", { name: "Send" }));
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("says when a message did not go", async () => {
    fetchMock.mockImplementationOnce(async () => new Response("{}", { status: 503 }));
    setup();
    await userEvent.type(screen.getByLabelText("Your message"), "Hello");
    await userEvent.click(screen.getByRole("button", { name: "Send" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Couldn't send");
    expect(screen.getByLabelText("Your message")).toHaveValue("Hello");
  });

  it("ending the room shows This conversation has ended, stops the stream and takes the box away", () => {
    setup();
    emit({ t: "spoken", text: "Goodbye.", at: 1 });
    emit({ t: "ended", at: 2 });
    expect(screen.getByRole("status", { name: "Connection" })).toHaveTextContent("This conversation has ended");
    expect(source().closed).toBe(true);
    expect(screen.queryByLabelText("Your message")).not.toBeInTheDocument();
    // What was said stays readable.
    expect(screen.getByText("Goodbye.")).toBeInTheDocument();
  });

  it("a send that finds the room ended shows it ended too", async () => {
    fetchMock.mockImplementationOnce(async () => Response.json({ error: "ended" }, { status: 410 }));
    setup();
    await userEvent.type(screen.getByLabelText("Your message"), "Hello");
    await userEvent.click(screen.getByRole("button", { name: "Send" }));
    expect(await screen.findByText("This conversation has ended")).toBeInTheDocument();
  });

  it("a stream the server refused: a wrong key says the link is not right, a missing room says it ended", async () => {
    setup();
    fetchMock.mockImplementationOnce(async () => Response.json({ error: "forbidden" }, { status: 403 }));
    source().readyState = 2;
    await act(async () => void source().onerror?.());
    expect(await screen.findByText(/This link isn't right/i)).toBeInTheDocument();

    FakeSource.all = [];
    document.body.innerHTML = "";
    setup();
    fetchMock.mockImplementationOnce(async () => Response.json({ error: "not_found" }, { status: 404 }));
    source().readyState = 2;
    await act(async () => void source().onerror?.());
    expect(await screen.findByText("This conversation has ended")).toBeInTheDocument();
  });

  it("says it is reconnecting only when the connection stays down", () => {
    vi.useFakeTimers();
    setup();
    source().readyState = 0;
    act(() => void source().onerror?.());
    expect(screen.getByRole("status", { name: "Connection" })).not.toHaveTextContent(/reconnecting/i);
    act(() => void vi.advanceTimersByTime(3100));
    expect(screen.getByRole("status", { name: "Connection" })).toHaveTextContent(/reconnecting/i);
    act(() => source().open());
    expect(screen.getByRole("status", { name: "Connection" })).not.toHaveTextContent(/reconnecting/i);
  });

  it("with no key in the link, says the link is not right and opens nothing", () => {
    render(<PartnerView code="ABC234" partnerKey="" />);
    expect(screen.getByText(/This link isn't right/i)).toBeInTheDocument();
    expect(FakeSource.all).toHaveLength(0);
  });
});
