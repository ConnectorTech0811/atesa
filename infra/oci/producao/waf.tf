# ============================================================
# WAF no balanceador (uma política para todas as cooperativas)
#   - proteção OWASP (waf_modo: registrar | bloquear)
#   - limite de requisições por IP
#   - página de manutenção POR COOPERATIVA (em_manutencao = true):
#     só os domínios dela recebem a página; as outras seguem normais.
# ============================================================

data "oci_waf_protection_capabilities" "requisicao" {
  compartment_id = var.tenancy_ocid
  type           = "REQUEST_PROTECTION_CAPABILITY"
}

locals {
  # Só usa as chaves que existem de fato na OCI, na versão mais recente.
  waf_caps = {
    for item in flatten([for col in data.oci_waf_protection_capabilities.requisicao.protection_capability_collection : col.items]) :
    item.key => item.version... if item.is_latest_version && contains(var.waf_capacidades, item.key)
  }

  dominios_em_manutencao = flatten([for k, c in var.cooperativas : c.dominios if c.em_manutencao])
}

resource "oci_waf_web_app_firewall_policy" "prod" {
  compartment_id = local.compartimento_id
  display_name   = "waf-${local.prefixo}-prod"
  defined_tags   = local.tag_compartilhado

  actions {
    name = "permitir"
    type = "ALLOW"
  }
  actions {
    name = "registrar"
    type = "CHECK"
  }
  actions {
    name = "bloquear"
    type = "RETURN_HTTP_RESPONSE"
    code = 403
    body {
      type = "STATIC_TEXT"
      text = "Acesso bloqueado."
    }
  }
  actions {
    name = "limite"
    type = "RETURN_HTTP_RESPONSE"
    code = 429
    body {
      type = "STATIC_TEXT"
      text = "Muitas requisicoes. Aguarde um instante e tente novamente."
    }
  }
  actions {
    name = "manutencao"
    type = "RETURN_HTTP_RESPONSE"
    code = 503
    headers {
      name  = "Content-Type"
      value = "text/html; charset=utf-8"
    }
    headers {
      name  = "Retry-After"
      value = "900"
    }
    body {
      type = "STATIC_TEXT"
      text = "<!doctype html><html lang=\"pt-BR\"><meta charset=\"utf-8\"><title>Em manutenção</title><body style=\"font-family:sans-serif;text-align:center;padding:4rem\"><h1>Sistema em manutenção</h1><p>Estamos atualizando o sistema. Tente novamente em alguns minutos.</p></body></html>"
    }
  }

  # Regra sempre presente: o provider não remove blocos/regras que somem do código.
  # Sem cooperativa em manutenção, ela aponta para um domínio inexistente (nunca dispara).
  request_access_control {
    default_action_name = "permitir"
    rules {
      type               = "ACCESS_CONTROL"
      name               = "manutencao"
      action_name        = "manutencao"
      condition_language = "JMESPATH"
      # O desafio do Let's Encrypt passa mesmo em manutenção (emissão/renovação do HTTPS).
      condition = "(${join(" || ", [for d in(length(local.dominios_em_manutencao) > 0 ? local.dominios_em_manutencao : ["nenhuma-em-manutencao.invalid"]) : "i_equals(http.request.host, '${d}')"])}) && !starts_with(http.request.url.path, '/.well-known/acme-challenge/')"
    }
  }

  dynamic "request_protection" {
    for_each = length(local.waf_caps) > 0 ? [1] : []
    content {
      rules {
        type                       = "PROTECTION"
        name                       = "owasp"
        action_name                = var.waf_modo == "bloquear" ? "bloquear" : "registrar"
        is_body_inspection_enabled = true
        dynamic "protection_capabilities" {
          for_each = local.waf_caps
          content {
            key     = protection_capabilities.key
            version = max(protection_capabilities.value...)
          }
        }
      }
    }
  }

  request_rate_limiting {
    rules {
      type        = "REQUEST_RATE_LIMITING"
      name        = "limite-por-ip"
      action_name = "limite"
      configurations {
        period_in_seconds = 60
        requests_limit    = var.waf_limite_req_por_minuto
      }
    }
  }
}

resource "oci_waf_web_app_firewall" "prod" {
  compartment_id             = local.compartimento_id
  display_name               = "waf-${local.prefixo}-lb"
  backend_type               = "LOAD_BALANCER"
  load_balancer_id           = oci_load_balancer_load_balancer.prod.id
  web_app_firewall_policy_id = oci_waf_web_app_firewall_policy.prod.id
  defined_tags               = local.tag_compartilhado
}
