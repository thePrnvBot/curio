/**
 * FNV-1a 32-bit string hash, returned as 8 lowercase hex digits.
 *
 * A small, dependency-free content hash for cache keys where keeping the
 * full string would be wasteful. Not cryptographic: it only needs to
 * distinguish inputs (for example the code-block token cache, where length
 * plus first/last slices alone could collide).
 */
/** FNV-1a 32-bit offset basis (0x811C9DC5). */
const FNV_OFFSET_BASIS = 2_166_136_261;
/** FNV-1a 32-bit prime (0x01000193). */
const FNV_PRIME = 16_777_619;

export function fnv1a32(input: string): string {
  let hash = FNV_OFFSET_BASIS;
  let index = 0;
  while (index < input.length) {
    const codePoint = input.codePointAt(index) ?? 0;
    // FNV-1a is defined by XOR-mixing each character into the state before
    // the prime multiply. Math.imul keeps the multiply in 32 bits.
    // oxlint-disable-next-line eslint/no-bitwise
    hash = Math.imul(hash ^ codePoint, FNV_PRIME);
    index += codePoint > 65_535 ? 2 : 1;
  }
  // Math.imul yields signed 32-bit values; render as unsigned hex.
  const unsigned = hash < 0 ? hash + 2 ** 32 : hash;
  return unsigned.toString(16).padStart(8, "0");
}
