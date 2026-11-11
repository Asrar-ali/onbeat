import { config } from "zod";

// Browser-side only: import this FIRST in a client entry that uses zod. Zod would otherwise probe for
// `new Function`, which the Content-Security-Policy forbids (the throw is caught, but the browser still
// reports a violation). Without the probe zod validates the ordinary way, with no loss of safety.
config({ jitless: true });
