#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
PROFILE="$HOME/.llm_lab16"
PG_CONTAINER="${PG_CONTAINER:-pg16}"
NETWORK="${LITELLM_DOCKER_NETWORK:-lab16}"
IMAGE="ghcr.io/berriai/litellm:v1.106.6"
APP_PROFILE="$HOME/.llm_litellm"
ANALYZER_PROFILE="$HOME/.llm_litellm_code_analyzer"

cd "$ROOT"

if [[ ! -f "$PROFILE" ]]; then
  printf 'Profilul lipseste: %s\nCreeaza-l conform README.md si ruleaza din nou.\n' "$PROFILE" >&2
  exit 1
fi

if ! command -v colima >/dev/null 2>&1; then
  echo "Colima nu este instalat sau nu este in PATH." >&2
  exit 1
fi

colima start >/dev/null
docker context use colima >/dev/null

if ! command -v docker >/dev/null 2>&1 || ! docker info >/dev/null 2>&1; then
  echo "Docker nu se poate conecta la Colima. Verifica instalarea Colima si reincearca." >&2
  exit 1
fi

if ! docker inspect "$PG_CONTAINER" >/dev/null 2>&1; then
  printf 'Containerul Postgres "%s" nu exista. Creeaza-l conform README.md.\n' "$PG_CONTAINER" >&2
  exit 1
fi

docker start "$PG_CONTAINER" >/dev/null
docker network inspect "$NETWORK" >/dev/null 2>&1 || docker network create "$NETWORK" >/dev/null
attached="$(docker network inspect "$NETWORK" --format '{{range .Containers}}{{.Name}} {{end}}')"
case " $attached " in
  *" $PG_CONTAINER "*) ;;
  *) docker network connect "$NETWORK" "$PG_CONTAINER" >/dev/null ;;
esac
source "$PROFILE"

if [[ -z "${DATABASE_URL:-}" ]]; then
  echo "DATABASE_URL lipseste din $PROFILE." >&2
  exit 1
fi

ready=0
for _ in {1..30}; do
  if docker exec "$PG_CONTAINER" pg_isready -U curs -d postgres >/dev/null 2>&1; then
    ready=1
    break
  fi
  sleep 1
done

if [[ "$ready" != 1 ]]; then
  echo "Postgres nu a devenit disponibil in 30 de secunde." >&2
  exit 1
fi

db_exists=0
if docker exec "$PG_CONTAINER" psql -U curs -d postgres -Atqc \
  "SELECT 1 FROM pg_database WHERE datname = 'litellm'" | grep -qx 1; then
  db_exists=1
fi

if [[ "$db_exists" != 1 ]]; then
  echo "Prima pornire: generez chei master si salt noi si creez baza LiteLLM."
  tmp_profile="$(mktemp "${PROFILE}.XXXXXX")"
  trap 'rm -f "$tmp_profile"' EXIT
  awk '!/^export LITELLM_MASTER_KEY=/ && !/^export LITELLM_SALT_KEY=/' "$PROFILE" > "$tmp_profile"
  printf '%s\n' \
    "export LITELLM_MASTER_KEY=sk-master-$(openssl rand -hex 32)" \
    "export LITELLM_SALT_KEY=sk-salt-$(openssl rand -hex 32)" >> "$tmp_profile"
  chmod 600 "$tmp_profile"
  mv "$tmp_profile" "$PROFILE"
  trap - EXIT
  docker exec "$PG_CONTAINER" createdb -U curs litellm
  source "$PROFILE"
else
  if [[ -z "${LITELLM_MASTER_KEY:-}" || -z "${LITELLM_SALT_KEY:-}" ]]; then
    echo "Baza litellm exista, dar cheile lipsesc din $PROFILE; nu regenerez salt-ul, ca sa nu pierzi accesul la cheile criptate." >&2
    exit 1
  fi
  echo "Baza LiteLLM exista; pastrez cheile master si salt existente."
fi

if [[ -f "$HOME/.llm_claude" ]]; then
  source "$HOME/.llm_claude"
elif [[ -f "$HOME/.llm_anthropic" ]]; then
  source "$HOME/.llm_anthropic"
fi

if [[ -z "${ANTHROPIC_API_KEY:-}" ]]; then
  printf 'Cheia Anthropic nu este setata. Introdu-o aici (nu se afiseaza): ' >&2
  IFS= read -r -s ANTHROPIC_API_KEY
  printf '\n' >&2
fi

if [[ -z "${ANTHROPIC_API_KEY:-}" ]]; then
  echo "Cheia Anthropic este obligatorie pentru configuratia LiteLLM curenta." >&2
  exit 1
fi
export ANTHROPIC_API_KEY

BAZA_LITELLM="${LITELLM_DATABASE_URL:-postgresql://curs:curs@${PG_CONTAINER}:5432/litellm}"

docker rm -f litellm >/dev/null 2>&1 || true
docker run -d --name litellm -p 4000:4000 \
  --network "$NETWORK" \
  -v "$ROOT/litellm:/app/litellm" \
  -e ANTHROPIC_API_KEY -e GOOGLE_API_KEY \
  -e LITELLM_MASTER_KEY -e LITELLM_SALT_KEY \
  -e DATABASE_URL="$BAZA_LITELLM" \
  "$IMAGE" \
  --config /app/litellm/config.yaml >/dev/null

ready=0
for _ in {1..60}; do
  if curl --fail --silent http://localhost:4000/health/liveliness >/dev/null 2>&1; then
    ready=1
    break
  fi
  if [[ "$(docker inspect -f '{{.State.Running}}' litellm 2>/dev/null || true)" != true ]]; then
    break
  fi
  sleep 1
done

if [[ "$ready" != 1 ]]; then
  echo "LiteLLM nu a devenit disponibil. Ultimele loguri:" >&2
  docker logs --tail 80 litellm >&2 || true
  exit 1
fi

write_app_profile() {
  local destination="$1"
  local key="$2"
  local temporary
  temporary="$(mktemp "${destination}.XXXXXX")"
  {
    printf '%s\n' \
      'export LLM_PROVIDER=openai' \
      'export OPENAI_BASE_URL=http://localhost:4000/v1' \
      "export OPENAI_API_KEY=$(printf '%q' "$key")" \
      'export OPENAI_MODEL=redactie-ieftin' \
      'unset MODEL_IEFTIN' \
      'export LLM_MAX_RETRIES=0'
  } > "$temporary"
  chmod 600 "$temporary"
  mv "$temporary" "$destination"
}

if [[ -e "$APP_PROFILE" && -e "$ANALYZER_PROFILE" ]]; then
  echo "Profilurile aplicatiei exista deja; nu generez chei duplicate."
elif [[ -e "$APP_PROFILE" || -e "$ANALYZER_PROFILE" ]]; then
  echo "Exista doar unul dintre profilurile LiteLLM. Nu generez chei noi ca sa evit duplicatele." >&2
  echo "Verifica manual: $APP_PROFILE si $ANALYZER_PROFILE" >&2
  exit 1
else
  echo "Creez cheile virtuale pentru redactie (buget 2 USD) si Code Analyzer (buget 0.05 USD)."
  auth=(-H "Authorization: Bearer $LITELLM_MASTER_KEY" -H "Content-Type: application/json")
  redactie_json="$(curl --fail --silent --show-error http://localhost:4000/key/generate "${auth[@]}" \
    -d '{"models":["redactie-ieftin"],"max_budget":2,"budget_duration":"30d","metadata":{"consumator":"redactia"}}')"
  analyzer_json="$(curl --fail --silent --show-error http://localhost:4000/key/generate "${auth[@]}" \
    -d '{"models":["redactie-ieftin"],"max_budget":0.05,"budget_duration":"30d","metadata":{"consumator":"code-analyzer"}}')"
  redactie_key="$(printf '%s' "$redactie_json" | node -e 'let s="";process.stdin.on("data",d=>s+=d);process.stdin.on("end",()=>{const v=JSON.parse(s);if(!v.key)process.exit(1);process.stdout.write(v.key)})')"
  analyzer_key="$(printf '%s' "$analyzer_json" | node -e 'let s="";process.stdin.on("data",d=>s+=d);process.stdin.on("end",()=>{const v=JSON.parse(s);if(!v.key)process.exit(1);process.stdout.write(v.key)})')"
  write_app_profile "$APP_PROFILE" "$redactie_key"
  write_app_profile "$ANALYZER_PROFILE" "$analyzer_key"
fi

echo "LiteLLM este disponibil la http://localhost:4000."
echo "Profil redactie: $APP_PROFILE"
echo "Profil Code Analyzer: $ANALYZER_PROFILE"
echo "Porneste aplicatia cu: source ~/.llm_lab16 && source ~/.llm_litellm && pnpm dev"
echo "Cheile master si salt sunt salvate in $PROFILE; nu publica acel fisier."