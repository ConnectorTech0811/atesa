# ============================================================
# Recursos PRÓPRIOS de cada cooperativa (um conjunto por entrada
# em var.cooperativas): banco MySQL, buckets e senha no Vault.
# Manutenção/restauração do banco de uma não afeta as outras.
# ============================================================

# ------------------------------------------------------------
# MySQL HeatWave, um por cooperativa (sem o HeatWave cluster de análise)
# ------------------------------------------------------------
resource "random_password" "mysql_admin" {
  for_each         = var.cooperativas
  length           = 28
  special          = true
  override_special = "!#%*-_=+"
  min_upper        = 2
  min_lower        = 2
  min_numeric      = 2
  min_special      = 2
}

# Mesmo comportamento do MySQL atual da HostGator (5.7): modo não estrito,
# horário de Brasília (o sistema usa NOW()/CURDATE()) e pacotes de até 256 MB.
resource "oci_mysql_mysql_configuration" "coop" {
  compartment_id = local.compartimento_id
  shape_name     = var.mysql_shape
  display_name   = "mysql-config-${local.prefixo}"
  description    = "Compatível com a HostGator: sql_mode não estrito, fuso -03:00, max_allowed_packet 256 MB"
  defined_tags   = local.tag_compartilhado

  variables {
    sql_mode           = "NO_ENGINE_SUBSTITUTION"
    time_zone          = "-03:00"
    max_allowed_packet = 268435456
  }
}

resource "oci_mysql_mysql_db_system" "coop" {
  for_each            = var.cooperativas
  compartment_id      = local.coop_compartimento[each.key]
  availability_domain = local.ad
  display_name        = "${each.key}-mysql"
  hostname_label      = "${each.key}-mysql"
  shape_name          = var.mysql_shape
  subnet_id           = oci_core_subnet.dados.id
  is_highly_available = false
  admin_username      = "${each.key}_admin"
  admin_password      = random_password.mysql_admin[each.key].result
  configuration_id    = oci_mysql_mysql_configuration.coop.id
  crash_recovery      = "ENABLED"
  defined_tags        = local.tag_coop[each.key]
  freeform_tags       = merge(local.freeform_tags, { cooperativa = each.key })

  data_storage_size_in_gb = each.value.mysql_storage_gb
  data_storage {
    is_auto_expand_storage_enabled = true
    max_storage_size_in_gbs        = var.mysql_storage_max_gb
  }

  backup_policy {
    is_enabled        = true
    retention_in_days = var.mysql_backup_dias
    window_start_time = "06:00" # UTC = 03:00 em Brasília
    pitr_policy {
      is_enabled = true
    }
  }

  maintenance {
    window_start_time = "SUN 07:00" # UTC = domingo 04:00 em Brasília
  }

  deletion_policy {
    is_delete_protected        = true
    automatic_backup_retention = "RETAIN"
    final_backup               = "REQUIRE_FINAL_BACKUP"
  }

  lifecycle {
    prevent_destroy = true
    ignore_changes  = [admin_password, defined_tags, data_storage_size_in_gb]
  }
}

# ------------------------------------------------------------
# Object Storage: <coop>-arquivos (com versões) e <coop>-backups (Archive após 30 dias)
# ------------------------------------------------------------
data "oci_objectstorage_namespace" "ns" {
  compartment_id = var.tenancy_ocid
}

resource "oci_objectstorage_bucket" "coop" {
  for_each       = local.buckets
  compartment_id = local.coop_compartimento[each.value.coop]
  namespace      = data.oci_objectstorage_namespace.ns.namespace
  name           = each.key
  access_type    = "NoPublicAccess"
  storage_tier   = "Standard"
  versioning     = each.value.versionamento
  defined_tags   = local.tag_coop[each.value.coop]
  freeform_tags  = merge(local.freeform_tags, { cooperativa = each.value.coop })

  lifecycle {
    prevent_destroy = true
  }
}

resource "oci_objectstorage_object_lifecycle_policy" "backups" {
  for_each   = { for k, b in local.buckets : k => b if b.archive }
  depends_on = [oci_identity_policy.prod]
  namespace  = data.oci_objectstorage_namespace.ns.namespace
  bucket     = oci_objectstorage_bucket.coop[each.key].name

  rules {
    name        = "backups-para-archive-30-dias"
    action      = "ARCHIVE"
    is_enabled  = true
    target      = "objects"
    time_amount = 30
    time_unit   = "DAYS"
  }
}

# ------------------------------------------------------------
# Vault: senha do MySQL de cada cooperativa (certificado A1 do eSocial
# e chaves bancárias entram aqui também, pelo console).
# Fica no compartimento compartilhado: o cliente NÃO lê as senhas.
# ------------------------------------------------------------
resource "oci_kms_vault" "prod" {
  compartment_id = local.compartimento_id
  display_name   = "vault-${local.prefixo}-prod"
  vault_type     = "DEFAULT"
  defined_tags   = local.tag_compartilhado
}

resource "oci_kms_key" "segredos" {
  compartment_id      = local.compartimento_id
  display_name        = "chave-${local.prefixo}-segredos"
  management_endpoint = oci_kms_vault.prod.management_endpoint
  protection_mode     = "SOFTWARE"
  defined_tags        = local.tag_compartilhado

  key_shape {
    algorithm = "AES"
    length    = 32
  }
}

resource "oci_vault_secret" "mysql_admin" {
  for_each       = var.cooperativas
  compartment_id = local.compartimento_id
  vault_id       = oci_kms_vault.prod.id
  key_id         = oci_kms_key.segredos.id
  secret_name    = "${each.key}-mysql-admin"
  description    = "Usuário e senha do admin do MySQL da ${each.value.nome}"
  defined_tags   = local.tag_coop[each.key]

  secret_content {
    content_type = "BASE64"
    content = base64encode(jsonencode({
      host    = oci_mysql_mysql_db_system.coop[each.key].ip_address
      porta   = 3306
      usuario = oci_mysql_mysql_db_system.coop[each.key].admin_username
      senha   = random_password.mysql_admin[each.key].result
    }))
  }

  lifecycle {
    ignore_changes = [secret_content]
  }
}
