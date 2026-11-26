#!/usr/bin/env bash
# litellm/porneste.sh
#
# Porneste gateway-ul LiteLLM in Docker, pe portul 4000.
# Ruleaza-l din radacina proiectului, DUPA source pe profilele cu chei:
#   source ~/.llm_anthropic        # ANTHROPIC_API_KEY
#   source ~/.llm_gemini           # GOOGLE_API_KEY (optional, pentru alt provider)
#   export LITELLM_MASTER_KEY=sk-master-...   # cheia de administrare, incepe cu sk-
#   export LITELLM_SALT_KEY=sk-salt-...       # cripteaza cheile in baza; NU o mai schimba
#   bash litellm/porneste.sh
#
# -e NUME fara valoare = copiaza variabila NUME din shell-ul tau in container.
#
# LiteLLM si Postgres intra pe aceeasi retea Docker; containerul Postgres
# este accesibil la numele sau, inclusiv in Colima.
#
# VERSIUNEA: tag exact, din imaginea oficiala. Pachetul litellm de pe PyPI,
# versiunile 1.82.7 si 1.82.8 (24 martie 2026), fura variabilele de mediu;
# imaginea Docker oficiala nu a fost afectata.
# v1.106.6 (28 oct 2026): stabila, aceeasi versiune cu care s-a verificat
# lib/llm.ts prin gateway (pip, 2 nov). Linia LTS e 1.108.x (tag «lts»);
# nu folosim «latest», care se muta singur la fiecare release.
#
# BAZA DE DATE SEPARATA (citit in documentatia LiteLLM, 22 nov): LiteLLM isi
# gestioneaza singur schema cu Prisma si, la unele porniri sau la un rollback
# de imagine, sterge tabelele pe care nu le cunoaste. In aceeasi baza cu
# aplicatia, ar putea sterge note, programari si checkpoint-urile. De aceea:
# acelasi server Postgres, dar baza «litellm», nu «curs».

set -euo pipefail

: "${LITELLM_MASTER_KEY:?Exporta LITELLM_MASTER_KEY (incepe cu sk-)}"
: "${LITELLM_SALT_KEY:?Exporta LITELLM_SALT_KEY (incepe cu sk-; nu o mai schimba dupa prima pornire)}"
: "${ANTHROPIC_API_KEY:?Fa source pe profilul Anthropic}"

IMAGINE="ghcr.io/berriai/litellm:v1.106.6"
# Adresa bazei vazuta din container, prin DNS-ul retelei Docker.
PG_CONTAINER="${PG_CONTAINER:-pg16}"
NETWORK="${LITELLM_DOCKER_NETWORK:-lab16}"
BAZA_LITELLM="${LITELLM_DATABASE_URL:-postgresql://curs:curs@${PG_CONTAINER}:5432/litellm}"

docker network inspect "$NETWORK" >/dev/null 2>&1 || docker network create "$NETWORK" >/dev/null
attached="$(docker network inspect "$NETWORK" --format '{{range .Containers}}{{.Name}} {{end}}')"
case " $attached " in
  *" $PG_CONTAINER "*) ;;
  *) docker network connect "$NETWORK" "$PG_CONTAINER" >/dev/null ;;
esac

# O singura data: baza separata. Postgres-ul din curs ruleaza in containerul
# pg16 (vezi ~/.llm_lab16); daca al tau are alt nume: PG_CONTAINER=nume.
docker exec "$PG_CONTAINER" createdb -U curs litellm 2>/dev/null \
  && echo "Baza litellm creata." || echo "Baza litellm exista deja (sau creeaz-o manual: createdb litellm)."

docker rm -f litellm >/dev/null 2>&1 || true
docker run -d --name litellm -p 4000:4000 \
  --network "$NETWORK" \
  -v "$PWD/litellm:/app/litellm" \
  -e ANTHROPIC_API_KEY -e GOOGLE_API_KEY \
  -e LITELLM_MASTER_KEY -e LITELLM_SALT_KEY \
  -e DATABASE_URL="$BAZA_LITELLM" \
  "$IMAGINE" \
  --config /app/litellm/config.yaml

echo "Gateway pornit: http://localhost:4000 (interfata: http://localhost:4000/ui). Loguri: docker logs -f litellm"
