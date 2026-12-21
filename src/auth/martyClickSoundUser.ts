import type { SignedInUserInfo } from './signedInUser'

export function isMartyClickSoundUser(user: SignedInUserInfo | null | undefined): boolean {
  if (!user) return false

  const firstName = user.displayName.trim().split(/\s+/, 1)[0]?.toLocaleLowerCase()
  const username = user.username?.trim().toLocaleLowerCase()
  const usernameLocalPart = username?.split('@', 1)[0]

  return firstName === 'marty' || usernameLocalPart === 'marty'
}

export function isMartyClickSoundPreview(search: string, isDevelopment: boolean): boolean {
  if (!isDevelopment) return false
  return new URLSearchParams(search).get('testMartySound') === '1'
}
