module.exports = {
  root: true,
  env: { browser: true, es2020: true, node: true },
  extends: [
    "eslint:recommended",
    "plugin:react/recommended",
    "plugin:react/jsx-runtime",
    "plugin:react-hooks/recommended",
  ],
  ignorePatterns: ["dist", "coverage", ".eslintrc.cjs"],
  parserOptions: { ecmaVersion: "latest", sourceType: "module" },
  settings: { react: { version: "18.3" } },
  plugins: ["react-refresh"],
  rules: {
    "react/prop-types": "off",
    // Apostrophes/quotes in JSX text render fine; escaping them hurts readability.
    "react/no-unescaped-entities": "off",
    // The automatic JSX runtime makes `import React` unnecessary but harmless.
    "no-unused-vars": ["error", { varsIgnorePattern: "^React$", argsIgnorePattern: "^_" }],
    // Context modules export their provider plus its hook; that's the standard pattern.
    "react-refresh/only-export-components": [
      "warn",
      { allowConstantExport: true, allowExportNames: ["useAuth", "useToast"] },
    ],
  },
};
