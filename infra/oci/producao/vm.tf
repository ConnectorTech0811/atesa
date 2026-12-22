# ============================================================
# A VM única das cooperativas (sem IP público)
# Cada cooperativa roda no próprio container, na própria porta,
# com limite de CPU/memória (ver README: "Na VM").
# ============================================================

data "oci_identity_availability_domains" "ads" {
  compartment_id = var.tenancy_ocid
}

data "oci_core_images" "oracle_linux" {
  compartment_id           = var.tenancy_ocid
  operating_system         = "Oracle Linux"
  operating_system_version = "9"
  shape                    = var.vm_shape
  sort_by                  = "TIMECREATED"
  sort_order               = "DESC"
}

locals {
  ad = data.oci_identity_availability_domains.ads.availability_domains[0].name
}

resource "oci_core_instance" "app" {
  compartment_id      = local.compartimento_id
  availability_domain = local.ad
  display_name        = "${local.prefixo}-app-01"
  shape               = var.vm_shape
  defined_tags        = local.tag_compartilhado
  freeform_tags       = local.freeform_tags

  shape_config {
    ocpus         = var.vm_ocpus
    memory_in_gbs = var.vm_memoria_gb
  }

  create_vnic_details {
    subnet_id        = oci_core_subnet.app.id
    assign_public_ip = false
    nsg_ids          = [oci_core_network_security_group.app.id]
    hostname_label   = "${local.prefixo}-app-01"
    display_name     = "vnic-${local.prefixo}-app-01"
  }

  source_details {
    source_type             = "image"
    source_id               = data.oci_core_images.oracle_linux.images[0].id
    boot_volume_size_in_gbs = var.vm_disco_gb
    boot_volume_vpus_per_gb = 10 # Balanced
  }

  metadata = {
    ssh_authorized_keys = trimspace(file(pathexpand(var.ssh_public_key_arquivo)))
    user_data = base64encode(templatefile("${path.module}/cloud-init.yaml", {
      porta_min = local.porta_min
      porta_max = local.porta_max
    }))
  }

  agent_config {
    plugins_config {
      name          = "Bastion"
      desired_state = "ENABLED"
    }
  }

  instance_options {
    are_legacy_imds_endpoints_disabled = true
  }

  lifecycle {
    # Imagem nova do Oracle Linux ou mudança no cloud-init NÃO recriam a VM.
    ignore_changes  = [source_details[0].source_id, metadata, defined_tags]
    prevent_destroy = true
  }
}

data "oci_core_volume_backup_policies" "oracle" {}

resource "oci_core_volume_backup_policy_assignment" "boot" {
  asset_id  = oci_core_instance.app.boot_volume_id
  policy_id = one([for p in data.oci_core_volume_backup_policies.oracle.volume_backup_policies : p.id if lower(p.display_name) == "silver"])
}
