import { defineFunction } from "@aws-amplify/backend";

export const fetchRates = defineFunction({
  name: "fetch-rates",
  entry: "./handler.ts",
  timeoutSeconds: 120,
  memoryMB: 512,
});
