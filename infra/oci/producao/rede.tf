# ============================================================
# Rede própria (VCN nova, sem ligação com a rede que já existe)
#   publica (x.x.1.0/24) -> só o balanceador
#   app     (x.x.2.0/24) -> VM, sem IP público
#   dados   (x.x.3.0/24) -> bancos MySQL, sem IP público
# ============================================================

# ------------------------------------------------------------
# Trava anti-conflito: a faixa nova não pode sobrepor nenhuma VCN
# já existente nesta região, em nenhum compartimento da conta.
# ------------------------------------------------------------
data "oci_identity_compartments" "todos" {
  compartment_id            = var.tenancy_ocid
  compartment_id_in_subtree = true
  access_level              = "ACCESSIBLE"
  state                     = "ACTIVE"
}

data "oci_core_vcns" "existentes" {
  for_each = toset(concat(
    [var.tenancy_ocid],
    [for cp in data.oci_identity_compartments.todos.compartments : cp.id if cp.name != local.nome_compartimento]
  ))
  compartment_id = each.value
}

locals {
  cidrs_existentes = distinct(concat(
    flatten([for d in data.oci_core_vcns.existentes : [for v in d.virtual_networks : v.cidr_blocks if v.state != "TERMINATED"]]),
    var.cidrs_extras_em_uso,
  ))

  faixas_existentes = {
    for cidr in local.cidrs_existentes : cidr => {
      ini = sum([for i, o in split(".", cidrhost(cidr, 0)) : tonumber(o) * pow(256, 3 - i)])
      fim = sum([for i, o in split(".", cidrhost(cidr, 0)) : tonumber(o) * pow(256, 3 - i)]) + pow(2, 32 - tonumber(split("/", cidr)[1])) - 1
    } if can(cidrhost(cidr, 0)) && length(split(".", cidr)) == 4
  }
  minha_ini = sum([for i, o in split(".", cidrhost(var.vcn_cidr, 0)) : tonumber(o) * pow(256, 3 - i)])
  minha_fim = local.minha_ini + pow(2, 32 - tonumber(split("/", var.vcn_cidr)[1])) - 1

  cidrs_em_conflito = [for cidr, f in local.faixas_existentes : cidr if f.ini <= local.minha_fim && local.minha_ini <= f.fim]

  sub_publica = cidrsubnet(var.vcn_cidr, 8, 1)
  sub_app     = cidrsubnet(var.vcn_cidr, 8, 2)
  sub_dados   = cidrsubnet(var.vcn_cidr, 8, 3)

  porta_min = 8081
  porta_max = 8099
}

resource "oci_core_vcn" "prod" {
  compartment_id = local.compartimento_id
  cidr_blocks    = [var.vcn_cidr]
  display_name   = "vcn-${local.prefixo}-prod"
  dns_label      = "coopprod"
  defined_tags   = local.tag_compartilhado
  freeform_tags  = local.freeform_tags

  lifecycle {
    precondition {
      condition     = length(local.cidrs_em_conflito) == 0
      error_message = "A faixa ${var.vcn_cidr} sobrepõe rede(s) já existente(s) na conta: ${join(", ", local.cidrs_em_conflito)}. Escolha outro vcn_cidr."
    }
  }
}

# A lista de segurança padrão da OCI libera SSH (22) da internet inteira.
# Aqui ela é esvaziada: todo acesso passa pelos NSGs.
resource "oci_core_default_security_list" "vazia" {
  manage_default_resource_id = oci_core_vcn.prod.default_security_list_id
  display_name               = "sl-${local.prefixo}-padrao-vazia"
  defined_tags               = local.tag_compartilhado
}

resource "oci_core_internet_gateway" "prod" {
  compartment_id = local.compartimento_id
  vcn_id         = oci_core_vcn.prod.id
  display_name   = "igw-${local.prefixo}-prod"
  enabled        = true
  defined_tags   = local.tag_compartilhado
}

resource "oci_core_nat_gateway" "prod" {
  compartment_id = local.compartimento_id
  vcn_id         = oci_core_vcn.prod.id
  display_name   = "nat-${local.prefixo}-prod"
  defined_tags   = local.tag_compartilhado
}

data "oci_core_services" "todos" {
  filter {
    name   = "name"
    values = ["All .* Services In Oracle Services Network"]
    regex  = true
  }
}

resource "oci_core_service_gateway" "prod" {
  compartment_id = local.compartimento_id
  vcn_id         = oci_core_vcn.prod.id
  display_name   = "sgw-${local.prefixo}-prod"
  defined_tags   = local.tag_compartilhado
  services {
    service_id = data.oci_core_services.todos.services[0].id
  }
}

resource "oci_core_route_table" "publica" {
  compartment_id = local.compartimento_id
  vcn_id         = oci_core_vcn.prod.id
  display_name   = "rt-${local.prefixo}-publica"
  defined_tags   = local.tag_compartilhado
  route_rules {
    destination       = "0.0.0.0/0"
    destination_type  = "CIDR_BLOCK"
    network_entity_id = oci_core_internet_gateway.prod.id
  }
}

resource "oci_core_route_table" "privada" {
  compartment_id = local.compartimento_id
  vcn_id         = oci_core_vcn.prod.id
  display_name   = "rt-${local.prefixo}-privada"
  defined_tags   = local.tag_compartilhado
  route_rules {
    destination       = "0.0.0.0/0"
    destination_type  = "CIDR_BLOCK"
    network_entity_id = oci_core_nat_gateway.prod.id
  }
  route_rules {
    destination       = data.oci_core_services.todos.services[0].cidr_block
    destination_type  = "SERVICE_CIDR_BLOCK"
    network_entity_id = oci_core_service_gateway.prod.id
  }
}

# Sub-rede dos bancos: só a sub-rede da aplicação (onde também fica o Bastion) chega no MySQL.
resource "oci_core_security_list" "dados" {
  compartment_id = local.compartimento_id
  vcn_id         = oci_core_vcn.prod.id
  display_name   = "sl-${local.prefixo}-dados"
  defined_tags   = local.tag_compartilhado

  dynamic "ingress_security_rules" {
    for_each = [3306, 33060]
    content {
      protocol    = "6"
      source      = local.sub_app
      description = "MySQL a partir da sub-rede da aplicação"
      tcp_options {
        min = ingress_security_rules.value
        max = ingress_security_rules.value
      }
    }
  }
}

# Saídas do Bastion (que fica na sub-rede da aplicação e não usa NSG):
# SSH para a VM e túnel para os bancos. Sem isto o Bastion não alcança nada.
resource "oci_core_security_list" "app_bastion" {
  compartment_id = local.compartimento_id
  vcn_id         = oci_core_vcn.prod.id
  display_name   = "sl-${local.prefixo}-app-bastion"
  defined_tags   = local.tag_compartilhado

  egress_security_rules {
    protocol         = "6"
    destination      = local.sub_app
    destination_type = "CIDR_BLOCK"
    description      = "Bastion -> SSH da VM"
    tcp_options {
      min = 22
      max = 22
    }
  }

  dynamic "egress_security_rules" {
    for_each = [3306, 33060]
    content {
      protocol         = "6"
      destination      = local.sub_dados
      destination_type = "CIDR_BLOCK"
      description      = "Bastion -> MySQL (túnel administrativo)"
      tcp_options {
        min = egress_security_rules.value
        max = egress_security_rules.value
      }
    }
  }
}

resource "oci_core_subnet" "publica" {
  compartment_id    = local.compartimento_id
  vcn_id            = oci_core_vcn.prod.id
  cidr_block        = local.sub_publica
  display_name      = "sub-${local.prefixo}-publica"
  dns_label         = "publica"
  route_table_id    = oci_core_route_table.publica.id
  security_list_ids = [oci_core_vcn.prod.default_security_list_id]
  defined_tags      = local.tag_compartilhado
}

resource "oci_core_subnet" "app" {
  compartment_id             = local.compartimento_id
  vcn_id                     = oci_core_vcn.prod.id
  cidr_block                 = local.sub_app
  display_name               = "sub-${local.prefixo}-app"
  dns_label                  = "app"
  prohibit_public_ip_on_vnic = true
  route_table_id             = oci_core_route_table.privada.id
  security_list_ids          = [oci_core_vcn.prod.default_security_list_id, oci_core_security_list.app_bastion.id]
  defined_tags               = local.tag_compartilhado
}

resource "oci_core_subnet" "dados" {
  compartment_id             = local.compartimento_id
  vcn_id                     = oci_core_vcn.prod.id
  cidr_block                 = local.sub_dados
  display_name               = "sub-${local.prefixo}-dados"
  dns_label                  = "dados"
  prohibit_public_ip_on_vnic = true
  route_table_id             = oci_core_route_table.privada.id
  security_list_ids          = [oci_core_security_list.dados.id]
  defined_tags               = local.tag_compartilhado
}

# ------------------------------------------------------------
# NSGs (firewall de rede)
# ------------------------------------------------------------
resource "oci_core_network_security_group" "lb" {
  compartment_id = local.compartimento_id
  vcn_id         = oci_core_vcn.prod.id
  display_name   = "nsg-${local.prefixo}-lb"
  defined_tags   = local.tag_compartilhado
}

resource "oci_core_network_security_group" "app" {
  compartment_id = local.compartimento_id
  vcn_id         = oci_core_vcn.prod.id
  display_name   = "nsg-${local.prefixo}-app"
  defined_tags   = local.tag_compartilhado
}

resource "oci_core_network_security_group_security_rule" "lb_entrada" {
  for_each                  = toset(["80", "443"])
  network_security_group_id = oci_core_network_security_group.lb.id
  direction                 = "INGRESS"
  protocol                  = "6"
  source                    = "0.0.0.0/0"
  source_type               = "CIDR_BLOCK"
  description               = "Internet -> balanceador (${each.value})"
  tcp_options {
    destination_port_range {
      min = tonumber(each.value)
      max = tonumber(each.value)
    }
  }
}

resource "oci_core_network_security_group_security_rule" "lb_para_app" {
  network_security_group_id = oci_core_network_security_group.lb.id
  direction                 = "EGRESS"
  protocol                  = "6"
  destination               = oci_core_network_security_group.app.id
  destination_type          = "NETWORK_SECURITY_GROUP"
  description               = "Balanceador -> portas das cooperativas na VM"
  tcp_options {
    destination_port_range {
      min = local.porta_min
      max = local.porta_max
    }
  }
}

resource "oci_core_network_security_group_security_rule" "app_do_lb" {
  network_security_group_id = oci_core_network_security_group.app.id
  direction                 = "INGRESS"
  protocol                  = "6"
  source                    = oci_core_network_security_group.lb.id
  source_type               = "NETWORK_SECURITY_GROUP"
  description               = "Só o balanceador chega nas portas das cooperativas"
  tcp_options {
    destination_port_range {
      min = local.porta_min
      max = local.porta_max
    }
  }
}

resource "oci_core_network_security_group_security_rule" "app_ssh_bastion" {
  network_security_group_id = oci_core_network_security_group.app.id
  direction                 = "INGRESS"
  protocol                  = "6"
  source                    = local.sub_app
  source_type               = "CIDR_BLOCK"
  description               = "SSH somente via Bastion (o Bastion fica na sub-rede da aplicação)"
  tcp_options {
    destination_port_range {
      min = 22
      max = 22
    }
  }
}

resource "oci_core_network_security_group_security_rule" "app_saida" {
  network_security_group_id = oci_core_network_security_group.app.id
  direction                 = "EGRESS"
  protocol                  = "all"
  destination               = "0.0.0.0/0"
  destination_type          = "CIDR_BLOCK"
  description               = "Saída da aplicação (eSocial, bancos, e-mail, atualizações) via NAT"
}
