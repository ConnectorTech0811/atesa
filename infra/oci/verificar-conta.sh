#!/usr/bin/env bash
# ============================================================
# Verificação SOMENTE LEITURA da conta OCI antes de criar o ambiente.
# Não cria, não altera e não apaga nada.
#
# Uso:  ./verificar-conta.sh [perfil] [regiao] [faixa_nova]
#       ./verificar-conta.sh DEFAULT sa-saopaulo-1
# Requer: OCI CLI configurado (oci setup config) e python3.
# ============================================================
set -uo pipefail

PERFIL="${1:-DEFAULT}"
REGIAO="${2:-sa-saopaulo-1}"
FAIXAS_NOVAS=("${3:-10.10.0.0/16}")
OCI=(oci --profile "$PERFIL" --region "$REGIAO")

titulo() { printf '\n== %s ==\n' "$1"; }
# Conta itens ativos de uma listagem (0 se vazio ou sem permissão).
conta() {
  "${OCI[@]}" "$@" 2>/dev/null | python3 -I -c "
import json,sys
try: d=json.load(sys.stdin).get('data',[])
except Exception: print(0); sys.exit()
if isinstance(d,dict): d=d.get('items',[])
print(sum(1 for x in d if x.get('lifecycle-state') not in ('TERMINATED','DELETED')))"
}

TENANCY=$(awk -v p="[$PERFIL]" '$0==p{f=1;next} /^\[/{f=0} f && /^tenancy/{split($0,a,"=");gsub(/ /,"",a[2]);print a[2]}' ~/.oci/config)
if [[ -z "$TENANCY" ]]; then echo "Perfil $PERFIL sem tenancy em ~/.oci/config. Rode: oci setup config"; exit 1; fi

titulo "1. Acesso e região home"
REGIOES=$("${OCI[@]}" iam region-subscription list --tenancy-id "$TENANCY" 2>&1) || { echo "Falha de acesso: $REGIOES"; exit 1; }
HOME_REG=$(echo "$REGIOES" | python3 -I -c "import json,sys;d=json.load(sys.stdin)['data'];print(next(r['region-name'] for r in d if r['is-home-region']))")
echo "Região home: $HOME_REG"
echo "Regiões assinadas: $(echo "$REGIOES" | python3 -I -c "import json,sys;print(', '.join(r['region-name'] for r in json.load(sys.stdin)['data']))")"

titulo "2. Tipo de conta (Pay As You Go x Free Tier)"
SUB=$(oci --profile "$PERFIL" --region "$HOME_REG" osp-gateway subscription list --osp-home-region "$HOME_REG" --compartment-id "$TENANCY" 2>&1)
if echo "$SUB" | grep -q '"plan-type"'; then
  echo "$SUB" | python3 -I -c "
import json,sys
for s in json.load(sys.stdin)['data']['items']:
    print('Plano:', s.get('plan-type'), '| upgrade:', s.get('upgrade-state'), '| conta:', s.get('account-type'))
    if s.get('plan-type') != 'PAYG':
        print('>> ATENÇÃO: a conta NÃO está em Pay As You Go. VM E5 e MySQL pago não vão subir.')
"
else
  echo "Não foi possível ler o plano por aqui (permissão ou comando indisponível)."
  echo "Confirme no console: Billing & Cost Management > Upgrade and Manage Payment."
fi

AD=$("${OCI[@]}" iam availability-domain list --compartment-id "$TENANCY" --query 'data[0].name' --raw-output)

titulo "3. Limites disponíveis na região $REGIAO"
for lim in standard-e5-core-count standard-e5-memory-count; do
  R=$("${OCI[@]}" limits resource-availability get --service-name compute --limit-name "$lim" --compartment-id "$TENANCY" --availability-domain "$AD" 2>&1)
  echo "$R" | python3 -I -c "import json,sys
try:
  d=json.load(sys.stdin)['data'];print('compute/$lim: disponível', d.get('available'),'| em uso', d.get('used'))
except Exception: print('compute/$lim: não consegui ler')"
done
for svc in mysql load-balancer waf; do
  "${OCI[@]}" limits value list --service-name "$svc" --compartment-id "$TENANCY" --all 2>/dev/null | python3 -I -c "
import json,sys
try: d=json.load(sys.stdin)['data']
except Exception: print('$svc: não consegui ler'); sys.exit()
for v in d:
    print('$svc/'+v['name']+':', v['value'])
" | head -15
done
echo "Precisa: E5 >= 2 OCPU e 16 GB; MySQL: 2 ECPU por cooperativa (MySQL.2); 1 Flexible Load Balancer."

titulo "4. O que já existe na conta (região $REGIAO)"
COMPS=$("${OCI[@]}" iam compartment list --compartment-id "$TENANCY" --compartment-id-in-subtree true --access-level ACCESSIBLE --lifecycle-state ACTIVE --all 2>/dev/null)
IDS=$(echo "$COMPS" | python3 -I -c "import json,sys;print('\n'.join(c['id'] for c in json.load(sys.stdin).get('data',[])))" 2>/dev/null)
IDS=$(printf '%s\n%s' "$TENANCY" "$IDS")
echo "Compartimentos: $(echo "$COMPS" | python3 -I -c "import json,sys;print(', '.join(c['name'] for c in json.load(sys.stdin).get('data',[])) or '(só o raiz)')" 2>/dev/null)"

VCNS="[]"; LBS=0; MYSQLS=0; WAFS=0; INST=0
while read -r C; do
  [[ -z "$C" ]] && continue
  V=$("${OCI[@]}" network vcn list --compartment-id "$C" --all 2>/dev/null || echo '{"data":[]}')
  VCNS=$(python3 -I -c "import json,sys;a=json.loads(sys.argv[1]);b=json.loads(sys.argv[2] or '{}').get('data',[]);print(json.dumps(a+[{'nome':x['display-name'],'cidrs':x.get('cidr-blocks') or [x.get('cidr-block')],'estado':x['lifecycle-state']} for x in b]))" "$VCNS" "$V")
  LBS=$((LBS + $(conta lb load-balancer list --compartment-id "$C" --all)))
  MYSQLS=$((MYSQLS + $(conta mysql db-system list --compartment-id "$C" --all)))
  WAFS=$((WAFS + $(conta waf web-app-firewall list --compartment-id "$C" --all)))
  INST=$((INST + $(conta compute instance list --compartment-id "$C" --all)))
done <<< "$IDS"

echo "VMs existentes: $INST | Load Balancers: $LBS | MySQL: $MYSQLS | WAF: $WAFS"
[[ $LBS -gt 0 ]] && echo ">> Já existe Load Balancer: o novo será cobrado (~US\$ 9/mês com 10 Mbps)."
[[ $WAFS -gt 0 ]] && echo ">> Já existe WAF: o novo será cobrado (US\$ 5/mês + requisições)."

titulo "5. Conflito de faixas de rede"
python3 -I - "$VCNS" "${FAIXAS_NOVAS[@]}" <<'PY'
import ipaddress, json, sys
vcns = json.loads(sys.argv[1]); novas = sys.argv[2:]
for v in vcns:
    print(f"  existente: {v['nome']} {', '.join(c for c in v['cidrs'] if c)} ({v['estado']})")
ok = True
for n in novas:
    rn = ipaddress.ip_network(n)
    hits = [f"{v['nome']} {c}" for v in vcns if v['estado'] != 'TERMINATED' for c in v['cidrs'] if c and ipaddress.ip_network(c).overlaps(rn)]
    print(f"  {n}: " + ("LIVRE" if not hits else "CONFLITA com " + "; ".join(hits)))
    ok &= not hits
print("Resultado:", "sem conflitos" if ok else "HÁ CONFLITO: ajuste vcn_cidr antes do apply")
PY

titulo "6. Nomes que o Terraform vai criar"
echo "${COMPS:-{\}}" | python3 -I -c "
import json,sys
try: nomes={c['name'] for c in json.load(sys.stdin).get('data',[])}
except Exception: nomes=set()
for n in ["cooperativas-prod"]:
    print(f'  compartimento {n}:', 'JÁ EXISTE (o apply vai falhar sem estragar nada; renomear no Terraform)' if n in nomes else 'livre')
" 2>/dev/null
NS=$(oci --profile "$PERFIL" --region "$HOME_REG" iam tag-namespace list --compartment-id "$TENANCY" --all --query 'data[?name==`custos`] | length(@)' --raw-output 2>/dev/null || echo "?")
echo "  tag namespace custos: $([[ "$NS" == "0" ]] && echo livre || echo "JÁ EXISTE ou não consegui ler ($NS)")"

echo; echo "Fim. Nada foi alterado na conta."
