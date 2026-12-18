export type GlowDoc = { path: string; stamp: string }

declare module 'claude-code' {
  interface PluginState {
    'glow-pane': { doc: Shaped<GlowDoc> }
  }
}
