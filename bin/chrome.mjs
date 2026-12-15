#!/usr/bin/env node
// Runs agentree's browser helpers in the user's own Google Chrome (macOS), like bin/safari.mjs does in
// Safari. Doc: skills/research-method/browser.md. Once per Mac: Chrome's View > Developer >
// "Allow JavaScript from Apple Events".
// Usage: the same as safari.mjs:
//   chrome.mjs open URL [--timeout S]
//   chrome.mjs run SITE CODE|-|--file F [--host H] [--timeout S]
//   chrome.mjs wait SITE ID [--timeout S]
//   chrome.mjs tabs
//   chrome.mjs close
//   chrome.mjs cleanup [--idle HOURS]
import { chrome } from '../lib/chrome.mjs';
import { cli } from '../lib/tabscli.mjs';

cli(chrome());
