import type { EngineChoice } from "@/lib/voice/choices";
import { leavesDeviceItems } from "./privacy-copy";

/** `voice`: where the open profile's voice is made; the voice service unless it is the device or on-device AI voice. */
export function WhatLeavesDevice({ voice = "server" }: { voice?: EngineChoice }) {
  return (
    <section aria-labelledby="leaves-device-heading" className="flex flex-col gap-2">
      <h2 id="leaves-device-heading" className="text-label font-bold">
        What leaves this device
      </h2>
      <dl className="flex flex-col gap-3 text-label">
        {leavesDeviceItems(voice).map(([feature, sentence]) => (
          <div key={feature}>
            <dt className="font-bold">{feature}</dt>
            <dd>{sentence}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
