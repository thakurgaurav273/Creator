#!/usr/bin/env bash
# Post-deploy smoke check (BUILD_SPEC §18.12). Read-only: it only does GET requests and changes nothing.
#   scripts/post-deploy-smoke.sh https://creator.grovyn.in https://console.grovyn.in [expected-version]
set -u
WEB="${1:?usage: post-deploy-smoke.sh WEB_URL ADMIN_URL [expected-version]}"
ADMIN="${2:?usage: post-deploy-smoke.sh WEB_URL ADMIN_URL [expected-version]}"
WANT="${3:-}"
fail=0
check() { # name, url, [grep pattern in body]
  local name="$1" url="$2" pat="${3:-}" body code
  body=$(curl -sS -m 15 -w '\n%{http_code}' "$url") || { echo "FAIL  $name (no answer)"; fail=1; return; }
  code=${body##*$'\n'}; body=${body%$'\n'*}
  if [ "$code" != "200" ]; then echo "FAIL  $name -> HTTP $code"; fail=1; return; fi
  if [ -n "$pat" ] && ! printf '%s' "$body" | grep -q "$pat"; then echo "FAIL  $name (missing: $pat)"; fail=1; return; fi
  echo "ok    $name"
}
check "web healthz"            "$WEB/healthz"
check "web readyz (database)"  "$WEB/readyz"
check "admin readyz"           "$ADMIN/readyz"
check "web session endpoint"   "$WEB/api/v1/auth/session"
check "admin csrf endpoint"    "$ADMIN/api/v1/auth/csrf"
check "public reference data"  "$WEB/api/v1/public/reference"
check "directory"              "$WEB/api/v1/public/creators"
check "sitemap"                "$WEB/sitemap.xml" "<urlset"
check "landing page"           "$WEB/" "Grovyn"
check "admin console shell"    "$ADMIN/" "<div id=\"root\">"
if [ -n "$WANT" ]; then
  got=$(curl -sS -m 15 "$WEB/healthz" | sed -n 's/.*"version":"\([^"]*\)".*/\1/p')
  if [ "$got" = "$WANT" ]; then echo "ok    version $got"; else echo "FAIL  version: running '$got', expected '$WANT'"; fail=1; fi
fi
[ "$fail" = 0 ] && echo "smoke check passed" || { echo "smoke check FAILED"; exit 1; }
