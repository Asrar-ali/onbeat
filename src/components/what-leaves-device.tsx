import type { EngineChoice } from "@/lib/voice/choices";
import { getStudyConfig } from "@/harness/research/study-config";
import { plainLeavesDeviceItems, type CaptionServiceName, type ServerVoiceMaker } from "./privacy-copy";

/** `study`: whether a study can be joined on this build; the Research study row is left out when it cannot. `voice`: where the open profile's voice is made; the voice service unless it is the device or on-device AI voice. */
export function WhatLeavesDevice({ voice = "server", study = getStudyConfig() !== null, elevenlabs = false, captions = null }: { voice?: EngineChoice; study?: boolean; elevenlabs?: ServerVoiceMaker; captions?: CaptionServiceName }) {
  return (
    <section aria-labelledby="leaves-device-heading" className="flex flex-col gap-2">
      <h2 id="leaves-device-heading" className="text-label font-bold">
        What leaves this device
      </h2>
      <dl className="flex flex-col gap-3 text-note">
        {plainLeavesDeviceItems(voice, study, elevenlabs, captions).map(([feature, sentence]) => (
          <div key={feature}>
            <dt className="font-bold">{feature}</dt>
            <dd>{sentence}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
