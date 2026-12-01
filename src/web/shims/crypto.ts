import { sha1 } from "@noble/hashes/legacy.js";
import { sha256 } from "@noble/hashes/sha2.js";

type Algorithm = "sha1" | "sha256";

export function createHash(algorithm: string) {
  const hash = algorithm === "sha256" ? sha256.create() : sha1.create();
  return {
    update(value: string | Uint8Array) {
      hash.update(typeof value === "string" ? new TextEncoder().encode(value) : value);
      return this;
    },
    digest(encoding?: string): string | Uint8Array {
      const bytes = hash.digest();
      return encoding === "hex"
        ? [...bytes].map((byte) => byte.toString(16).padStart(2, "0")).join("")
        : bytes;
    },
  };
}

export function randomUUID(): string {
  return crypto.randomUUID();
}

export type HashAlgorithm = Algorithm;
