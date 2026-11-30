import { createHash } from "node:crypto";
import {
  SimulationInputError,
  type CanonicalSnapshot,
} from "./simulation.contracts.js";

function normalize(value: unknown, path: string, seen: Set<object>): unknown {
  if (
    value === null ||
    typeof value === "string" ||
    typeof value === "boolean"
  ) {
    return value;
  }

  if (typeof value === "number") {
    if (!Number.isFinite(value)) {
      throw new SimulationInputError("NON_FINITE_NUMBER", `Non-finite number at ${path}.`);
    }
    return Object.is(value, -0) ? 0 : value;
  }

  if (typeof value !== "object") {
    throw new SimulationInputError("UNSUPPORTED_VALUE", `Unsupported value at ${path}.`);
  }

  if (seen.has(value)) {
    throw new SimulationInputError("CYCLIC_VALUE", `Circular reference at ${path}.`);
  }

  seen.add(value);
  try {
    if (Array.isArray(value)) {
      return value.map((item, index) => normalize(item, `${path}[${index}]`, seen));
    }

    const prototype = Object.getPrototypeOf(value);
    if (prototype !== Object.prototype && prototype !== null) {
      throw new SimulationInputError("NON_PLAIN_OBJECT", `Non-plain object at ${path}.`);
    }

    const source = value as Record<string, unknown>;
    const result: Record<string, unknown> = {};
    for (const key of Object.keys(source).sort()) {
      result[key] = normalize(source[key], `${path}.${key}`, seen);
    }
    return result;
  } finally {
    seen.delete(value);
  }
}

function deepFreeze<T>(value: T): T {
  if (value !== null && typeof value === "object" && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const child of Object.values(value as Record<string, unknown>)) {
      deepFreeze(child);
    }
  }
  return value;
}

/**
 * Canonical JSON deliberately distinguishes an absent property from a
 * property whose value is null. Unsupported JavaScript values are rejected
 * instead of being silently omitted by JSON.stringify.
 */
export function createCanonicalSnapshot<T>(input: T): CanonicalSnapshot<T> {
  const normalized = normalize(input, "$", new Set()) as T;
  const canonicalJson = JSON.stringify(normalized);
  const sha256 = createHash("sha256").update(canonicalJson, "utf8").digest("hex");

  return {
    value: deepFreeze(normalized),
    canonicalJson,
    sha256,
  };
}

export function verifyCanonicalSnapshot<T>(
  snapshot: CanonicalSnapshot<T>
): boolean {
  const actual = createHash("sha256")
    .update(snapshot.canonicalJson, "utf8")
    .digest("hex");
  return actual === snapshot.sha256;
}
