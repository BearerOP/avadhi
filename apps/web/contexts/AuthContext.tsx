"use client"

import { useEffect, useState } from 'react'
import { getSession, SessionContext, SessionProvider, useSession } from 'next-auth/react'
import { api, SIGNED_OUT } from '../lib/api'
import { clearSavedData, rememberedUser } from '../lib/data-cache'
import { confirmSignIn } from '../lib/last-provider'

interface AuthContextProps {
  children: React.ReactNode
}

// A provider counts as "last used" once its sign-in went through: the click is
// remembered when it starts, and kept when a session appears.
function RememberSignIn() {
  const { status } = useSession()

  useEffect(() => {
    if (status === 'authenticated') confirmSignIn()
  }, [status])

  return null
}

/**
 * next-auth says "unauthenticated" when a session is over, but also when it
 * could not ask: no network yet, or a database that is briefly away. For
 * someone who was signed in the API decides. Until it says that the session is
 * over, the one known before stays, and with it the page and what was typed.
 */
function SteadySession({ children }: AuthContextProps) {
  const session = useSession()
  const [last, setLast] = useState<typeof session | null>(null)
  const [over, setOver] = useState(false)
  if (session.status === 'authenticated' && session !== last) {
    setLast(session)
    setOver(false)
  }
  const unsure = session.status === 'unauthenticated' && !over && (last !== null || rememberedUser() !== null)
  const { update } = session

  // Any answer of the API can bring it, also to a tab that nobody comes back to.
  useEffect(() => {
    const end = () => {
      clearSavedData()
      setOver(true)
    }
    window.addEventListener(SIGNED_OUT, end)
    return () => window.removeEventListener(SIGNED_OUT, end)
  }, [])

  useEffect(() => {
    if (!unsure) return
    let left = false
    let timer: ReturnType<typeof setTimeout> | undefined
    const ask = async () => {
      let wait = 10_000
      try {
        await api('/org')
        // Asked again now and then, as next-auth does not once it has said so; asking also renews the session.
        wait = 60_000
        const data = await getSession({ broadcast: false })
        if (left) return
        if (data) setLast({ data, status: 'authenticated', update })
      } catch {
        if (left) return
      }
      timer = setTimeout(ask, wait)
    }
    void ask()
    return () => {
      left = true
      clearTimeout(timer)
    }
  }, [unsure, update])

  const value = over ? { data: null, status: 'unauthenticated' as const, update } : !unsure ? session : (last ?? { data: null, status: 'loading' as const, update })
  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>
}

export function AuthProvider({ children }: AuthContextProps) {
  return (
    <SessionProvider>
      <SteadySession>
        <RememberSignIn />
        {children}
      </SteadySession>
    </SessionProvider>
  )
}
