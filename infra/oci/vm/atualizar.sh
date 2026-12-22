#!/usr/bin/env bash
# ============================================================
# Atualiza o container de UMA cooperativa quando a imagem muda no GitHub.
# Rodado a cada 2 min pelo timer coop-atualizar@<coop>.timer.
#
#   /opt/cooperativas/<coop>/config  -> PORTA, IMAGEM, CPUS, MEMORIA
#   /opt/cooperativas/<coop>/.env    -> variáveis da aplicação (banco, JWT, SMTP...)
#
# Se a versão nova não responder em /api/health em 90 s, volta sozinha
# para a anterior. As outras cooperativas não são tocadas.
# Uso: atualizar.sh <coop> [--forcar]
# ============================================================
set -euo pipefail

COOP="${1:?informe a cooperativa}"
DIR="/opt/cooperativas/$COOP"
NOME="coop-$COOP"
LOG_TAG="coop-atualizar[$COOP]"
log() { logger -t "$LOG_TAG" "$*"; echo "$(date '+%F %T') $*"; }

# shellcheck disable=SC1091
source "$DIR/config"
: "${PORTA:?PORTA ausente em $DIR/config}" "${IMAGEM:?IMAGEM ausente em $DIR/config}"
CPUS="${CPUS:-1}"; MEMORIA="${MEMORIA:-4g}"

exec 9>"/run/lock/$NOME.lock"
flock -n 9 || { log "outra atualização em andamento"; exit 0; }

# Manutenção manual: com este arquivo, nada é atualizado.
[[ -f "$DIR/PAUSAR" ]] && { log "pausado ($DIR/PAUSAR)"; exit 0; }

docker pull -q "$IMAGEM" >/dev/null || { log "falha ao baixar $IMAGEM"; exit 1; }
NOVA=$(docker image inspect -f '{{.Id}}' "$IMAGEM")
ATUAL=$(docker inspect -f '{{.Image}}' "$NOME" 2>/dev/null || true)
RODANDO=$(docker inspect -f '{{.State.Running}}' "$NOME" 2>/dev/null || echo false)

if [[ "$NOVA" == "$ATUAL" && "$RODANDO" == "true" && "${2:-}" != "--forcar" ]]; then
  exit 0
fi

subir() { # $1 = id da imagem
  docker run -d --name "$NOME" \
    --restart unless-stopped \
    --env-file "$DIR/.env" \
    -e COOPERATIVA="$COOP" \
    -p "$PORTA:3000" \
    -v "$DIR/acme:/acme:ro" \
    --cpus "$CPUS" --memory "$MEMORIA" \
    --log-opt max-size=20m --log-opt max-file=5 \
    "$1" >/dev/null
}

saudavel() {
  for _ in $(seq 1 45); do
    if curl -fsS -m 3 "http://127.0.0.1:$PORTA/api/health" >/dev/null 2>&1; then return 0; fi
    sleep 2
  done
  return 1
}

log "nova versão: ${NOVA:7:12} (anterior: ${ATUAL:7:12})"
docker rm -f "$NOME-anterior" >/dev/null 2>&1 || true
if [[ -n "$ATUAL" ]]; then
  docker stop -t 15 "$NOME" >/dev/null 2>&1 || true
  docker rename "$NOME" "$NOME-anterior"
fi

subir "$NOVA"
if saudavel; then
  log "versão ${NOVA:7:12} no ar"
  docker rm -f "$NOME-anterior" >/dev/null 2>&1 || true
  docker image prune -f >/dev/null 2>&1 || true
  exit 0
fi

log "versão ${NOVA:7:12} NÃO respondeu; voltando para a anterior"
docker logs --tail 50 "$NOME" 2>&1 | logger -t "$LOG_TAG"
docker rm -f "$NOME" >/dev/null 2>&1 || true
if docker inspect "$NOME-anterior" >/dev/null 2>&1; then
  docker rename "$NOME-anterior" "$NOME"
  docker start "$NOME" >/dev/null
  saudavel && log "anterior restaurada" || log "anterior também não respondeu"
fi
exit 1
