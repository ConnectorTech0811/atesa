# ============================================================
# Bastion, logs, alertas por e-mail e orçamento
# ============================================================

resource "oci_bastion_bastion" "prod" {
  compartment_id               = local.compartimento_id
  name                         = "bastioncoopprod"
  bastion_type                 = "STANDARD"
  target_subnet_id             = oci_core_subnet.app.id
  client_cidr_block_allow_list = var.bastion_ips_permitidos
  max_session_ttl_in_seconds   = 10800
  defined_tags                 = local.tag_compartilhado
}

resource "oci_logging_log_group" "prod" {
  compartment_id = local.compartimento_id
  display_name   = "logs-${local.prefixo}-prod"
  defined_tags   = local.tag_compartilhado
}

resource "oci_logging_log" "servicos" {
  for_each = {
    lb-acesso = { servico = "loadbalancer", categoria = "access", recurso = oci_load_balancer_load_balancer.prod.id }
    lb-erro   = { servico = "loadbalancer", categoria = "error", recurso = oci_load_balancer_load_balancer.prod.id }
    waf       = { servico = "waf", categoria = "all", recurso = oci_waf_web_app_firewall.prod.id }
  }
  log_group_id       = oci_logging_log_group.prod.id
  display_name       = "${local.prefixo}-${each.key}"
  log_type           = "SERVICE"
  is_enabled         = true
  retention_duration = 90
  defined_tags       = local.tag_compartilhado

  configuration {
    compartment_id = local.compartimento_id
    source {
      category    = each.value.categoria
      resource    = each.value.recurso
      service     = each.value.servico
      source_type = "OCISERVICE"
    }
  }
}

resource "oci_ons_notification_topic" "alertas" {
  compartment_id = local.compartimento_id
  name           = "alertas-${local.prefixo}-prod"
  defined_tags   = local.tag_compartilhado
}

resource "oci_ons_subscription" "emails" {
  for_each       = toset(var.emails_alerta)
  compartment_id = local.compartimento_id
  topic_id       = oci_ons_notification_topic.alertas.id
  protocol       = "EMAIL"
  endpoint       = each.value
}

locals {
  alarmes = merge(
    {
      vm-cpu-alta = {
        namespace = "oci_computeagent"
        query     = "CpuUtilization[5m]{resourceId = \"${oci_core_instance.app.id}\"}.mean() > 80"
        texto     = "CPU da VM das cooperativas acima de 80% por 5 minutos (afeta todas)."
        sev       = "WARNING"
        metricas  = local.compartimento_id
        cliente   = null
      }
      vm-memoria-alta = {
        namespace = "oci_computeagent"
        query     = "MemoryUtilization[5m]{resourceId = \"${oci_core_instance.app.id}\"}.mean() > 85"
        texto     = "Memória da VM das cooperativas acima de 85% por 5 minutos (afeta todas)."
        sev       = "WARNING"
        metricas  = local.compartimento_id
        cliente   = null
      }
    },
    { for k, c in var.cooperativas : "${k}-fora-do-ar" => {
      namespace = "oci_lbaas"
      query     = "UnHealthyBackendServers[1m]{resourceId = \"${oci_load_balancer_load_balancer.prod.id}\", backendSetName = \"bs-${k}\"}.max() > 0"
      texto     = "${c.nome} não responde em ${var.caminho_health} (porta ${c.porta}). As outras cooperativas não são afetadas."
      sev       = "CRITICAL"
      metricas  = local.compartimento_id
      cliente   = k
    } if !c.em_manutencao },
    { for k, c in var.cooperativas : "${k}-mysql-cpu-alta" => {
      namespace = "oci_mysql_database"
      query     = "CPUUtilization[5m]{resourceId = \"${oci_mysql_mysql_db_system.coop[k].id}\"}.mean() > 80"
      texto     = "CPU do MySQL da ${c.nome} acima de 80% por 5 minutos."
      sev       = "WARNING"
      metricas  = local.coop_compartimento[k]
      cliente   = k
    } },
  )
}

resource "oci_monitoring_alarm" "prod" {
  for_each                     = local.alarmes
  compartment_id               = local.compartimento_id
  metric_compartment_id        = each.value.metricas
  display_name                 = "${local.prefixo}-${each.key}"
  namespace                    = each.value.namespace
  query                        = each.value.query
  severity                     = each.value.sev
  body                         = each.value.texto
  is_enabled                   = true
  pending_duration             = "PT5M"
  repeat_notification_duration = "PT2H"
  # Alertas da cooperativa também vão para o cliente, se ele tiver e-mail cadastrado.
  destinations = concat(
    [oci_ons_notification_topic.alertas.id],
    each.value.cliente != null && contains(keys(oci_ons_notification_topic.cliente), coalesce(each.value.cliente, "-")) ? [oci_ons_notification_topic.cliente[each.value.cliente].id] : []
  )
  defined_tags = local.tag_compartilhado
}

resource "oci_budget_budget" "prod" {
  compartment_id = var.tenancy_ocid
  display_name   = "orcamento-${local.prefixo}-prod"
  description    = "Gasto mensal do compartimento ${local.nome_compartimento}"
  amount         = var.orcamento_mensal_usd
  reset_period   = "MONTHLY"
  target_type    = "COMPARTMENT"
  targets        = [local.compartimento_id]
}

resource "oci_budget_alert_rule" "prod" {
  for_each = {
    real-80      = { tipo = "ACTUAL", limite = 80 }
    real-100     = { tipo = "ACTUAL", limite = 100 }
    previsto-100 = { tipo = "FORECAST", limite = 100 }
  }
  budget_id      = oci_budget_budget.prod.id
  display_name   = "${local.prefixo}-${each.key}"
  type           = each.value.tipo
  threshold      = each.value.limite
  threshold_type = "PERCENTAGE"
  recipients     = join(",", var.emails_alerta)
  message        = "Orçamento das cooperativas na OCI: ${each.value.tipo == "ACTUAL" ? "gasto real" : "previsão"} chegou a ${each.value.limite}% de US$ ${var.orcamento_mensal_usd}."
}
