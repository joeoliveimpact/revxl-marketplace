export type Mood = 'idle' | 'busy' | 'done'
export type LookId = 'green-magic' | 'doom-mask-noir' | 'doom-sorcery' | 'doom-battlement' | 'doom-storm' | 'doom-witches' | 'captain-america' | 'thor' | 'black-panther' | 'loki' | 'thunderbolts' | 'fantastic-four' | 'mutants' | 'scarlet-witch' | 'spider-man' | 'wolverine-deadpool' | 'everyone' | 'hulk'

declare module 'claude-code' {
  interface PluginState {
    'doomsday-theme-pack': { mood: Shaped<Mood>; current: Shaped<LookId>; band: Shaped<boolean>; tick: Shaped<number> }
  }
}
