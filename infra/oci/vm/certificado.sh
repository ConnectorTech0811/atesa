#!/usr/bin/env bash
# ============================================================
# HTTPS de uma cooperativa: emite (ou renova) o certificado no Let's Encrypt
# e grava no serviço de Certificados da OCI, que o balanceador usa.
#
#   certificado.sh emitir <coop> <dominio> [email]   (1ª vez; sem e-mail, o Let's Encrypt não avisa vencimento)
#   certificado.sh importar <coop>                    (chamado pelo certbot a cada renovação)
#
# O desafio do Let's Encrypt é servido pelo próprio container da cooperativa
# (/opt/cooperativas/<coop>/acme). A renovação é automática (certbot-renew.timer):
# a OCI recebe uma nova versão do mesmo certificado e o balanceador passa a usá-la
# sozinho, sem mexer no Terraform.
# Autenticação na OCI: instance principal (política do grupo dinâmico coop-prod-vms).
# ============================================================
set -euo pipefail

ACAO="${1:?emitir|importar}"; COOP="${2:?cooperativa}"
DIR="/opt/cooperativas/$COOP"
OCI=(oci --auth instance_principal)
log() { logger -t "coop-certificado[$COOP]" "$*"; echo "$*"; }

importar() {
  # shellcheck disable=SC1091
  source "$DIR/config"
  local live="/etc/letsencrypt/live/$DOMINIO"
  local id_arq="$DIR/certificado_id"
  if [[ -s "$id_arq" ]]; then
    "${OCI[@]}" certs-mgmt certificate update-certificate-by-importing-config-details \
      --certificate-id "$(cat "$id_arq")" \
      --certificate-pem "$(cat "$live/cert.pem")" \
      --cert-chain-pem "$(cat "$live/chain.pem")" \
      --private-key-pem "$(cat "$live/privkey.pem")" \
      --force >/dev/null
    log "nova versão do certificado de $DOMINIO enviada para a OCI"
  else
    "${OCI[@]}" certs-mgmt certificate create-by-importing-config \
      --compartment-id "$COMPARTIMENTO_ID" \
      --name "cert-$COOP" \
      --description "HTTPS de $DOMINIO (Let's Encrypt, renovado pela VM)" \
      --certificate-pem "$(cat "$live/cert.pem")" \
      --cert-chain-pem "$(cat "$live/chain.pem")" \
      --private-key-pem "$(cat "$live/privkey.pem")" \
      --query 'data.id' --raw-output > "$id_arq"
    log "certificado de $DOMINIO criado na OCI: $(cat "$id_arq")"
  fi
}

case "$ACAO" in
  emitir)
    DOMINIO="${3:?dominio}"; EMAIL="${4:-}"
    if [ -n "$EMAIL" ]; then CONTATO=(-m "$EMAIL"); else CONTATO=(--register-unsafely-without-email); fi
    grep -q '^DOMINIO=' "$DIR/config" || echo "DOMINIO=$DOMINIO" >> "$DIR/config"
    mkdir -p "$DIR/acme/.well-known/acme-challenge"
    chmod -R a+rX "$DIR/acme"
    certbot certonly --webroot -w "$DIR/acme" -d "$DOMINIO" \
      --non-interactive --agree-tos "${CONTATO[@]}" --no-eff-email \
      --deploy-hook "/opt/cooperativas/bin/certificado.sh importar $COOP"
    ;;
  importar) importar ;;
  *) echo "ação inválida: $ACAO"; exit 2 ;;
esac
