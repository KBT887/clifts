# Security policy

C' Lifts keeps your training log on your own device. It has no accounts and no server-side database. The one server part is the feedback relay in `functions/api/feedback.ts`.

## What the privacy lock does, and does not do

The App & Body lock hides the app when you hand over your phone. It is a UI gate backed by a salted passcode hash or a platform passkey, **not disk encryption**: the training log, measurements, notes and progress photos stay in this device's IndexedDB and native vault in plain form. Anyone with full file access to the device, or a copy of its app data, can read them without the passcode. Do not rely on it against someone who can extract app files.

## Reporting a problem

Please do not open a public issue for a security problem.

- Preferred: use **Report a vulnerability** on this repository's Security tab (GitHub private vulnerability reporting).
- Or email **security@ghostaistudio.dev**.

Say what you found, how to reproduce it, and what it could affect. You will get a reply within 7 days. Please give us a reasonable time to fix it before you talk about it publicly.

## Supported versions

Only the version live at https://clifts.ghostaistudio.dev gets fixes.
