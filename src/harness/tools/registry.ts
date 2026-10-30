import type { ToolDef } from "@/harness/agent/types";

/** Every tool the agent may call, by name. Only what is registered here can ever run. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const tools = new Map<string, ToolDef<any, any>>();

/** Adds a tool. A name can be registered once; registering the same definition again does nothing. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function registerTool(t: ToolDef<any, any>): void {
  const existing = tools.get(t.name);
  if (existing && existing !== t) throw new Error(`A tool named ${t.name} is already registered`);
  if (!/^[a-z]+(\.[a-z]+)*$/.test(t.name)) throw new Error(`Bad tool name ${t.name}`);
  tools.set(t.name, t);
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function getTool(name: string): ToolDef<any, any> | undefined {
  return tools.get(name);
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function listTools(): ToolDef<any, any>[] {
  return [...tools.values()];
}

/** The name the model sees: providers allow only letters, digits, "_" and "-". */
export const modelToolName = (name: string) => name.replaceAll(".", "_");

/** The registered tool a model-side name stands for. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function toolForModelName(modelName: string): ToolDef<any, any> | undefined {
  for (const t of tools.values()) if (modelToolName(t.name) === modelName) return t;
  return undefined;
}
