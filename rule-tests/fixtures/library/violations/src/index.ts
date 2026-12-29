import { Text } from "@forge/ui";
import { storage } from "@forge/api";

let cachedValue: unknown;

export async function readValue(password: string) {
  console.log("password:", password);
  cachedValue = await storage.get("value");
  return { Text, cachedValue };
}
