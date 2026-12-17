// RFC 8785 (JCS) canonicalization + OEP signed-content extraction.
// Mirrors Core src/lowball/evidence/oep.py: _signed_content / canonical_bytes.
export function canonicalizeJCS(value) {
  if (value === null) return "null";
  if (typeof value === "number") {
    if (!Number.isFinite(value)) throw new Error("non-finite number");
    return Object.is(value, -0) ? "0" : JSON.stringify(value);
  }
  if (typeof value === "string" || typeof value === "boolean") return JSON.stringify(value);
  if (Array.isArray(value)) return "[" + value.map(canonicalizeJCS).join(",") + "]";
  if (typeof value === "object") {
    const keys = Object.keys(value).sort();
    return "{" + keys.map((k) => JSON.stringify(k) + ":" + canonicalizeJCS(value[k])).join(",") + "}";
  }
  throw new Error(`unsupported type ${typeof value}`);
}

export function signedContent(packet) {
  const content = structuredClone(packet);
  const integrity = content.integrity;
  if (integrity && typeof integrity === "object" && !Array.isArray(integrity)) {
    delete integrity.digest_sha256;
    delete integrity.signature;
    if (!integrity.commitments) delete integrity.commitments;
    if (!integrity.salt) delete integrity.salt;
    if (!Object.keys(integrity).length) delete content.integrity;
  }
  return content;
}

export function canonicalPacketBytes(packet) {
  return new TextEncoder().encode(canonicalizeJCS(signedContent(packet)));
}
