export interface Debounced<A extends unknown[]> {
  (...args: A): void;
  cancel: () => void;
}

export const debounce = <A extends unknown[]>(func: (...args: A) => void, delay: number): Debounced<A> => {
  let timer: ReturnType<typeof setTimeout> | undefined;

  const debounced = ((...args: A) => {
    if (timer !== undefined) clearTimeout(timer);
    timer = setTimeout(() => {
      timer = undefined;
      func(...args);
    }, delay);
  }) as Debounced<A>;

  debounced.cancel = () => {
    if (timer !== undefined) clearTimeout(timer);
    timer = undefined;
  };

  return debounced;
};
