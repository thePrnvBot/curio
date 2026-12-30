const FNV_OFFSET_BASIS = 2_166_136_261;

const FNV_PRIME = 16_777_619;

export function fnv1a32(input: string) {
  let hash = FNV_OFFSET_BASIS;
  let index = 0;

  while (index < input.length) {
    const codePoint = input.codePointAt(index) ?? 0;
    // oxlint-disable-next-line eslint/no-bitwise
    hash = Math.imul(hash ^ codePoint, FNV_PRIME);
    index += codePoint > 65_535 ? 2 : 1;
  }

  const unsigned = hash < 0 ? hash + 2 ** 32 : hash;

  return unsigned.toString(16).padStart(8, "0");
}
