#!/usr/bin/env bash
# Keep the escrow contract's storage from expiring: extends the contract instance, every escrow
# and every allowlisted token. Safe to run by anyone and at any time: the calls need no
# signature from a party and change nothing but expiry times. The source account only pays fees.
#
# Usage: CONTRACT_ID=C... ./scripts/keeper.sh [source-identity] [network]
#   FROM=<id>   start at this escrow id (default 1; use the lowest still-open id to save fees)
#   TOKENS="C.. C.." allowlisted token contract ids to keep alive (default: none)
#
# Run it at least every 30 days (see docs/operations.md). It stops at the first failure of the
# instance-level call, and reports escrows it could not extend without stopping.
set -euo pipefail

: "${CONTRACT_ID:?set CONTRACT_ID to the escrow contract id}"
SOURCE=${1:-trevlora-admin}
NETWORK=${2:-testnet}
FROM=${FROM:-1}
inv() { stellar contract invoke --id "$CONTRACT_ID" --source "$SOURCE" --network "$NETWORK" -- "$@"; }

COUNT=$(inv escrow_count | tr -d '"[:space:]')
echo "Contract has $COUNT escrows; extending $FROM..$COUNT"

failed=0
for ((id = FROM; id <= COUNT; id++)); do
  if inv extend_ttl --escrow_id "$id" >/dev/null 2>&1; then
    echo "escrow $id: extended"
  else
    echo "escrow $id: FAILED (archived? restore it first, see docs/operations.md)" >&2
    failed=$((failed + 1))
  fi
done

for token in ${TOKENS:-}; do
  listed=$(inv extend_token --token "$token" | tr -d '"[:space:]')
  echo "token $token: listed=$listed"
done

echo "Done. $failed escrow(s) could not be extended."
[ "$failed" -eq 0 ]
