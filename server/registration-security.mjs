import { createHash, createHmac, randomBytes, scrypt as callbackScrypt, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import { normalizeContactNumber } from "../shared/phone.mjs";

const scrypt = promisify(callbackScrypt);
const dummyHash = `scrypt$${"00".repeat(16)}$${"00".repeat(64)}`;

export const randomToken = () => randomBytes(32).toString("base64url");
export const digest = (value) => createHash("sha256").update(value).digest("hex");
export const resetSigningKey = (key) => createHmac("sha256", key).update("password-reset").digest();

export async function hashPassword(password) {
  const salt = randomBytes(16).toString("hex");
  const hash = await scrypt(password, salt, 64);
  return `scrypt$${salt}$${hash.toString("hex")}`;
}

export async function verifyPassword(password, storedHash = dummyHash) {
  const [algorithm, salt, encoded] = storedHash.split("$");
  if (algorithm !== "scrypt" || !/^[a-f0-9]{32}$/.test(salt || "") || !/^[a-f0-9]{128}$/.test(encoded || "")) {
    throw new Error("Invalid password hash in database");
  }
  const actual = await scrypt(password, salt, 64);
  return timingSafeEqual(actual, Buffer.from(encoded, "hex"));
}

export function verificationToken(id, nonce, key) {
  const payload = `${id}.${nonce}`;
  return `${payload}.${createHmac("sha256", key).update(payload).digest("base64url")}`;
}

export function validVerificationToken(token, key) {
  const parts = typeof token === "string" ? token.split(".") : [];
  if (parts.length !== 3 || !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(parts[0]) || !/^[A-Za-z0-9_-]{43}$/.test(parts[1]) || !/^[A-Za-z0-9_-]{43}$/.test(parts[2])) return null;
  const expected = verificationToken(parts[0], parts[1], key);
  return timingSafeEqual(Buffer.from(token), Buffer.from(expected)) ? { id: parts[0], nonce: parts[1] } : null;
}

export function validPaymongoSignature(raw, header, secret, live) {
  if (typeof header !== "string") return false;
  const parts = Object.fromEntries(header.split(",").map((part) => part.trim().split("=")));
  if (!/^\d+$/.test(parts.t || "")) return false;
  const timestamp = Number(parts.t);
  if (!Number.isSafeInteger(timestamp) || Math.abs(Date.now() / 1000 - timestamp) > 300) return false;
  const signature = parts[live ? "li" : "te"];
  if (!/^[a-f0-9]{64}$/i.test(signature || "")) return false;
  const expected = createHmac("sha256", secret).update(`${parts.t}.`).update(raw).digest();
  return timingSafeEqual(expected, Buffer.from(signature, "hex"));
}

export function validateRegistration(body, today = new Date()) {
  if (!body || typeof body !== "object") return null;
  const { fullName, email, address, city, country, postalCode = "", phoneCountry, contactNumber, username, birthday, gender, password, accountRole } = body;
  if ([fullName, email, address, city, country, postalCode, phoneCountry, contactNumber, username, birthday, gender, password].some((value) => typeof value !== "string")) return null;
  const name = fullName.trim();
  const normalizedAddress = address.trim();
  const normalizedCity = city.trim();
  const normalizedCountry = country.trim();
  const normalizedPostalCode = postalCode.trim();
  const normalizedContactNumber = normalizeContactNumber(phoneCountry, contactNumber.trim());
  const normalizedEmail = email.trim().toLowerCase();
  const normalizedUsername = username.trim().toLowerCase();
  const [localPart] = normalizedEmail.split("@");
  const invalidAddressText = (value, max) => value.length > max || /[\u0000-\u001f\u007f]/.test(value);
  if (!name || name.length > 200 || !normalizedAddress || invalidAddressText(normalizedAddress, 500) ||
      !normalizedCity || invalidAddressText(normalizedCity, 160) || !normalizedCountry || invalidAddressText(normalizedCountry, 160) ||
      invalidAddressText(normalizedPostalCode, 32) || !normalizedContactNumber ||
      normalizedEmail.length > 254 || localPart.length > 64 || localPart.startsWith(".") || localPart.endsWith(".") || localPart.includes("..") ||
      !/^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(normalizedEmail) ||
      !/^[a-z0-9][a-z0-9._-]{2,63}$/.test(normalizedUsername) || !["male", "female"].includes(gender) || !["client", "talent"].includes(accountRole) ||
      password.length < 12 || password.length > 128 || !/^\d{4}-\d{2}-\d{2}$/.test(birthday)) return null;
  const [year, month, day] = birthday.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  if (year < 1900 || date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null;
  const cutoffYear = today.getUTCFullYear() - 18;
  const cutoffMonth = today.getUTCMonth();
  const cutoffDay = Math.min(today.getUTCDate(), new Date(Date.UTC(cutoffYear, cutoffMonth + 1, 0)).getUTCDate());
  if (date > new Date(Date.UTC(cutoffYear, cutoffMonth, cutoffDay))) return null;
  return { fullName: name, email: normalizedEmail, address: normalizedAddress, city: normalizedCity, country: normalizedCountry, postalCode: normalizedPostalCode, phoneCountry, contactNumber: normalizedContactNumber, username: normalizedUsername, birthday, gender, password, accountRole };
}
