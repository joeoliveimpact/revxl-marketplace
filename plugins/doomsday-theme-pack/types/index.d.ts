export type Mood = 'idle' | 'busy' | 'done'
export type LookId = 'sw-battle' | 'sw-doom' | 'sw-witches' | 'sw-cap' | 'sw-thor' | 'sw-loki' | 'sw-mutants' | 'sw-cyclops' | 'sw-wanda' | 'sw-hulk' | 'sw-spidey' | 'sw-wd' | 'sw-ff' | 'sw-thunderbolts' | 'ink-doom' | 'ink-hulk' | 'ink-spidey' | 'ink-wanda' | 'noir-doom' | 'noir-panther' | 'pencil-panther' | 'pencil-ff' | 'green-magic' | 'doom-mask-noir' | 'scarlet-witch' | 'hulk' | 'cyclops' | 'sw-wd-live' | 'sw-thor-live' | 'sw-wanda-live' | 'sw-doom-live' | 'sw-loki-live'

declare module 'claude-code' {
  interface PluginState {
    'doomsday-theme-pack': { mood: Shaped<Mood>; current: Shaped<LookId>; band: Shaped<boolean>; tick: Shaped<number> }
  }
}
