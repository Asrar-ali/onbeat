// Story 6 round 2 extra: dark-mode main screen after setup (AGENT.md asks light vs dark on the main screen).
import * as K from "./kit.mjs";
const k = await K.start({ width: "phone", name: "06-ana-supporter-r2-dark-main", colorScheme: "dark" });
try {
  await K.setupProfile(k.page, { name: "Raj" });
  await k.shot("dark main screen");
  console.log("OK", k.dir);
} catch (e) {
  await k.shot("failure").catch(() => {});
  console.error("FAIL", e.message);
  process.exitCode = 1;
} finally {
  await k.finish();
}
