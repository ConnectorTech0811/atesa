# ============================================================
# Load Balancer: um endereço público, um "caminho" por cooperativa
#
#   domínio da cooperativa -> listener com o hostname dela
#                          -> backend set dela -> VM:porta dela
#
# Cada cooperativa tem sua verificação de saúde: se a ATESA parar
# (manutenção ou falha), só ela sai do ar; Gold e Delta seguem.
# Sem certificado informado, a cooperativa responde só em HTTP
# (para testes antes da virada).
# ============================================================

locals {
  hostnames = merge([
    for k, c in var.cooperativas : {
      for i, d in c.dominios : "${k}-${i}" => { coop = k, dominio = d }
    }
  ]...)

  # Certificado por arquivo (enviado pelo Terraform) ou do serviço de Certificados da OCI.
  coops_cert_arquivo = {
    for k, c in var.cooperativas : k => c
    if c.certificado_arquivo != "" && c.certificado_chave_arquivo != ""
  }
  coops_com_certificado = {
    for k, c in var.cooperativas : k => c
    if contains(keys(local.coops_cert_arquivo), k) || c.certificado_oci_id != ""
  }
}

resource "oci_load_balancer_load_balancer" "prod" {
  compartment_id             = local.compartimento_id
  display_name               = "lb-${local.prefixo}-prod"
  shape                      = "flexible"
  subnet_ids                 = [oci_core_subnet.publica.id]
  network_security_group_ids = [oci_core_network_security_group.lb.id]
  is_private                 = false
  defined_tags               = local.tag_compartilhado
  freeform_tags              = local.freeform_tags

  shape_details {
    minimum_bandwidth_in_mbps = var.lb_banda_mbps
    maximum_bandwidth_in_mbps = var.lb_banda_mbps
  }
}

resource "oci_load_balancer_backend_set" "coop" {
  for_each         = var.cooperativas
  load_balancer_id = oci_load_balancer_load_balancer.prod.id
  name             = "bs-${each.key}"
  policy           = "ROUND_ROBIN"

  health_checker {
    protocol          = "HTTP"
    port              = each.value.porta
    url_path          = var.caminho_health
    return_code       = 200
    interval_ms       = 10000
    timeout_in_millis = 3000
    retries           = 3
  }
}

resource "oci_load_balancer_backend" "coop" {
  for_each         = var.cooperativas
  load_balancer_id = oci_load_balancer_load_balancer.prod.id
  backendset_name  = oci_load_balancer_backend_set.coop[each.key].name
  ip_address       = oci_core_instance.app.private_ip
  port             = each.value.porta
}

resource "oci_load_balancer_hostname" "coop" {
  for_each         = local.hostnames
  load_balancer_id = oci_load_balancer_load_balancer.prod.id
  name             = each.key
  hostname         = each.value.dominio
}

resource "oci_load_balancer_certificate" "coop" {
  for_each           = local.coops_cert_arquivo
  load_balancer_id   = oci_load_balancer_load_balancer.prod.id
  certificate_name   = "cert-${each.key}"
  public_certificate = file(pathexpand(each.value.certificado_arquivo))
  private_key        = file(pathexpand(each.value.certificado_chave_arquivo))
  ca_certificate     = each.value.certificado_cadeia_arquivo != "" ? file(pathexpand(each.value.certificado_cadeia_arquivo)) : null

  lifecycle {
    create_before_destroy = true
  }
}

resource "oci_load_balancer_rule_set" "redireciona_https" {
  load_balancer_id = oci_load_balancer_load_balancer.prod.id
  name             = "redireciona_https"

  items {
    action = "REDIRECT"
    conditions {
      attribute_name  = "PATH"
      attribute_value = "/"
      operator        = "FORCE_LONGEST_PREFIX_MATCH"
    }
    redirect_uri {
      protocol = "HTTPS"
      port     = 443
      host     = "{host}"
      path     = "{path}"
      query    = "{query}"
    }
    response_code = 301
  }
}

resource "oci_load_balancer_listener" "http" {
  for_each                 = var.cooperativas
  load_balancer_id         = oci_load_balancer_load_balancer.prod.id
  name                     = "${each.key}-http"
  default_backend_set_name = oci_load_balancer_backend_set.coop[each.key].name
  port                     = 80
  protocol                 = "HTTP"
  hostname_names           = [for h, v in local.hostnames : oci_load_balancer_hostname.coop[h].name if v.coop == each.key]
  rule_set_names           = contains(keys(local.coops_com_certificado), each.key) ? [oci_load_balancer_rule_set.redireciona_https.name] : []
}

resource "oci_load_balancer_listener" "https" {
  for_each                 = local.coops_com_certificado
  load_balancer_id         = oci_load_balancer_load_balancer.prod.id
  name                     = "${each.key}-https"
  default_backend_set_name = oci_load_balancer_backend_set.coop[each.key].name
  port                     = 443
  protocol                 = "HTTP"
  hostname_names           = [for h, v in local.hostnames : oci_load_balancer_hostname.coop[h].name if v.coop == each.key]

  ssl_configuration {
    certificate_name        = contains(keys(local.coops_cert_arquivo), each.key) ? oci_load_balancer_certificate.coop[each.key].certificate_name : null
    certificate_ids         = each.value.certificado_oci_id != "" ? [each.value.certificado_oci_id] : null
    verify_peer_certificate = false
    protocols               = ["TLSv1.2", "TLSv1.3"]
    cipher_suite_name       = "oci-default-http2-tls-12-13-ssl-cipher-suite-v1"
  }

  connection_configuration {
    idle_timeout_in_seconds = 120
  }
}
