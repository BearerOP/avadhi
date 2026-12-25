import type { NextAuthOptions } from "next-auth"
import GoogleProvider from "next-auth/providers/google"
import GitHubProvider from "next-auth/providers/github"
import { PrismaAdapter } from "@auth/prisma-adapter"
import { prismaClient } from "store/client"

// Environment-based configuration
const isProduction = process.env.NODE_ENV === 'production'
const cookieDomain = process.env.AUTH_COOKIE_DOMAIN

export const authOptions: NextAuthOptions = {
  adapter: PrismaAdapter(prismaClient),
  // One email is one account, whichever button is used: signing in with the
  // second provider links it to the account the first one created. next-auth
  // refuses this by default (OAuthAccountNotLinked), because linking trusts the
  // email the provider reports. Google reports only addresses it has verified
  // and GitHub reports the account's primary address. Do not copy the flag to a
  // provider that lets people claim any address.
  providers: [
    GoogleProvider({
      clientId: process.env.GOOGLE_CLIENT_ID!,
      clientSecret: process.env.GOOGLE_CLIENT_SECRET!,
      allowDangerousEmailAccountLinking: true,
    }),
    GitHubProvider({
      clientId: process.env.GITHUB_CLIENT_ID!,
      clientSecret: process.env.GITHUB_CLIENT_SECRET!,
      // GitHub now returns its issuer ("iss") with the sign-in response, and
      // the OAuth library rejects a response that names an issuer when none is
      // set here ("issuer must be configured on the issuer", shown to the
      // visitor as error=OAuthCallback). next-auth sets this itself from
      // 4.24.15; it is spelled out so the installed 4.24.11 works too. The
      // value is the one GitHub publishes at
      // https://github.com/login/oauth/.well-known/openid-configuration
      issuer: "https://github.com/login/oauth",
      allowDangerousEmailAccountLinking: true,
    }),
  ],
  pages: {
    signIn: '/', // Custom sign-in page
  },
  // Cookies stay on the site's own host, which is all the app needs: the
  // browser reaches the API through this site's /api/v1 proxy. Set
  // AUTH_COOKIE_DOMAIN (for example ".example.com") only when the API is called
  // directly on a sibling subdomain.
  ...(isProduction && cookieDomain && {
    cookies: {
      sessionToken: {
        name: '__Secure-next-auth.session-token',
        options: {
          domain: cookieDomain,
          path: '/',
          httpOnly: true,
          secure: true,
          sameSite: 'lax'
        }
      },
      callbackUrl: {
        name: '__Secure-next-auth.callback-url',
        options: {
          domain: cookieDomain,
          path: '/',
          httpOnly: true,
          secure: true,
          sameSite: 'lax'
        }
      },
      csrfToken: {
        name: '__Host-next-auth.csrf-token',
        options: {
          path: '/',
          httpOnly: true,
          secure: true,
          sameSite: 'lax'
        }
      }
    }
  }),
  callbacks: {
    async signIn({ user, account, profile }: any) {
      // Simply allow sign-in - let PrismaAdapter handle everything
      return true;
    },

    async session({ session, user }: any) {
      // Minimal session callback - just add user ID
      if (session?.user && user?.id) {
        session.user.id = user.id;
      }
      return session;
    },
  },
  session: {
    strategy: "database",
  },
  secret: process.env.NEXTAUTH_SECRET,
}