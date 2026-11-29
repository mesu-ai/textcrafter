// CSS files are bundled by rollup-plugin-postcss (and mapped to identity-obj-proxy in Jest).
// This tells TypeScript that `import "./styles.css"` is a valid module.
declare module "*.css";
