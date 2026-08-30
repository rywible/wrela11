function isObject(value: unknown): value is object {
  return typeof value === "object" && value !== null;
}

export function deepFreeze<T>(value: T, seen = new WeakSet<object>()): T {
  if (!isObject(value) || seen.has(value)) {
    return value;
  }

  seen.add(value);
  for (const key of Reflect.ownKeys(value)) {
    deepFreeze(Reflect.get(value, key), seen);
  }
  return Object.freeze(value);
}

export function immutableCopy<T>(value: T): T {
  return deepFreeze(structuredClone(value));
}
