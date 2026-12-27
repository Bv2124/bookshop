import { defineConfig } from "vitest/config";

// Unit tests for the shared lib/ helpers. "node" keeps them fast and
// dependency-free; tests that need browser globals stub them locally.
export default defineConfig({
  test: {
    environment: "node",
    include: ["lib/**/*.test.ts"],
    // The default "forks"/"threads" pools fail every suite on this setup (Windows,
    // Node 24) with "Cannot read properties of undefined (reading 'config')" before
    // a single test runs; the VM-based pool runs them normally.
    pool: "vmThreads",
  },
});
