#!/usr/bin/env node
// Runs agentree's browser helpers in the user's own Safari (macOS), where they sign in once.
// Doc: skills/research-method/browser.md. bin/chrome.mjs does the same in Chrome.
// Usage:
//   safari.mjs open URL [--timeout S]                   open URL in the agent's own Safari window (made on first
//                                                       use; one tab per site), wait for it to load
//   safari.mjs run SITE CODE [--host H] [--timeout S]   load browser/page.js and browser/SITE.js in the SITE tab
//                                                       if needed, run CODE there, print the result. Looks in the
//                                                       agent's window first, then the user's tabs
//   safari.mjs run SITE - | --file F                    CODE from stdin or a file
//   safari.mjs wait SITE ID [--timeout S]               keep waiting for a job that ran past --timeout
//   safari.mjs tabs                                     Safari's tabs (site only)
//   safari.mjs close                                    close this session's window (its agentree tabs)
//   safari.mjs cleanup [--idle HOURS]                   close the windows of sessions that have ended, and with
//                                                       --idle, of sessions that haven't used theirs for that long
// CODE is a function body: `await` and `return` work, e.g. 'return await agentree.anc.trees()'.
// SITE: ancestry, antenati, ellisisland, familysearch, findagrave, findmypast, fold3, matricula, nara, newspapers, nycvital, slavevoyages; or page (page.js only, needs --host).
import { safari } from '../lib/safari.mjs';
import { cli } from '../lib/tabscli.mjs';

cli(safari());
