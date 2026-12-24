/**
 * There are two engines. The one for our own tests has a test player in it, the one that every browser can load has none:
 * scripts/build-engine.ts puts true or false here and drops what is behind it. In tests of the source it is true (vitest.config.ts).
 */
declare const TESTER: boolean
