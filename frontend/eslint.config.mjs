import next from "eslint-config-next";

// Flat config for ESLint 9 + Next.js 16. `eslint-config-next` already bundles
// the core-web-vitals and TypeScript rules.
const eslintConfig = [
  ...next,
  {
    ignores: [".next/**", "node_modules/**"],
  },
  {
    rules: {
      // We fetch list data inside useEffect (no data-fetching library here),
      // which legitimately sets loading/error state synchronously. Keep this
      // visible as a warning rather than a hard error.
      "react-hooks/set-state-in-effect": "warn",
    },
  },
];

export default eslintConfig;
