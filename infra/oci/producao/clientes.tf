# ============================================================
# Acesso de cada cooperativa (cliente) ao ambiente dela
#
#   Conta da ConnectorTech (tenancy)
#   └─ cooperativas-prod          <- só a ConnectorTech (VM, LB, WAF, rede, Vault)
#      ├─ atesa                   <- cliente ATESA vê: banco, backups, arquivos, métricas
#      ├─ goldcooper              <- cliente Goldcooper vê só o dele
#      └─ deltacooper             <- cliente Deltacooper vê só o dele
#
# O cliente tem acesso SOMENTE LEITURA ao próprio compartimento: não vê a VM,
# o balanceador, o WAF, o Vault (senhas) nem nada das outras cooperativas,
# e não consegue alterar nem apagar nada.
# ============================================================

resource "oci_identity_compartment" "coop" {
  for_each       = var.cooperativas
  provider       = oci.home
  compartment_id = oci_identity_compartment.prod.id
  name           = each.key
  description    = "Recursos da ${each.value.nome} (banco, backups, arquivos). Cliente com acesso somente leitura."
  enable_delete  = false
  freeform_tags  = merge(local.freeform_tags, { cooperativa = each.key })
}

# Um "relógio" por cooperativa: incluir outra cooperativa não mexe nas existentes.
resource "time_sleep" "coop" {
  for_each        = var.cooperativas
  depends_on      = [time_sleep.propagacao]
  create_duration = "90s"
  triggers = {
    compartimento_id = oci_identity_compartment.coop[each.key].id
  }
}

locals {
  coop_compartimento = { for k, t in time_sleep.coop : k => t.triggers["compartimento_id"] }

  usuarios_cliente = merge([
    for k, c in var.cooperativas : {
      for u in c.usuarios_cliente : "${k}/${lower(u.email)}" => { coop = k, nome = u.nome, email = lower(u.email) }
    }
  ]...)
}

resource "oci_identity_group" "cliente" {
  for_each       = var.cooperativas
  provider       = oci.home
  compartment_id = var.tenancy_ocid
  name           = "${each.key}-cliente"
  description    = "Usuários da ${each.value.nome}: somente leitura no compartimento ${local.nome_compartimento}/${each.key}."
}

resource "oci_identity_policy" "cliente" {
  for_each       = var.cooperativas
  provider       = oci.home
  depends_on     = [oci_identity_group.cliente, oci_identity_compartment.coop]
  compartment_id = oci_identity_compartment.prod.id
  name           = "${each.key}-cliente-leitura"
  description    = "Cliente ${each.value.nome}: somente leitura no próprio compartimento."
  statements = [
    # Banco (estado, métricas, lista de backups), buckets e arquivos, alarmes e métricas.
    "Allow group ${each.key}-cliente to read all-resources in compartment ${each.key}",
  ]
}

# ------------------------------------------------------------
# Usuários do cliente (opcional). Cada um recebe senha temporária
# (saída "senhas_iniciais_clientes") e troca no primeiro acesso.
# ------------------------------------------------------------
resource "oci_identity_user" "cliente" {
  for_each       = local.usuarios_cliente
  provider       = oci.home
  compartment_id = var.tenancy_ocid
  name           = each.value.email
  email          = each.value.email
  description    = "${each.value.nome} (${var.cooperativas[each.value.coop].nome})"
  freeform_tags  = { cooperativa = each.value.coop, tipo = "cliente" }
}

resource "oci_identity_user_group_membership" "cliente" {
  for_each = local.usuarios_cliente
  provider = oci.home
  group_id = oci_identity_group.cliente[each.value.coop].id
  user_id  = oci_identity_user.cliente[each.key].id
}

resource "oci_identity_ui_password" "cliente" {
  for_each = local.usuarios_cliente
  provider = oci.home
  user_id  = oci_identity_user.cliente[each.key].id
}

# ------------------------------------------------------------
# Alertas da cooperativa para o próprio cliente (opcional)
# ------------------------------------------------------------
resource "oci_ons_notification_topic" "cliente" {
  for_each       = { for k, c in var.cooperativas : k => c if length(c.emails_alerta_cliente) > 0 }
  compartment_id = local.coop_compartimento[each.key]
  name           = "alertas-${each.key}"
  defined_tags   = local.tag_coop[each.key]
}

resource "oci_ons_subscription" "cliente" {
  for_each = merge([
    for k, c in var.cooperativas : { for e in c.emails_alerta_cliente : "${k}/${e}" => { coop = k, email = e } }
  ]...)
  compartment_id = local.coop_compartimento[each.value.coop]
  topic_id       = oci_ons_notification_topic.cliente[each.value.coop].id
  protocol       = "EMAIL"
  endpoint       = each.value.email
}
