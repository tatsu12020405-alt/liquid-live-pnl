#!/usr/bin/env bash
# Builds and deploys the alert worker to Cloudflare, then writes its URL to push.json.
set -euo pipefail
API="https://api.cloudflare.com/client/v4/accounts/${CLOUDFLARE_ACCOUNT_ID}"
AUTH=(-H "Authorization: Bearer ${CLOUDFLARE_API_TOKEN}" -H "Content-Type: application/json")
js(){ node -e "let d='';process.stdin.on('data',c=>d+=c).on('end',()=>{let j={};try{j=JSON.parse(d)}catch(e){};if(j.success===false){console.error(JSON.stringify(j.errors));}process.stdout.write(String(($1)||''))})"; }

mkdir -p dist
cat rv/reversal.js rv/lab.js rv/discover.js rv/engine.js rv/simple.js rv/flow.js worker/main.js | sed -e "s#require('./reversal.js')#null#g" -e "s#require('./discover.js')#null#g" > dist/worker.js

# storage for subscriptions (created once)
KV=$(curl -s "${AUTH[@]}" "$API/storage/kv/namespaces?per_page=100" | js "(j.result||[]).filter(x=>x.title==='liquid-alert-kv').map(x=>x.id)[0]")
if [ -z "$KV" ]; then
  KV=$(curl -s "${AUTH[@]}" -X POST "$API/storage/kv/namespaces" -d '{"title":"liquid-alert-kv"}' | js "j.result&&j.result.id")
fi
[ -n "$KV" ] || { echo "::error::KV namespace could not be created. Check the token permissions (Workers KV Storage: Edit)."; exit 1; }

# the account's workers.dev subdomain (made if the account has none yet)
SUB=$(curl -s "${AUTH[@]}" "$API/workers/subdomain" | js "j.result&&j.result.subdomain")
if [ -z "$SUB" ]; then
  SUB="liquid-$(echo "$CLOUDFLARE_ACCOUNT_ID" | cut -c1-8)"
  curl -s "${AUTH[@]}" -X PUT "$API/workers/subdomain" -d "{\"subdomain\":\"$SUB\"}" >/dev/null || true
  SUB=$(curl -s "${AUTH[@]}" "$API/workers/subdomain" | js "j.result&&j.result.subdomain")
fi
[ -n "$SUB" ] || { echo "::error::workers.dev subdomain missing. Open Workers & Pages in the Cloudflare dashboard once, then rerun."; exit 1; }

cat > wrangler.toml <<TOML
name = "liquid-alert"
main = "dist/worker.js"
compatibility_date = "2024-11-01"
workers_dev = true

[[kv_namespaces]]
binding = "KV"
id = "$KV"

[triggers]
crons = ["* * * * *"]
TOML

npx --yes wrangler@3 deploy --no-bundle
echo "{\"url\":\"https://liquid-alert.${SUB}.workers.dev\"}" > push.json
cat push.json
