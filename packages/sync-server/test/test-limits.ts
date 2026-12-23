import type { Limits } from "../src/core.ts";

/** Small enough to reach in a test. */
export const TEST_LIMITS: Partial<Limits> = { kept: 600_000, devices: 4 };
