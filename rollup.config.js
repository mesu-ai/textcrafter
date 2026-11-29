import terser from "@rollup/plugin-terser";
import typescript from "@rollup/plugin-typescript";
import postcss from "rollup-plugin-postcss";

const devMode = process.env.NODE_ENV === "development";

// Lets Next.js App Router (React Server Components) import the editor without a wrapper file.
const banner = '"use client";';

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
