import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { streamFetch } from "./fake-stream.test-util";
import { createRoom, endRoom, listenFromPartner, PartnerPublisher, TYPING_EVERY_MS, CAPTION_EVERY_MS } from "./client";

const room = { code: "ABC234", hostToken: "host-token-host-token-1" };

function okFetch() {
  return vi.fn(async (...args: Parameters<typeof fetch>) => (void args, new Response(null, { status: 204 })));
}
const sent = (f: ReturnType<typeof okFetch>) => f.mock.calls.map(([, init]) => JSON.parse(String(init?.body)) as { op: string; code: string; hostToken: string; events: { t: string; text?: string }[] });
const flat = (f: ReturnType<typeof okFetch>) => sent(f).flatMap((b) => b.events.map((e) => `${e.t}:${e.text ?? ""}`));

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe("PartnerPublisher", () => {
  it("sends events to /api/partner with the room code and host token, in one request per batch", async () => {
    const fetchImpl = okFetch();
    const p = new PartnerPublisher(room, { fetchImpl });
    p.spoken("Hello there.");
    p.spoken("How are you?");
    await vi.advanceTimersByTimeAsync(CAPTION_EVERY_MS);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(fetchImpl.mock.calls[0][0]).toBe("/api/partner");
    expect(fetchImpl.mock.calls[0][1]?.method).toBe("POST");
    expect(sent(fetchImpl)[0]).toMatchObject({ op: "publish", code: "ABC234", hostToken: room.hostToken });
    expect(flat(fetchImpl)).toEqual(["spoken:Hello there.", "spoken:How are you?"]);
  });

  it("keeps only the newest caption between sends, and keeps captions and lines in the order they came", async () => {
    const fetchImpl = okFetch();
    const p = new PartnerPublisher(room, { fetchImpl });
    p.caption("Where");
    p.caption("Where does");
    p.caption("Where does it hurt");
    p.spoken("My knee.");
    await vi.advanceTimersByTimeAsync(CAPTION_EVERY_MS);
    expect(flat(fetchImpl)).toEqual(["caption:Where does it hurt", "spoken:My knee."]);
  });

  it("sends a caption at most every 250 ms", async () => {
    const fetchImpl = okFetch();
    const p = new PartnerPublisher(room, { fetchImpl });
    for (let i = 0; i < 20; i++) {
      p.caption(`word ${i}`);
      await vi.advanceTimersByTimeAsync(50);
    }
    await vi.advanceTimersByTimeAsync(CAPTION_EVERY_MS);
    expect(fetchImpl.mock.calls.length).toBeLessThanOrEqual(5);
    expect(flat(fetchImpl).at(-1)).toBe("caption:word 19");
  });

  it("sends a typing signal at most every 2.5 seconds, and none carries words", async () => {
    const fetchImpl = okFetch();
    const p = new PartnerPublisher(room, { fetchImpl });
    p.typing();
    await vi.advanceTimersByTimeAsync(CAPTION_EVERY_MS);
    p.typing();
    p.typing();
    await vi.advanceTimersByTimeAsync(CAPTION_EVERY_MS);
    expect(flat(fetchImpl)).toEqual(["typing:"]);
    await vi.advanceTimersByTimeAsync(TYPING_EVERY_MS);
    p.typing();
    await vi.advanceTimersByTimeAsync(CAPTION_EVERY_MS);
    expect(flat(fetchImpl)).toEqual(["typing:", "typing:"]);
  });

  it("truncates a very long line to what the server keeps", async () => {
    const fetchImpl = okFetch();
    const p = new PartnerPublisher(room, { fetchImpl });
    p.spoken("x".repeat(5000));
    await vi.advanceTimersByTimeAsync(CAPTION_EVERY_MS);
    expect(sent(fetchImpl)[0].events[0].text).toHaveLength(1000);
  });

  it("pause drops what is waiting, aborts a request in flight, and sends nothing more until resume", async () => {
    let signal: AbortSignal | undefined;
    const fetchImpl = vi.fn((_url: RequestInfo | URL, init?: RequestInit) => {
      signal = init?.signal ?? undefined;
      return new Promise<Response>((_, reject) => init?.signal?.addEventListener("abort", () => reject(new Error("aborted"))));
    });
    const p = new PartnerPublisher(room, { fetchImpl: fetchImpl as unknown as typeof fetch });
    p.spoken("Sent before.");
    await vi.advanceTimersByTimeAsync(CAPTION_EVERY_MS);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    p.spoken("Waiting behind it.");
    p.pause();
    expect(signal?.aborted).toBe(true);
    p.spoken("Said off the record.");
    p.caption("Heard off the record");
    p.typing();
    await vi.advanceTimersByTimeAsync(10_000);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    p.resume();
    p.spoken("Back on the record.");
    await vi.advanceTimersByTimeAsync(CAPTION_EVERY_MS);
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    expect(JSON.parse(String(fetchImpl.mock.calls[1][1]?.body)).events).toEqual([{ t: "spoken", text: "Back on the record." }]);
  });

  it("tries a failed line once more, then gives up and says so", async () => {
    const fetchImpl = vi.fn(async () => new Response("{}", { status: 503 }));
    const onError = vi.fn();
    const p = new PartnerPublisher(room, { fetchImpl: fetchImpl as unknown as typeof fetch, onError });
    p.spoken("Important line.");
    await vi.advanceTimersByTimeAsync(5000);
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    expect(onError).toHaveBeenCalledTimes(1);
  });

  it("stops and tells the caller when the room has ended (410)", async () => {
    const fetchImpl = vi.fn(async () => new Response('{"error":"ended"}', { status: 410 }));
    const onEnded = vi.fn();
    const p = new PartnerPublisher(room, { fetchImpl: fetchImpl as unknown as typeof fetch, onEnded });
    p.spoken("One.");
    await vi.advanceTimersByTimeAsync(CAPTION_EVERY_MS);
    expect(onEnded).toHaveBeenCalledTimes(1);
    p.spoken("Two.");
    await vi.advanceTimersByTimeAsync(5000);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it("an empty caption clears the partner's captions; an empty line is not sent", async () => {
    const fetchImpl = okFetch();
    const p = new PartnerPublisher(room, { fetchImpl });
    p.caption("");
    p.spoken("   ");
    await vi.advanceTimersByTimeAsync(CAPTION_EVERY_MS);
    expect(flat(fetchImpl)).toEqual(["caption:"]);
  });
});

describe("createRoom and endRoom", () => {
  it("createRoom asks for a room and returns it", async () => {
    const created = { code: "ABC234", hostToken: "h".repeat(24), partnerKey: "p".repeat(24), createdAt: 1, expiresAt: 2 };
    const fetchImpl = vi.fn(async () => Response.json(created));
    expect(await createRoom(fetchImpl as unknown as typeof fetch)).toEqual(created);
    expect(JSON.parse(String((fetchImpl.mock.calls[0] as unknown as [string, RequestInit])[1].body))).toEqual({ op: "create" });
  });

  it("createRoom throws a plain message when the server says no", async () => {
    const fetchImpl = vi.fn(async () => Response.json({ error: "busy" }, { status: 503 }));
    await expect(createRoom(fetchImpl as unknown as typeof fetch)).rejects.toThrow(/couldn't start/i);
  });

  it("endRoom posts the end", async () => {
    const fetchImpl = okFetch();
    await endRoom(room, fetchImpl);
    expect(JSON.parse(String(fetchImpl.mock.calls[0][1]?.body))).toEqual({ op: "end", code: "ABC234", hostToken: room.hostToken });
  });
});

describe("PartnerPublisher.sendPaused", () => {
  it("sends only the paused signal, even while paused, and nothing else leaves", async () => {
    const fetchImpl = okFetch();
    const p = new PartnerPublisher(room, { fetchImpl });
    p.spoken("Waiting");
    p.pause();
    await p.sendPaused(true);
    p.spoken("Said while paused");
    await vi.advanceTimersByTimeAsync(5000);
    expect(flat(fetchImpl)).toEqual(["paused:on"]);
    p.resume();
    await p.sendPaused(false);
    expect(flat(fetchImpl)).toEqual(["paused:on", "paused:off"]);
  });

  it("is not sent once the publisher is closed", async () => {
    const fetchImpl = okFetch();
    const p = new PartnerPublisher(room, { fetchImpl });
    p.close();
    await p.sendPaused(true);
    expect(fetchImpl).not.toHaveBeenCalled();
  });
});

describe("listenFromPartner", () => {
  it("follows the stream with the host token in a header, not in the address, and hands over what the partner typed", async () => {
    const fake = streamFetch();
    const lines: string[] = [];
    listenFromPartner(room, { onLine: (t) => lines.push(t), onEnded: () => {}, fetchImpl: fake.fetch });
    await vi.advanceTimersByTimeAsync(0);
    expect(fake.last.url).toBe("/api/partner?code=ABC234");
    expect(fake.last.url).not.toContain(room.hostToken);
    expect(fake.last.headers["x-host-token"]).toBe(room.hostToken);
    fake.last.push({ t: "from_partner", text: "Breathe in.", at: 1 }, "7");
    fake.last.push({ t: "caption", text: "ignored", at: 2 }, "8");
    fake.last.push({ t: "from_partner", at: 3 }, "9");
    await vi.advanceTimersByTimeAsync(0);
    expect(lines).toEqual(["Breathe in."]);
  });

  it("says the room ended on ended, and when the server says there is no such room or token", async () => {
    const fake = streamFetch();
    const onEnded = vi.fn();
    listenFromPartner(room, { onLine: () => {}, onEnded, fetchImpl: fake.fetch });
    await vi.advanceTimersByTimeAsync(0);
    fake.last.push({ t: "ended", at: 1 });
    await vi.advanceTimersByTimeAsync(0);
    expect(onEnded).toHaveBeenCalledTimes(1);
    const refused = streamFetch();
    refused.refuse(404);
    const gone = vi.fn();
    listenFromPartner(room, { onLine: () => {}, onEnded: gone, fetchImpl: refused.fetch });
    await vi.advanceTimersByTimeAsync(0);
    expect(gone).toHaveBeenCalledTimes(1);
  });

  it("opens again, from the last event, after a drop, and stops when told to", async () => {
    const fake = streamFetch();
    const stop = listenFromPartner(room, { onLine: () => {}, onEnded: () => {}, fetchImpl: fake.fetch });
    await vi.advanceTimersByTimeAsync(0);
    fake.last.push({ t: "from_partner", text: "x", at: 1 }, "7");
    await vi.advanceTimersByTimeAsync(0);
    fake.last.close();
    await vi.advanceTimersByTimeAsync(300);
    expect(fake.connections).toHaveLength(2);
    expect(fake.last.headers["last-event-id"]).toBe("7");
    stop();
    fake.last.close();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(fake.connections).toHaveLength(2);
  });
});
