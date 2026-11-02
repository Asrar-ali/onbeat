import { idbKeyValue, type KeyValue } from "@/lib/profiles/kv";
import { agentSessionKey } from "./session-key";

/**
 * Removes the Ask OnBeat conversation kept for a profile. Small on purpose: the main screen uses it
 * (when "off the record" goes on) without loading the rest of the agent.
 */
export async function forgetAgentSession(profileId: string, kv?: KeyValue): Promise<void> {
  try {
    await (kv ?? idbKeyValue()).del(agentSessionKey(profileId));
  } catch {
    // Nothing kept, or no storage here.
  }
}
