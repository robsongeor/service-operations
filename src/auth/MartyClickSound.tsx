import { useEffect, useState } from 'react'
import type { SignedInUserInfo } from './signedInUser'
import { isMartyClickSoundPreview, isMartyClickSoundUser } from './martyClickSoundUser'

const fartSoundUrl = `${import.meta.env.BASE_URL}audio/apebble-fart-3-228243.mp3`

function getDevelopmentPreview() {
  const requested = isMartyClickSoundPreview(window.location.search, import.meta.env.DEV)
  if (!import.meta.env.DEV) return false

  try {
    if (requested) {
      window.sessionStorage.setItem('marty-click-sound-preview', '1')
      return true
    }
    return window.sessionStorage.getItem('marty-click-sound-preview') === '1'
  } catch {
    return requested
  }
}

export default function MartyClickSound({ user }: { user: SignedInUserInfo | null }) {
  const [developmentPreview] = useState(getDevelopmentPreview)
  const enabled = developmentPreview || isMartyClickSoundUser(user)

  useEffect(() => {
    if (!enabled) return

    const preloadedSound = new Audio(fartSoundUrl)
    preloadedSound.preload = 'auto'
    preloadedSound.load()
    const activeSounds = new Set<HTMLAudioElement>()

    const handleClick = () => {
      const sound = preloadedSound.cloneNode(true) as HTMLAudioElement
      sound.volume = 0.82
      sound.playbackRate = 0.92 + Math.random() * 0.16
      activeSounds.add(sound)

      const cleanUp = () => activeSounds.delete(sound)
      sound.addEventListener('ended', cleanUp, { once: true })
      sound.addEventListener('error', cleanUp, { once: true })
      void sound.play().catch(cleanUp)
    }

    document.addEventListener('click', handleClick)
    return () => {
      document.removeEventListener('click', handleClick)
      preloadedSound.pause()
      for (const sound of activeSounds) {
        sound.pause()
      }
      activeSounds.clear()
    }
  }, [enabled])

  return null
}
