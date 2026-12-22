# ============================================================
# Produção das cooperativas na OCI: UMA VM com as 3 cooperativas
#
#   Internet -> WAF -> Load Balancer (um domínio por cooperativa)
#        atesa.*       -> VM:8081  (container da ATESA)
#        goldcooper.*  -> VM:8082  (container da Goldcooper)
#        deltacooper.* -> VM:8083  (container da Deltacooper)
#   Cada cooperativa: MySQL próprio, buckets próprios, senha própria no Vault.
#
# Tudo fica no compartimento novo "cooperativas-prod", com rede própria.
# Nada que já existe na conta é lido para alteração nem modificado.
# ============================================================

terraform {
  required_version = ">= 1.5"
  required_providers {
    oci = {
      source  = "oracle/oci"
      version = ">= 6.0"
    }
    random = {
      source  = "hashicorp/random"
      version = ">= 3.5"
    }
    time = {
      source  = "hashicorp/time"
      version = ">= 0.9"
    }
  }
}

provider "oci" {
  region              = var.regiao
  config_file_profile = var.perfil_oci
  # A OCI acrescenta sozinha as tags de quem criou e quando: não brigar com elas.
  ignore_defined_tags = ["Oracle-Tags.CreatedBy", "Oracle-Tags.CreatedOn"]
}

# Compartimento, tags, grupos e políticas só podem ser criados na região home.
provider "oci" {
  alias               = "home"
  region              = var.regiao_home
  config_file_profile = var.perfil_oci
  ignore_defined_tags = ["Oracle-Tags.CreatedBy", "Oracle-Tags.CreatedOn"]
}

locals {
  prefixo            = "coop"
  nome_compartimento = "cooperativas-prod"

  # Recursos compartilhados (VM, LB, rede) levam a tag COMPARTILHADO;
  # banco e buckets levam o nome da cooperativa (rateio na fatura).
  tag_compartilhado = { "custos.cooperativa" = "COMPARTILHADO" }
  tag_coop          = { for k, c in var.cooperativas : k => { "custos.cooperativa" = c.nome } }
  freeform_tags     = { sistema = "gestao-cooperativa", ambiente = "producao", gerenciado_por = "terraform" }

  # Espera a propagação do compartimento e da tag antes de usar.
  compartimento_id = time_sleep.propagacao.triggers["compartimento_id"]

  buckets = merge(
    { for k, c in var.cooperativas : "${k}-arquivos" => { coop = k, versionamento = "Enabled", archive = false } },
    { for k, c in var.cooperativas : "${k}-backups" => { coop = k, versionamento = "Disabled", archive = true } },
  )
}
