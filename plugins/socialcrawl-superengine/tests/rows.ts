// Rows with a drawer (0.5.1): the name's Button is `open-<key>`, Run is `<key>`, and the drawer's Box is `drawer-<key>`.

export const isOpen = async (ui: any, key: string) => !!(await ui.find({ key: `drawer-${key}` }))

/** Opens a row that has a drawer; an open one stays open, and a row without one is left alone. */
export async function openRow(ui: any, key: string) {
  if (!(await isOpen(ui, key)) && (await ui.find({ key: `open-${key}` }))) await ui.press({ key: `open-${key}` })
}

/** Types into the open row's boxes in order; a surface with no box (mobile) is left as it is. */
export async function fillRow(ui: any, key: string, ...texts: (string | undefined)[]) {
  await openRow(ui, key)
  const boxes = await ui.findAll({ type: 'Input' })
  for (const [i, text] of texts.entries()) if (text !== undefined && boxes[i]) await ui.input({ key: boxes[i].props.key, text, kind: 'change' })
}

/** The name and price on a row's opening Button, without its marker: `Name · price` as text, `Name, price` when drawn. */
export const rowName = async (ui: any, key: string) => (await ui.find({ type: 'Button', key: `open-${key}` }))?.props.label.replace(/^[▸▾] /, '')
