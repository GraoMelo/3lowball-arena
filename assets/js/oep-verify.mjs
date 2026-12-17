// Real cryptographic verification of OEP public packets in-browser (WebCrypto):
// SHA-256 over JCS canonical signed-content + Ed25519 signature when present.
// Integrity-verified is NOT independently reproduced execution (SPEC-003).
import { canonicalPacketBytes } from "./jcs.mjs";

function b64ToBytes(b64) {
  const bin = atob(String(b64).replace(/\s+/g, ""));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
function b64urlToBytes(s) {
  const b64 = String(s).replace(/-/g, "+").replace(/_/g, "/");
  return b64ToBytes(b64 + "=".repeat((4 - (b64.length % 4)) % 4));
}
function hex(bytes) { return [...bytes].map((b) => b.toString(16).padStart(2, "0")).join(""); }

export async function verifyPacketCrypto(packet) {
  const result = {
    canonicalization: (packet.integrity || {}).canonicalization || null,
    digestClaimed: (packet.integrity || {}).digest_sha256 || null,
    digestComputed: null, digestMatch: null,
    signaturePresent: false, signatureValid: null, signatureError: null,
    computedClass: null, note: "",
  };
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) { result.note = "WebCrypto unavailable in this browser/context."; return result; }
  const bytes = canonicalPacketBytes(packet);
  try {
    result.digestComputed = hex(new Uint8Array(await subtle.digest("SHA-256", bytes)));
    result.digestMatch = result.digestClaimed ? result.digestComputed === result.digestClaimed : null;
  } catch (e) { result.signatureError = `digest failed: ${e.message}`; return result; }

  const sig = (packet.integrity || {}).signature;
  if (sig && typeof sig === "object" && sig.value_b64url && sig.public_key_der_b64) {
    result.signaturePresent = true;
    try {
      const key = await subtle.importKey("spki", b64ToBytes(sig.public_key_der_b64), { name: "Ed25519" }, false, ["verify"]);
      result.signatureValid = await subtle.verify("Ed25519", key, b64urlToBytes(sig.value_b64url), bytes);
    } catch (e) {
      result.signatureValid = null;
      result.signatureError = `Ed25519 unavailable/invalid here: ${e.message}`;
    }
  }
  result.computedClass = result.signatureValid === true ? "E2" : "E1";
  result.note = result.signatureValid === true
    ? "Signature valid over JCS canonical content (integrity-verified; not independent reproduction)."
    : "No valid signature verified — treat as self-reported (E1) regardless of claimed class.";
  return result;
}
