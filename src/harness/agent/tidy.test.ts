import { describe, expect, it } from "vitest";
import { tidyReply } from "./tidy";

const SID = "s_27ec769e-3649-4fd8-8f50-cfebc2f33439";

describe("tidyReply: ids", () => {
  it("drops the id and the words that only introduce it", () => {
    expect(tidyReply(`Your script has been saved with the ID ${SID}.`)).toBe("Your script has been saved.");
    expect(tidyReply(`Saved (ID: ${SID}).`)).toBe("Saved.");
    expect(tidyReply(`Saved it as "${SID}".`)).not.toContain("s_27ec");
  });
  it("drops a sentence that only gives the id", () => {
    expect(tidyReply(`Done. Your script id is ${SID}. Anything else?`)).toBe("Done. Anything else?");
  });
  it("removes other prefixed ids, bare uuids and a cut-off id", () => {
    expect(tidyReply("See n_0f1e2d3c-1111-2222-3333-444455556666 now.")).toBe("See now.");
    expect(tidyReply("Call 0f1e2d3c-1111-2222-3333-444455556666 ran.")).toBe("Call ran.");
    expect(tidyReply("Saved with the ID s_27ec769e-3649")).toBe("Saved");
  });
  it("leaves ordinary text alone", () => {
    expect(tidyReply("I need my ID card. Take 5_000 steps.")).toBe("I need my ID card. Take 5_000 steps.");
  });
});

describe("tidyReply: lists", () => {
  it("drops an empty item and a cut-off number", () => {
    expect(tidyReply("Lines:\n1. I use a device to talk.\n2. Please give me time.\n3.")).toBe("Lines:\n1. I use a device to talk.\n2. Please give me time.");
    expect(tidyReply("1. A\n2.\n3. C")).toBe("1. A\n3. C");
    expect(tidyReply("- \n- Yes")).toBe("- Yes");
  });
  it("drops a number cut off at the end of a one-line list", () => {
    expect(tidyReply("1. Hello. 2. Please wait. 3.")).toBe("1. Hello. 2. Please wait.");
  });
  it("keeps a number that is not a list", () => {
    expect(tidyReply("It starts at 3.")).toBe("It starts at 3.");
  });
});
