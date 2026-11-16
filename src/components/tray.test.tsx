import { act, fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { Tray, TrayComposer } from "./tray";

const rect = (top: number, bottom: number) => ({ top, bottom, left: 0, right: 0, width: 0, height: bottom - top, x: 0, y: top, toJSON: () => ({}) }) as DOMRect;

/** jsdom has no layout: say where the first reply and the type row are. */
function setup() {
  const { container } = render(
    <Tray>
      <section id="replies">
        <ol>
          <li>
            <button type="button">Large, please.</button>
          </li>
        </ol>
      </section>
      <TrayComposer>
        <button type="button">Speak</button>
      </TrayComposer>
    </Tray>,
  );
  const reply = screen.getByRole("button", { name: "Large, please." });
  const composer = container.querySelector("[data-tray-composer]") as HTMLElement;
  const tray = container.querySelector(".tray") as HTMLElement;
  const place = (replyBottom: number, composerTop: number) => {
    reply.getBoundingClientRect = () => rect(replyBottom - 60, replyBottom);
    composer.getBoundingClientRect = () => rect(composerTop, composerTop + 120);
    act(() => void fireEvent.scroll(tray));
  };
  return { place, tray };
}

describe("Tray's More replies cue", () => {
  it("is not on the page (so not a target for a switch) while the first reply is whole", () => {
    const { place, tray } = setup();
    place(200, 250);
    expect(screen.queryByRole("button", { name: "More replies" })).toBeNull();
    // The layout does not depend on the cue: nothing on the tray changes while it comes and goes.
    expect(tray).not.toHaveAttribute("data-more-below");
  });

  it("is a button only while the type row cuts the first reply off, and goes again when it is whole", () => {
    const { place, tray } = setup();
    place(300, 250);
    expect(screen.getByRole("button", { name: "More replies" })).not.toHaveAttribute("hidden");
    expect(tray).not.toHaveAttribute("data-more-below");
    place(200, 250);
    expect(screen.queryByRole("button", { name: "More replies" })).toBeNull();
    expect(screen.getByText("More replies", { selector: "button" })).toHaveAttribute("hidden");
  });
});
