module.exports = {
  root: true,
  env: {
    node: true,
    commonjs: true,
    es2022: true,
  },
  extends: "eslint:recommended",
  parserOptions: {
    ecmaVersion: "latest",
  },
  ignorePatterns: ["node_modules", "storage", "coverage"],
  rules: {
    "no-unused-vars": ["warn", { argsIgnorePattern: "^_" }],
    "no-console": "off",
  },
  overrides: [
    {
      // Vitest specs use ESM import syntax.
      files: ["**/*.test.js", "vitest.config.js"],
      parserOptions: { sourceType: "module" },
    },
  ],
};
