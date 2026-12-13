# apps/api/data

## common-passwords-10plus.txt.gz

Passwords that are rejected at sign-up, claim, reset and change (BUILD_SPEC §9 "common-password list").

- Source: SecLists, `Passwords/Common-Credentials/xato-net-10-million-passwords-1000000.txt`
  (https://github.com/danielmiessler/SecLists, MIT License, Copyright (c) 2018 Daniel Miessler). Retrieved 2026-12-12.
- Processing: kept entries of 10 to 64 characters (Grovyn's minimum length is 10, so shorter entries can never match),
  lower-cased, de-duplicated, original order kept. Result: 117,572 lines.
- Matching is case-insensitive on the whole password.
