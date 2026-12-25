// Adds the user's id to the session type. The import makes this file extend
// next-auth's own types instead of replacing them.
import type { DefaultSession } from "next-auth";

declare module "next-auth" {
  interface Session {
    user: { id: string } & DefaultSession["user"];
  }
}
