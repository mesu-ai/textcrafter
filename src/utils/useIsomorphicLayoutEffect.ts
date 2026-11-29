import { useEffect, useLayoutEffect } from "react";

/** useLayoutEffect in the browser, useEffect during SSR (avoids the Next.js server warning). */
export const useIsomorphicLayoutEffect = typeof window !== "undefined" ? useLayoutEffect : useEffect;
