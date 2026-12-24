#!/usr/bin/env node
// print-node.mjs: prints the code of one node of n8n-signer.workflow.json, to paste over that node in a live signer
// (README.md, "Updating a live signer"). It holds no key, token or client value: those are in the Signer config node.
//   node signer/print-node.mjs "Store card"
import fs from 'node:fs';

const w = JSON.parse(fs.readFileSync(new URL('./n8n-signer.workflow.json', import.meta.url), 'utf8'));
const code = w.nodes.find((n) => n.name === process.argv[2] && n.name !== 'Signer config')?.parameters.jsCode;
if (!code) { console.error('usage: node signer/print-node.mjs "Store card" (a Code node of the template; never Signer config, which holds an install\'s own values)'); process.exitCode = 2; } else console.log(code);
