import { defineConfig } from "drizzle-kit";

export default defineConfig({
  out: "./drizzle-v2",
  schema: "./db/schema.ts",
  dialect: "sqlite",
});
