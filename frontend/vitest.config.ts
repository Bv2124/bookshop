import { defineConfig } from "vitest/config";

// Unit tests for the shared lib/ helpers. "node" keeps them fast and
// dependency-free; tests that need browser globals stub them locally.
export default defineConfig({
  test: {
    environment: "node",
    include: ["lib/**/*.test.ts"],
  },
});
