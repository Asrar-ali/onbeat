import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

/**
 * Skills are plain markdown procedures (at most 60 lines) the agent loads when one fits. Each file
 * starts with front matter giving its name and a one-line description. They are read from disk
 * once; next.config.ts includes the folder in the server bundle of /api/agent.
 */
const SKILLS_DIR = join(process.cwd(), "src", "harness", "skills");

interface Skill {
  name: string;
  description: string;
  body: string;
}

let cache: Map<string, Skill> | null = null;

function parse(file: string, text: string): Skill | null {
  const m = /^---\r?\nname: ([a-z0-9-]+)\r?\ndescription: (.+?)\r?\n---\r?\n([\s\S]*)$/.exec(text);
  if (!m || `${m[1]}.md` !== file) return null;
  return { name: m[1], description: m[2].trim(), body: m[3].trim() };
}

function skills(): Map<string, Skill> {
  if (cache) return cache;
  const found = new Map<string, Skill>();
  try {
    for (const file of readdirSync(SKILLS_DIR).filter((f) => f.endsWith(".md")).sort()) {
      const skill = parse(file, readFileSync(join(SKILLS_DIR, file), "utf8"));
      if (skill) found.set(skill.name, skill);
    }
  } catch {
    // No skills folder (a broken deploy): the agent works without skills.
  }
  cache = found;
  return found;
}

export function listSkills(): { name: string; description: string }[] {
  return [...skills().values()].map(({ name, description }) => ({ name, description }));
}

/** The skill's procedure, or null for a name that isn't a skill. */
export function loadSkill(name: string): string | null {
  return skills().get(name)?.body ?? null;
}
