import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { Feedback, fitForMail } from "./feedback";

function setup(answer: Response | Error) {
  const fetchImpl = vi.fn(async () => {
    if (answer instanceof Error) throw answer;
    return answer;
  });
  const openMail = vi.fn();
  render(<Feedback fetchImpl={fetchImpl as unknown as typeof fetch} openMail={openMail} appVersion="9.9.9" />);
  return { fetchImpl, openMail };
}

const sent = (fetchImpl: ReturnType<typeof vi.fn>) => {
  const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
  return { url, init, body: JSON.parse(init.body as string) as Record<string, unknown> };
};

describe("Feedback", () => {
  it("has a labelled message box, a kind to choose, and a send button; it says what is sent", () => {
    setup(new Response(null, { status: 204 }));
    expect(screen.getByLabelText("Your message")).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: "Something is wrong" })).toBeChecked();
    expect(screen.getByRole("radio", { name: "An idea" })).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: "Something else" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Send feedback" })).toBeInTheDocument();
    expect(screen.getByText(/Nothing from your conversations or notes is attached/)).toBeInTheDocument();
  });

  it("sends only {message, category, appVersion}: nothing from a conversation is attached", async () => {
    // A conversation in this browser is never read by the form.
    localStorage.setItem("onbeat:conversation", "THE-OTHER-PERSON-SAID-THIS");
    const { fetchImpl } = setup(new Response(JSON.stringify({ ok: true }), { status: 200 }));
    await userEvent.type(screen.getByLabelText("Your message"), "The captions lag a little.");
    await userEvent.click(screen.getByRole("radio", { name: "An idea" }));
    await userEvent.click(screen.getByRole("button", { name: "Send feedback" }));
    await waitFor(() => expect(fetchImpl).toHaveBeenCalledTimes(1));
    const { url, init, body } = sent(fetchImpl);
    expect(url).toBe("/api/feedback");
    expect(init.method).toBe("POST");
    expect(Object.keys(body).sort()).toEqual(["appVersion", "category", "message"]);
    expect(body).toEqual({ message: "The captions lag a little.", category: "idea", appVersion: "9.9.9" });
    expect(init.body as string).not.toContain("THE-OTHER-PERSON-SAID-THIS");
    localStorage.clear();
  });

  it("thanks the person when it was forwarded, and clears the box", async () => {
    setup(new Response(JSON.stringify({ ok: true }), { status: 200 }));
    await userEvent.type(screen.getByLabelText("Your message"), "Thanks.");
    await userEvent.click(screen.getByRole("button", { name: "Send feedback" }));
    expect(await screen.findByRole("status")).toHaveTextContent(/Thank you/);
    expect(screen.getByLabelText("Your message")).toHaveValue("");
  });

  it("with no webhook (204 and an address) opens the person's own email with their message", async () => {
    const { openMail } = setup(new Response(null, { status: 204, headers: { "x-feedback-email": "team@example.org" } }));
    await userEvent.type(screen.getByLabelText("Your message"), "Big buttons please & thanks");
    await userEvent.click(screen.getByRole("button", { name: "Send feedback" }));
    await waitFor(() => expect(openMail).toHaveBeenCalledTimes(1));
    const href = openMail.mock.calls[0][0] as string;
    expect(href.startsWith("mailto:team@example.org?")).toBe(true);
    const query = new URLSearchParams(href.split("?")[1]);
    expect(query.get("subject")).toMatch(/OnBeat feedback/);
    expect(query.get("body")).toContain("Big buttons please & thanks");
    expect(query.get("body")).toContain("9.9.9");
    expect(screen.getByRole("status")).toHaveTextContent(/email app/i);
    // The message stays until the person has sent it from their own email.
    expect(screen.getByLabelText("Your message")).toHaveValue("Big buttons please & thanks");
  });

  it("says so when this copy of OnBeat has no address, and keeps the message", async () => {
    const { openMail } = setup(new Response(null, { status: 204 }));
    await userEvent.type(screen.getByLabelText("Your message"), "Hello");
    await userEvent.click(screen.getByRole("button", { name: "Send feedback" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/no feedback address/i);
    expect(openMail).not.toHaveBeenCalled();
    expect(screen.getByLabelText("Your message")).toHaveValue("Hello");
  });

  it("does not use an address that isn't one", async () => {
    const { openMail } = setup(new Response(null, { status: 204, headers: { "x-feedback-email": "javascript:alert(1)" } }));
    await userEvent.type(screen.getByLabelText("Your message"), "Hello");
    await userEvent.click(screen.getByRole("button", { name: "Send feedback" }));
    expect(await screen.findByRole("alert")).toBeInTheDocument();
    expect(openMail).not.toHaveBeenCalled();
  });

  it("says plainly when the daily limit stops it, and keeps the message", async () => {
    setup(new Response(JSON.stringify({ error: "daily_cap" }), { status: 429 }));
    await userEvent.type(screen.getByLabelText("Your message"), "Again");
    await userEvent.click(screen.getByRole("button", { name: "Send feedback" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/tomorrow/i);
    expect(screen.getByLabelText("Your message")).toHaveValue("Again");
  });

  it("says to try again in a minute when it is the minute's limit, not the day's", async () => {
    setup(new Response(JSON.stringify({ error: "rate_limited" }), { status: 429 }));
    await userEvent.type(screen.getByLabelText("Your message"), "Again");
    await userEvent.click(screen.getByRole("button", { name: "Send feedback" }));
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent(/in a minute/i);
    expect(alert).not.toHaveTextContent(/tomorrow/i);
  });

  it("cuts a long message in the email and tells the person to paste the rest", async () => {
    const { openMail } = setup(new Response(null, { status: 204, headers: { "x-feedback-email": "team@example.org" } }));
    const long = "a".repeat(1700) + "b".repeat(300);
    fireEvent.change(screen.getByLabelText("Your message"), { target: { value: long } });
    await userEvent.click(screen.getByRole("button", { name: "Send feedback" }));
    await waitFor(() => expect(openMail).toHaveBeenCalledTimes(1));
    const body = new URLSearchParams((openMail.mock.calls[0][0] as string).split("?")[1]).get("body")!;
    expect(body).toContain("a".repeat(1700) + "b".repeat(100));
    expect(body).not.toContain("b".repeat(101));
    expect(screen.getByRole("status")).toHaveTextContent(/paste the rest/i);
  });

  it("caps the email body by its encoded length, so accents and other scripts can't make the link too long", async () => {
    const { openMail } = setup(new Response(null, { status: 204, headers: { "x-feedback-email": "team@example.org" } }));
    // 2000 characters that each take 9 or 6 characters once encoded: over 15,000 if sent whole.
    fireEvent.change(screen.getByLabelText("Your message"), { target: { value: "語".repeat(1000) + "é".repeat(1000) } });
    await userEvent.click(screen.getByRole("button", { name: "Send feedback" }));
    await waitFor(() => expect(openMail).toHaveBeenCalledTimes(1));
    const href = openMail.mock.calls[0][0] as string;
    const body = new URLSearchParams(href.split("?")[1]).get("body")!;
    const message = body.split("\n\n--\n")[0];
    expect(encodeURIComponent(message).length).toBeLessThanOrEqual(1800);
    expect(encodeURIComponent(message).length).toBeGreaterThan(1790);
    expect(message).toBe("語".repeat(200));
    expect(href.length).toBeLessThan(2400);
    expect(screen.getByRole("status")).toHaveTextContent(/paste the rest/i);
  });

  it("fitForMail keeps a short message whole, never splits a character, and drops a lone half of a pair", () => {
    expect(fitForMail("Hello")).toEqual({ text: "Hello", cut: false });
    expect(fitForMail("a😀b", 100)).toEqual({ text: "a😀b", cut: false });
    // The emoji takes 12 characters encoded; 1 + 12 > 10, so it is left out whole.
    expect(fitForMail("a😀b", 10)).toEqual({ text: "a", cut: true });
    expect(fitForMail("a\ud800b", 100)).toEqual({ text: "ab", cut: false });
  });

  it("explains a lost connection", async () => {
    setup(new TypeError("Failed to fetch"));
    await userEvent.type(screen.getByLabelText("Your message"), "Hello");
    await userEvent.click(screen.getByRole("button", { name: "Send feedback" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/connection/i);
  });

  it("will not send an empty message", async () => {
    const { fetchImpl } = setup(new Response(null, { status: 204 }));
    await userEvent.click(screen.getByRole("button", { name: "Send feedback" }));
    expect(fetchImpl).not.toHaveBeenCalled();
    expect(await screen.findByRole("alert")).toHaveTextContent(/write a message/i);
  });
});
