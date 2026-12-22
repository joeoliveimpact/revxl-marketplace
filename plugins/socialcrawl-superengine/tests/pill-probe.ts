/** Probe the kit's own desktop constructors, independently of the pane under test. */
export async function drawsPills($: any, on: any, props: unknown, surface = 'desktop'): Promise<boolean> {
  if (surface !== 'desktop') return false
  const requestId = 'pill-probe'
  on('ui.render', { component: 'Pane', requestId }, (host: any, event: any) => {
    const { Box, Button, Text } = host.ui.resolve(event)
    const child = Box({ children: [Text({ children: ['probe'] })] })
    try {
      Button({ key: 'probe', label: 'probe', plain: true, onPress: () => {}, children: [child] })
    } catch (error) {
      if (!String(error).includes('holds strings and Text, not <Box>')) throw error
      return Text({ children: ['plain'] })
    }
    return Text({ children: ['drawn'] })
  })
  const tree = await $.ui.render({ component: 'Pane', requestId, surface: 'desktop', props })
  const result = tree?.children?.[0]
  if (result !== 'drawn' && result !== 'plain') throw new Error('Desktop Button probe did not return a result')
  return result === 'drawn'
}
