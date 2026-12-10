import terser from "@rollup/plugin-terser";
import typescript from "@rollup/plugin-typescript";
import postcss from "rollup-plugin-postcss";
import { readFileSync } from "node:fs";

const devMode = process.env.NODE_ENV === "development";
const pkg = JSON.parse(readFileSync(new URL("./package.json", import.meta.url), "utf8"));

// `/*!` keeps the notice through terser, so copies of the bundle carry the copyright.
const license = `/*! ${pkg.name} v${pkg.version} | ${pkg.license} License | (c) ${pkg.author.name} | ${pkg.homepage} */`;

// Lets Next.js App Router (React Server Components) import the editor without a wrapper file.
// A comment before the directive is allowed: it is still the first statement.
const banner = `${license}\n"use client";`;

export default {
  input: "src/index.ts",
  output: [
    {
      file: "dist/index.js",
      format: "esm",
      exports: "named",
      banner,
      sourcemap: devMode ? "inline" : false,
    },
    {
      // `.cjs` is required: package.json has "type": "module", so a `.js` file would be parsed as ESM.
      file: "dist/index.cjs",
      format: "cjs",
      exports: "named",
      banner,
      sourcemap: devMode ? "inline" : false,
    },
  ],
  external: ["react", "react-dom", /^react\//],
  plugins: [
    typescript({ tsconfig: "tsconfig.json" }),
    postcss({
      extract: "styles.min.css",
      minimize: !devMode,
    }),
    !devMode && terser({ compress: { directives: false } }),
  ],
};
