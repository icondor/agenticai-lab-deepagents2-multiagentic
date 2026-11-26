#!/usr/bin/env bash
# litellm/chei.sh
#
# Cheile virtuale, cu master key (demo4):
#   bash litellm/chei.sh creeaza          doua chei: redactia (2 $) si code-analyzer (0,05 $)
#   bash litellm/chei.sh info sk-...      cat a cheltuit o cheie
#   bash litellm/chei.sh sterge sk-...    revoca o cheie; celelalte merg mai departe
#
# Din raspunsul lui «creeaza», copiezi campul "key" in OPENAI_API_KEY, in
# ~/.llm_litellm (vezi litellm/llm_litellm.exemplu).

set -euo pipefail
: "${LITELLM_MASTER_KEY:?Exporta LITELLM_MASTER_KEY}"
GW="${GATEWAY:-http://localhost:4000}"
AUTH=(-H "Authorization: Bearer $LITELLM_MASTER_KEY" -H "Content-Type: application/json")

case "${1:-}" in
  creeaza)
    echo "--- cheia redactiei: buget 2 dolari, resetat la 30 de zile"
    curl -s "$GW/key/generate" "${AUTH[@]}" \
      -d '{"models": ["redactie-ieftin"], "max_budget": 2, "budget_duration": "30d", "metadata": {"consumator": "redactia"}}'
    echo
    echo "--- cheia Code Analyzer-ului: buget 5 centi, ca sa-l depasim in demo"
    curl -s "$GW/key/generate" "${AUTH[@]}" \
      -d '{"models": ["redactie-ieftin"], "max_budget": 0.05, "budget_duration": "30d", "metadata": {"consumator": "code-analyzer"}}'
    echo
    ;;
  info)
    curl -s "$GW/key/info?key=${2:?da cheia}" "${AUTH[@]}"
    echo
    ;;
  sterge)
    curl -s "$GW/key/delete" "${AUTH[@]}" -d "{\"keys\": [\"${2:?da cheia}\"]}"
    echo
    ;;
  *)
    echo "Folosire: bash litellm/chei.sh creeaza | info <cheie> | sterge <cheie>"
    exit 1
    ;;
esac
