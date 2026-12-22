# ============================================================
# Compartimento novo, tag de custo e IAM restrito a ele
# ============================================================

resource "oci_identity_compartment" "prod" {
  provider       = oci.home
  compartment_id = var.tenancy_ocid
  name           = local.nome_compartimento
  description    = "Produção das cooperativas (ATESA, Goldcooper, Deltacooper). Gerenciado por Terraform: infra/oci/producao."
  enable_delete  = false # em um destroy, só sai do estado; nunca é apagado
  freeform_tags  = local.freeform_tags
}

resource "oci_identity_tag_namespace" "custos" {
  count          = var.criar_tag_custos ? 1 : 0
  provider       = oci.home
  compartment_id = var.tenancy_ocid
  name           = "custos"
  description    = "Rateio de custos. Gerenciado por Terraform: infra/oci/producao."
}

resource "oci_identity_tag" "cooperativa" {
  count            = var.criar_tag_custos ? 1 : 0
  provider         = oci.home
  tag_namespace_id = oci_identity_tag_namespace.custos[0].id
  name             = "cooperativa"
  description      = "Cooperativa dona do recurso (ATESA, GOLDCOOPER, DELTACOOPER ou COMPARTILHADO)"
  is_cost_tracking = true
}

# Compartimento e tag novos levam alguns minutos para valer em todas as regiões.
resource "time_sleep" "propagacao" {
  depends_on      = [oci_identity_tag.cooperativa]
  create_duration = "180s"
  triggers = {
    compartimento_id = oci_identity_compartment.prod.id
  }
}

resource "oci_identity_group" "admins" {
  count          = var.criar_grupos_iam ? 1 : 0
  provider       = oci.home
  compartment_id = var.tenancy_ocid
  name           = "${local.prefixo}-prod-admins"
  description    = "Administradores da produção das cooperativas (só o compartimento ${local.nome_compartimento})."
}

resource "oci_identity_dynamic_group" "vm" {
  count          = var.criar_grupos_iam ? 1 : 0
  provider       = oci.home
  compartment_id = var.tenancy_ocid
  name           = "${local.prefixo}-prod-vms"
  description    = "VM da aplicação das cooperativas (lê segredos e grava nos buckets)."
  matching_rule  = "ALL {instance.compartment.id = '${oci_identity_compartment.prod.id}'}"
}

resource "oci_identity_policy" "prod" {
  provider       = oci.home
  depends_on     = [oci_identity_group.admins, oci_identity_dynamic_group.vm]
  compartment_id = var.tenancy_ocid
  name           = "${local.prefixo}-prod-acessos"
  description    = "Acessos restritos ao compartimento ${local.nome_compartimento}."

  statements = concat(
    # Necessário para mover backups antigos para Archive (regra de ciclo de vida).
    ["Allow service objectstorage-${var.regiao} to manage object-family in compartment ${local.nome_compartimento}"],
    var.criar_grupos_iam ? [
      "Allow group ${local.prefixo}-prod-admins to manage all-resources in compartment ${local.nome_compartimento}",
      "Allow dynamic-group ${local.prefixo}-prod-vms to read secret-bundles in compartment ${local.nome_compartimento}",
      "Allow dynamic-group ${local.prefixo}-prod-vms to read buckets in compartment ${local.nome_compartimento}",
      "Allow dynamic-group ${local.prefixo}-prod-vms to manage objects in compartment ${local.nome_compartimento}",
      # HTTPS: a VM emite/renova no Let's Encrypt e grava o certificado na OCI (infra/oci/vm/certificado.sh).
      "Allow dynamic-group ${local.prefixo}-prod-vms to manage leaf-certificate-family in compartment ${local.nome_compartimento}",
    ] : []
  )
}
