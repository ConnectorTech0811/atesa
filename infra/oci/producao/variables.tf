variable "tenancy_ocid" {
  description = "OCID da conta (tenancy). Fica em ~/.oci/config."
  type        = string
}

variable "regiao" {
  type    = string
  default = "sa-saopaulo-1"
}

variable "regiao_home" {
  description = "Região home da conta (console: Governance > Tenancy Details)."
  type        = string
}

variable "perfil_oci" {
  type    = string
  default = "DEFAULT"
}

variable "criar_tag_custos" {
  description = "Cria o namespace de tag 'custos' (desligue se ele já existir na conta)."
  type        = bool
  default     = true
}

variable "criar_grupos_iam" {
  description = "Cria grupo de administradores e grupo dinâmico da VM (desligue se a conta usar Identity Domains sem o domínio Default)."
  type        = bool
  default     = true
}

# ------------------------------------------------------------
# Cooperativas
# Acrescentar uma cooperativa = acrescentar uma entrada. O plan mostra
# só os recursos novos dela; as que já existem não são alteradas.
# ------------------------------------------------------------
variable "cooperativas" {
  type = map(object({
    nome                       = string       # ATESA
    porta                      = number       # porta do container na VM (8081-8099)
    dominios                   = list(string) # domínios que o LB encaminha para ela
    certificado_arquivo        = optional(string, "")
    certificado_chave_arquivo  = optional(string, "")
    certificado_cadeia_arquivo = optional(string, "")
    # Certificado no serviço de Certificados da OCI (emitido/renovado pela VM: infra/oci/vm/certificado.sh)
    certificado_oci_id = optional(string, "")
    mysql_storage_gb   = optional(number, 50)
    em_manutencao      = optional(bool, false) # true = página de manutenção só para ela

    # Acesso do cliente ao console da OCI (só o compartimento dele).
    # Criar usuário dispara e-mail/convite para a pessoa: preencher só quando combinado.
    usuarios_cliente      = optional(list(object({ nome = string, email = string })), [])
    emails_alerta_cliente = optional(list(string), []) # recebe só os alertas desta cooperativa
  }))

  validation {
    condition     = alltrue([for k, c in var.cooperativas : can(regex("^[a-z][a-z0-9]{1,11}$", k))])
    error_message = "A chave de cada cooperativa deve ter de 2 a 12 letras minúsculas/números (ex.: atesa)."
  }
  validation {
    condition     = alltrue([for k, c in var.cooperativas : c.porta >= 8081 && c.porta <= 8099])
    error_message = "As portas das cooperativas devem ficar entre 8081 e 8099."
  }
  validation {
    condition     = length(distinct([for c in var.cooperativas : c.porta])) == length(var.cooperativas)
    error_message = "Cada cooperativa precisa de uma porta diferente."
  }
  validation {
    condition     = alltrue([for c in var.cooperativas : length(c.dominios) > 0])
    error_message = "Informe pelo menos um domínio por cooperativa."
  }
  validation {
    condition     = length(distinct(flatten([for c in var.cooperativas : c.dominios]))) == length(flatten([for c in var.cooperativas : c.dominios]))
    error_message = "Um domínio não pode estar em duas cooperativas."
  }
}

# ------------------------------------------------------------
# Rede
# ------------------------------------------------------------
variable "vcn_cidr" {
  description = "Faixa da rede nova. Não pode sobrepor nenhuma VCN existente (verificado no plan)."
  type        = string
  default     = "10.10.0.0/16"
}

variable "cidrs_extras_em_uso" {
  description = "Faixas fora da OCI desta região (VPN, escritório) que também não podem sobrepor."
  type        = list(string)
  default     = []
}

# ------------------------------------------------------------
# VM (compartilhada pelas cooperativas)
# ------------------------------------------------------------
variable "ssh_public_key_arquivo" {
  type = string
}

variable "vm_shape" {
  type    = string
  default = "VM.Standard.E5.Flex"
}

variable "vm_ocpus" {
  type    = number
  default = 2
}

variable "vm_memoria_gb" {
  type    = number
  default = 16
}

variable "vm_disco_gb" {
  type    = number
  default = 100
}

variable "caminho_health" {
  description = "Verificação de saúde de cada cooperativa (na porta dela)."
  type        = string
  default     = "/api/health"
}

# ------------------------------------------------------------
# Banco, balanceador, WAF
# ------------------------------------------------------------
variable "mysql_shape" {
  type    = string
  default = "MySQL.2"
}

variable "mysql_storage_max_gb" {
  type    = number
  default = 400
}

variable "mysql_backup_dias" {
  type    = number
  default = 14
}

variable "lb_banda_mbps" {
  type    = number
  default = 10
}

variable "waf_modo" {
  description = "registrar = só registra ataques no log (primeiras semanas); bloquear = bloqueia."
  type        = string
  default     = "registrar"
  validation {
    condition     = contains(["registrar", "bloquear"], var.waf_modo)
    error_message = "waf_modo deve ser registrar ou bloquear."
  }
}

variable "waf_capacidades" {
  description = "Chaves das proteções OWASP. Só as que existirem na OCI são aplicadas."
  type        = list(string)
  default     = ["9300000", "9320000", "9410000", "9420000"]
}

variable "waf_limite_req_por_minuto" {
  description = "Requisições por minuto por IP (vários cooperados podem sair pelo mesmo IP da operadora)."
  type        = number
  default     = 1200
}

# ------------------------------------------------------------
# Acesso administrativo, alertas e orçamento
# ------------------------------------------------------------
variable "bastion_ips_permitidos" {
  description = "IPs (CIDR) que podem abrir sessão no Bastion, ex.: IP fixo do escritório."
  type        = list(string)
}

variable "emails_alerta" {
  type = list(string)
}

variable "orcamento_mensal_usd" {
  type    = number
  default = 300
}
