import { getCountries, getCountryCallingCode, parsePhoneNumberFromString } from "libphonenumber-js";

const countries = new Set(getCountries());

export function normalizeContactNumber(country, number) {
  if (!countries.has(country) || typeof number !== "string" ||
      number.length > 40 || !/^\+?[0-9().\s-]+$/.test(number)) return null;
  const parsed = parsePhoneNumberFromString(number, country);
  if (!parsed || !parsed.isPossible() || parsed.countryCallingCode !== getCountryCallingCode(country)) return null;
  return parsed.number;
}
