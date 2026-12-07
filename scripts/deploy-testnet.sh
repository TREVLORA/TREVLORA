#!/usr/bin/env bash
# Build and deploy the Trevlora escrow contract to Stellar Testnet.
#
# Usage: ./scripts/deploy-testnet.sh [admin-identity]
#
# Allowlists Testnet USDC and native XLM (handy for demos without a USDC faucet).
# Writes the contract id to .env.testnet for the web app and examples.
set -euo pipefail
cd "$(dirname "$0")/.."

NETWORK=testnet
ADMIN=${1:-trevlora-admin}
USDC_ISSUER=GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5

if ! stellar keys address "$ADMIN" >/dev/null 2>&1; then
  echo "Creating and funding identity '$ADMIN' with Friendbot..."
  stellar keys generate "$ADMIN" --network "$NETWORK" --fund
fi

stellar contract build --package trevlora-escrow

USDC=$(stellar contract id asset --asset "USDC:$USDC_ISSUER" --network "$NETWORK")
XLM=$(stellar contract id asset --asset native --network "$NETWORK")
# Make sure the asset contracts exist (no-op error if already deployed).
stellar contract asset deploy --asset "USDC:$USDC_ISSUER" --source "$ADMIN" --network "$NETWORK" >/dev/null 2>&1 || true
stellar contract asset deploy --asset native --source "$ADMIN" --network "$NETWORK" >/dev/null 2>&1 || true

CONTRACT_ID=$(stellar contract deploy \
  --wasm target/wasm32v1-none/release/trevlora_escrow.wasm \
  --source "$ADMIN" --network "$NETWORK" \
  -- \
  --admin "$(stellar keys address "$ADMIN")" \
  --allowed_tokens "[\"$USDC\",\"$XLM\"]")

cat > .env.testnet <<ENV
TREVLORA_NETWORK=testnet
TREVLORA_CONTRACT_ID=$CONTRACT_ID
TREVLORA_USDC_CONTRACT=$USDC
TREVLORA_XLM_CONTRACT=$XLM
NEXT_PUBLIC_TREVLORA_CONTRACT_ID=$CONTRACT_ID
ENV

echo
echo "Trevlora escrow deployed: $CONTRACT_ID"
echo "Explorer: https://stellar.expert/explorer/testnet/contract/$CONTRACT_ID"
echo "Saved to .env.testnet"
