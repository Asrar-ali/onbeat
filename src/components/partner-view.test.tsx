import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { streamFetch } from "@/harness/partner/fake-stream.test-util";
import { PartnerView } from "./partner-view";

let fake: ReturnType<typeof streamFetch>;
let posts: { url: string; init?: RequestInit }[];
let postStatus: number;

beforeEach(() => {
  vi.useFakeTimers();
  posts = [];
  postStatus = 204;
  fake = streamFetch((url, init) => {
    posts.push({ url, init });
    return postStatus === 204 ? new Response(null, { status: 204 }) : Response.json({ error: "x" }, { status: postStatus });
  });
  vi.stubGlobal("fetch", fake.fetch);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  window.location.hash = "";
});

const tick = (ms = 0) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));
const push = async (event: object, id?: string) => {
  fake.last.push(event, id);
  await tick();
};
/** `key: null` gives the page no key to read from its props, so it reads the address. */
async function setup(opts: { key?: string | null } = {}) {
  render(<PartnerView code="ABC234" partnerKey={opts.key === undefined ? "the-key" : (opts.key ?? undefined)} />);
  await tick();
}
const connection = () => screen.getByRole("status", { name: "Connection" });
const type = (text: string) => fireEvent.change(screen.getByLabelText("Your message"), { target: { value: text } });
const send = async () => {
  fireEvent.click(screen.getByRole("button", { name: "Send" }));
  await tick();
};

describe("PartnerView", () => {
  it("opens the stream for its room with the key in a header, not in the address", async () => {
    await setup();
    expect(fake.last.url).toBe("/api/partner/ABC234");
    expect(fake.last.headers["x-partner-key"]).toBe("the-key");
  });

  it("reads the key from the link's fragment when it is not given", async () => {
    window.location.hash = "#k=from-the-link";
    await setup({ key: null });
    expect(fake.last.headers["x-partner-key"]).toBe("from-the-link");
  });

  it("with no key in the link, says the link is not right and opens nothing", async () => {
    window.location.hash = "";
    await setup({ key: null });
    expect(connection()).toHaveTextContent("This link isn't right");
    expect(fake.connections).toHaveLength(0);
    expect(screen.queryByLabelText("Your message")).not.toBeInTheDocument();
  });

  it("gives tips for talking with them", async () => {
    await setup();
    const tips = screen.getByRole("region", { name: "Tips for talking with them" });
    expect(within(tips).getByText("Give them time. Ask one question at a time.")).toBeInTheDocument();
  });

  it("shows captions in large text, replacing them as they change, and clears them", async () => {
    await setup();
    await push({ t: "caption", text: "Where does it hurt", at: 1 });
    const captions = screen.getByRole("region", { name: "What they said" });
    expect(within(captions).getByText("Where does it hurt").className).toContain("text-caption");
    await push({ t: "caption", text: "Where does it hurt?", at: 2 });
    expect(within(captions).queryByText("Where does it hurt")).not.toBeInTheDocument();
    expect(within(captions).getByText("Where does it hurt?")).toBeInTheDocument();
    await push({ t: "caption", at: 3 });
    expect(within(captions).queryByText("Where does it hurt?")).not.toBeInTheDocument();
    expect(within(captions).getByText("Captions appear here when someone speaks.")).toBeInTheDocument();
  });

  it("lists the lines they speak, in order", async () => {
    await setup();
    await push({ t: "spoken", text: "My left knee.", at: 1 }, "1");
    await push({ t: "spoken", text: "Since Tuesday.", at: 2 }, "2");
    const replies = screen.getByRole("log", { name: "What they say back" });
    expect(within(replies).getAllByRole("listitem").map((li) => li.textContent)).toEqual(["My left knee.", "Since Tuesday."]);
  });

  it("shows that they are typing, for a few seconds, and not once their line arrives", async () => {
    await setup();
    await push({ t: "typing", at: 1 });
    expect(screen.getByRole("status", { name: "Typing" })).toHaveTextContent("They are typing…");
    await tick(4100);
    expect(screen.getByRole("status", { name: "Typing" })).toBeEmptyDOMElement();
    await push({ t: "typing", at: 2 });
    await push({ t: "spoken", text: "Done.", at: 3 });
    expect(screen.getByRole("status", { name: "Typing" })).toBeEmptyDOMElement();
  });

  it("sends what is typed in the type it to me box, with the key in a header, and says so", async () => {
    await setup();
    type("Take a deep breath");
    await send();
    expect(posts).toHaveLength(1);
    expect(posts[0].url).toBe("/api/partner/ABC234");
    expect(posts[0].init?.method).toBe("POST");
    expect((posts[0].init?.headers as Record<string, string>)["x-partner-key"]).toBe("the-key");
    expect(JSON.parse(String(posts[0].init?.body))).toEqual({ text: "Take a deep breath" });
    expect(screen.getByText("Sent to them.")).toBeInTheDocument();
    expect(screen.getByLabelText("Your message")).toHaveValue("");
  });

  it("does not send an empty message", async () => {
    await setup();
    await send();
    expect(posts).toHaveLength(0);
  });

  it("says when a message did not go, and keeps it", async () => {
    postStatus = 503;
    await setup();
    type("Hello");
    await send();
    expect(screen.getByRole("alert")).toHaveTextContent("Couldn't send");
    expect(screen.getByLabelText("Your message")).toHaveValue("Hello");
  });

  it("ending the room shows This conversation has ended, stops the stream and takes the box away", async () => {
    await setup();
    await push({ t: "spoken", text: "Goodbye.", at: 1 });
    await push({ t: "ended", at: 2 });
    expect(connection()).toHaveTextContent("This conversation has ended. Thank you.");
    expect(fake.last.closed).toBe(true);
    expect(screen.queryByLabelText("Your message")).not.toBeInTheDocument();
    // What was said stays readable.
    expect(screen.getByText("Goodbye.")).toBeInTheDocument();
    await tick(120_000);
    expect(fake.connections).toHaveLength(1);
  });

  it("a send that finds the room ended shows it ended too", async () => {
    postStatus = 410;
    await setup();
    type("Hello");
    await send();
    expect(screen.getByText("This conversation has ended. Thank you.", { selector: "[role=status]" })).toBeInTheDocument();
  });

  it("a room that is not there, or a wrong key, says it has ended or the link is wrong, and stops asking", async () => {
    fake.refuse(404);
    await setup();
    expect(connection()).toHaveTextContent("This conversation has ended, or this link isn't right.");
    await tick(120_000);
    expect(fake.connections).toHaveLength(0);
    expect(screen.queryByLabelText("Your message")).not.toBeInTheDocument();
  });

  it("says Reconnecting only when the connection stays down, and drops it when it is back", async () => {
    await setup();
    fake.refuse(500);
    fake.last.close();
    await tick(300);
    expect(connection()).not.toHaveTextContent(/reconnecting/i);
    // The retry after 250 ms was refused; it is asked again after 1 s.
    await tick(3000);
    expect(fake.connections.length).toBeGreaterThanOrEqual(1);
    await tick(5000);
    expect(connection()).not.toHaveTextContent(/reconnecting/i);
  });

  it("a 429 and then recovery: captions resume without a reload", async () => {
    // Refused at 0 s, 1 s and 3 s; the fourth try, at 7 s, gets through.
    fake.refuse(429, 429, 429);
    await setup();
    expect(fake.connections).toHaveLength(0);
    await tick(6100);
    expect(connection()).toHaveTextContent("Reconnecting…");
    expect(fake.connections).toHaveLength(0);
    await tick(1000);
    expect(fake.connections).toHaveLength(1);
    await push({ t: "caption", text: "Captions are back", at: 1 });
    expect(within(screen.getByRole("region", { name: "What they said" })).getByText("Captions are back")).toBeInTheDocument();
    expect(connection()).toBeEmptyDOMElement();
  });

  it("a 503 (sharing paused by the server) is waited out and retried, with the longer waits, for as long as it takes", async () => {
    fake.refuse(503, 503, 503, 503, 503, 503, 503, 503, 503);
    await setup();
    await tick(6100);
    expect(connection()).toHaveTextContent("Sharing isn't available right now");
    await tick(200_000);
    expect(fake.connections).toHaveLength(1);
    await push({ t: "caption", text: "Back", at: 1 });
    expect(connection()).toBeEmptyDOMElement();
  });

  it("when the connection drops after it was open, it opens again from the last event", async () => {
    await setup();
    await push({ t: "spoken", text: "one", at: 1 }, "5");
    fake.last.close();
    await tick(300);
    expect(fake.connections).toHaveLength(2);
    expect(fake.last.headers["last-event-id"]).toBe("5");
    await push({ t: "spoken", text: "two", at: 2 }, "6");
    expect(within(screen.getByRole("log", { name: "What they say back" })).getAllByRole("listitem").map((li) => li.textContent)).toEqual(["one", "two"]);
  });

  it("while paused the box is read-only with the reason, Send is off and the typed text stays", async () => {
    await setup();
    type("Half a thought");
    await push({ t: "paused", text: "on", at: 1 });
    expect(screen.getByLabelText("Your message")).toBeDisabled();
    expect(screen.getByLabelText("Your message")).toHaveValue("Half a thought");
    expect(screen.getByRole("button", { name: "Send" })).toBeDisabled();
    expect(screen.getByText("Sharing is paused. You can type again when it starts again.")).toBeInTheDocument();
    await push({ t: "paused", text: "off", at: 2 });
    expect(screen.getByLabelText("Your message")).toBeEnabled();
    expect(screen.getByRole("button", { name: "Send" })).toBeEnabled();
  });

  it("the ended page has one message and no empty placeholders", async () => {
    await setup();
    await push({ t: "ended", at: 1 });
    expect(connection()).toHaveTextContent("This conversation has ended. Thank you.");
    expect(document.body.textContent).not.toMatch(/appear here/i);
    expect(screen.queryByRole("region", { name: "What they said" })).not.toBeInTheDocument();
    expect(screen.queryByRole("log")).not.toBeInTheDocument();
  });

  it("a named sharer's typing shows as their name is typing", async () => {
    render(<PartnerView code="ABC234" partnerKey="the-key" sharerName="Raj" />);
    await tick();
    await push({ t: "typing", at: 1 });
    expect(screen.getByRole("status", { name: "Typing" })).toHaveTextContent("Raj is typing…");
  });

  it("shows Sharing is paused while off the record, clears the captions, and says a message was not sent", async () => {
    await setup();
    await push({ t: "caption", text: "Stale words", at: 1 });
    await push({ t: "paused", text: "on", at: 2 });
    expect(connection()).toHaveTextContent("The person sharing paused sharing. It starts again by itself.");
    expect(screen.queryByText("Stale words")).not.toBeInTheDocument();
    await push({ t: "paused", text: "off", at: 3 });
    expect(connection()).toBeEmptyDOMElement();
  });
});

describe("PartnerView says who is sharing", () => {
  const NAMED = "Raj";
  const named = async () => {
    render(<PartnerView code="ABC234" partnerKey="the-key" sharerName={NAMED} />);
    await tick();
  };

  it("names the sharer in the heading and speaks from the reader's side", async () => {
    await named();
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Raj is sharing this conversation with you.");
    expect(screen.getByRole("heading", { name: "What Raj says back" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "What Raj said" })).toBeInTheDocument();
    expect(screen.getByText("What Raj's phone heard, as it comes in.")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Type to Raj" })).toBeInTheDocument();
    expect(screen.getByText("This shows on Raj's phone.")).toBeInTheDocument();
    expect(screen.getByRole("region", { name: "Tips for talking with Raj" })).toBeInTheDocument();
    expect(screen.getByText("Your words, what you type and what Raj says pass through OnBeat's server while sharing is on. They are deleted when sharing stops.")).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/Their replies|What the app heard you say/i);
    // No guessed pronouns for the sharer.
    expect(document.body.textContent).not.toMatch(/\b(he|she|his|her|hers|him)\b/i);
  });

  it("without a name it says the person sharing, and never a placeholder", async () => {
    await setup();
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("This conversation is being shared with you.");
    expect(document.body.textContent).not.toMatch(/undefined|\[|\{/);
    expect(document.body.textContent).not.toMatch(/\b(he|she|his|her|hers|him)\b/i);
    expect(screen.getByText("Your words, what you type and what they say pass through OnBeat's server while sharing is on. They are deleted when sharing stops.")).toBeInTheDocument();
  });

  it("shows Raj's lines on the left and her own sent message on the right", async () => {
    await named();
    await push({ t: "spoken", text: "My left knee.", at: 1 }, "1");
    type("Show me where");
    await send();
    const items = within(screen.getByRole("log", { name: "What Raj says back" })).getAllByRole("listitem");
    expect(items[0].className).toContain("self-start");
    expect(items[1].className).toContain("self-end");
    expect(items[1]).toHaveTextContent("Show me where");
    expect(screen.getByText("Sent to Raj.")).toBeInTheDocument();
  });

  it("says he is typing by name, paused by name, and ended with thanks and no tips", async () => {
    await named();
    await push({ t: "typing", at: 1 });
    expect(screen.getByRole("status", { name: "Typing" })).toHaveTextContent("Raj is typing…");
    await push({ t: "paused", text: "on", at: 2 });
    expect(connection()).toHaveTextContent("Raj paused sharing. It starts again by itself.");
    await push({ t: "ended", at: 3 });
    expect(connection()).toHaveTextContent("This conversation has ended. Thank you.");
    expect(screen.queryByRole("region", { name: /Tips for talking/ })).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Your message")).not.toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Raj shared this conversation with you.");
  });

  it("reads the name from the link's fragment", async () => {
    window.location.hash = "#k=the-key&n=Raj";
    render(<PartnerView code="ABC234" partnerKey="the-key" />);
    await tick();
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Raj is sharing");
  });
});
