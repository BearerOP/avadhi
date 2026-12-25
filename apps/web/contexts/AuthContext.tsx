"use client"

import { useEffect } from 'react'
import { SessionProvider, useSession } from 'next-auth/react'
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

export function AuthProvider({ children }: AuthContextProps) {
  return (
    <SessionProvider>
      <RememberSignIn />
      {children}
    </SessionProvider>
  )
}
