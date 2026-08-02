import { create } from 'zustand'
import { persist } from 'zustand/middleware'

interface SetupGuideState {
  dismissed: boolean
  setDismissed: (dismissed: boolean) => void
}

export const useSetupGuideStore = create<SetupGuideState>()(
  persist(
    (set) => ({
      dismissed: false,
      setDismissed: (dismissed) => set({ dismissed }),
    }),
    { name: 'zipstation-setup-guide' }
  )
)
