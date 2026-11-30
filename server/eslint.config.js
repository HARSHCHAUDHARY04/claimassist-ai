const js = require("@eslint/js");
const globals = require("globals");

module.exports = [
  { ignores: ["node_modules", "storage", "coverage"] },
  js.configs.recommended,
  {
    files: ["**/*.js"],
    languageOptions: {
      ecmaVersion: "latest",
      sourceType: "commonjs",
      globals: { ...globals.node },
    },
    rules: {
      "no-unused-vars": ["warn", { argsIgnorePattern: "^_", caughtErrors: "none" }],
      "no-console": "off",
    },
  },
  {
    // Vitest specs and config use ESM import syntax.
    files: ["**/*.test.js", "vitest.config.js"],
    languageOptions: { sourceType: "module", globals: { ...globals.node, ...globals.vitest } },
  },
];
