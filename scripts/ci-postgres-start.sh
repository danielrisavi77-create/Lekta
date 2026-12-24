#!/usr/bin/env bash
# Baza za `db-smoke`. `services:` zna samo za jedan izvor slike, pa je posao padao prije ijednog
# testa na ogranicenju registryja (ECR "Data limit exceeded", ranije Docker Hub). Ovdje je ista
# sluzbena slika s dva izvora. Svaki neuspjeh rusi posao: bez baze nema zelenog.
set -euo pipefail

IZVORI=(public.ecr.aws/docker/library/postgres:16 docker.io/library/postgres:16)
IME=lekta-postgres
POKUSAJI=3
RAZMAK=${PG_PULL_RAZMAK:-10}
PROVJERE=${PG_SPREMNOST_PROVJERE:-60}
PAUZA=${PG_SPREMNOST_PAUZA:-2}

slika=''
for ((krug = 1; krug <= POKUSAJI; krug++)); do
  for izvor in "${IZVORI[@]}"; do
    if docker pull "$izvor"; then slika=$izvor; break 2; fi
    echo "Dohvat nije uspio: $izvor (krug $krug/$POKUSAJI)" >&2
  done
  if ((krug < POKUSAJI)); then sleep "$RAZMAK"; fi
done
if [[ -z $slika ]]; then
  echo "::error::Slika postgres:16 nije dohvacena ni s jednog izvora (${IZVORI[*]})." >&2
  exit 1
fi

# BEZ lozinke, namjerno. Ovo je posluzitelj koji zivi nekoliko minuta u izoliranom kontejneru CI
# posla, vezan je samo na 127.0.0.1 i baca se zajedno s poslom, pa doslovna lozinka u repozitoriju
# ne bi nista stitila, a skeneri tajni s pravom bi je prijavili. `trust` je dokumentiran nacin
# sluzbene postgres slike za bacive baze.
docker run -d --name "$IME" \
  -e POSTGRES_USER=postgres \
  -e POSTGRES_DB=postgres \
  -e POSTGRES_HOST_AUTH_METHOD=trust \
  -p 127.0.0.1:5432:5432 \
  "$slika"

# `-h 127.0.0.1`: privremeni posluzitelj tijekom inicijalizacije slusa samo na socketu, pa se bez
# toga moze prijaviti spremnost prije stvarne baze.
for ((provjera = 1; provjera <= PROVJERE; provjera++)); do
  if docker exec "$IME" pg_isready -h 127.0.0.1 -U postgres -d postgres; then
    echo "Baza spremna ($slika)."
    exit 0
  fi
  sleep "$PAUZA"
done
docker logs "$IME" >&2 || true
echo "::error::Postgres nije spreman nakon $PROVJERE provjera." >&2
exit 1
