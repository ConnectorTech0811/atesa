#!/usr/bin/env bash
# ============================================================
# Prepara a VM (uma vez) e adiciona uma cooperativa (uma vez por cooperativa).
#
#   sudo preparar-vm.sh base
#   sudo preparar-vm.sh cooperativa <coop> <porta> <imagem> <cpus> <memoria> <compartimento_id>
#
# Idempotente: pode rodar de novo sem estragar o que já existe.
# ============================================================
set -euo pipefail
ACAO="${1:?base|cooperativa}"
BIN=/opt/cooperativas/bin
ORIGEM="$(cd "$(dirname "$0")" && pwd)"

case "$ACAO" in
  base)
    mkdir -p "$BIN"
    install -m 755 "$ORIGEM/atualizar.sh" "$ORIGEM/certificado.sh" "$BIN/"
    # certbot (EPEL) e OCI CLI (para gravar o certificado na OCI)
    # (no Oracle Linux 9 ficam nos repositórios ol9_developer*, desligados por padrão)
    dnf -y --enablerepo=ol9_developer_EPEL install certbot >/dev/null
    dnf -y --enablerepo=ol9_developer --enablerepo=ol9_developer_EPEL install python39-oci-cli >/dev/null
    dnf -y install mysql >/dev/null
    systemctl enable --now certbot-renew.timer
    cat > /etc/systemd/system/coop-atualizar@.service <<'EOF'
[Unit]
Description=Atualiza o container da cooperativa %i (imagem do GitHub)
After=docker.service network-online.target
Requires=docker.service

[Service]
Type=oneshot
ExecStart=/opt/cooperativas/bin/atualizar.sh %i
EOF
    cat > /etc/systemd/system/coop-atualizar@.timer <<'EOF'
[Unit]
Description=Confere a cada 2 minutos se há versão nova da cooperativa %i

[Timer]
OnBootSec=1min
OnUnitActiveSec=2min
RandomizedDelaySec=15s

[Install]
WantedBy=timers.target
EOF
    systemctl daemon-reload
    echo "base pronta"
    ;;

  cooperativa)
    COOP="${2:?coop}"; PORTA="${3:?porta}"; IMAGEM="${4:?imagem}"; CPUS="${5:-1}"; MEMORIA="${6:-4g}"; COMP="${7:?compartimento_id}"
    DIR="/opt/cooperativas/$COOP"
    mkdir -p "$DIR/acme/.well-known/acme-challenge"
    chmod 755 "$DIR" && chmod -R a+rX "$DIR/acme"
    if [[ ! -f "$DIR/config" ]]; then
      cat > "$DIR/config" <<EOF
PORTA=$PORTA
IMAGEM=$IMAGEM
CPUS=$CPUS
MEMORIA=$MEMORIA
COMPARTIMENTO_ID=$COMP
EOF
    fi
    [[ -f "$DIR/.env" ]] || { echo "falta $DIR/.env (variáveis da aplicação)"; exit 1; }
    chmod 600 "$DIR/.env"
    systemctl enable --now "coop-atualizar@$COOP.timer"
    "$BIN/atualizar.sh" "$COOP" --forcar
    ;;
  *) echo "ação inválida"; exit 2 ;;
esac
