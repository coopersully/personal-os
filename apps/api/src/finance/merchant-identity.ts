export function titleCaseMerchant(value: string) {
  return value
    .toLowerCase()
    .replace(/\b\w/g, (letter) => letter.toUpperCase())
    .replace(/\b(Usa|Llc|Inc|Ny|Ca)\b/g, (word) => word.toUpperCase());
}

export { financeBillMerchantKey as normalizedMerchant } from "@personal-os/domain";
