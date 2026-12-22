output "ip_publico_balanceador" {
  description = "Na virada, apontar os domínios das cooperativas para este IP."
  value       = [for ip in oci_load_balancer_load_balancer.prod.ip_address_details : ip.ip_address if ip.is_public]
}

output "vm_ip_privado" {
  value = oci_core_instance.app.private_ip
}

output "vm_id" {
  value = oci_core_instance.app.id
}

output "bastion_id" {
  value = oci_bastion_bastion.prod.id
}

output "cooperativas" {
  description = "O que cada cooperativa recebeu."
  value = {
    for k, c in var.cooperativas : k => {
      porta_na_vm   = c.porta
      dominios      = c.dominios
      https         = contains(keys(local.coops_com_certificado), k)
      em_manutencao = c.em_manutencao
      mysql_ip      = oci_mysql_mysql_db_system.coop[k].ip_address
      mysql_usuario = oci_mysql_mysql_db_system.coop[k].admin_username
      segredo_mysql = oci_vault_secret.mysql_admin[k].id
      buckets       = ["${k}-arquivos", "${k}-backups"]
      compartimento = oci_identity_compartment.coop[k].id
      grupo_cliente = oci_identity_group.cliente[k].name
      link_cliente  = "https://cloud.oracle.com/mysql/db-systems?region=${var.regiao}&compartmentId=${oci_identity_compartment.coop[k].id}"
    }
  }
}

output "redes_existentes_verificadas" {
  description = "Faixas já existentes na conta comparadas com a nova (nenhuma pode sobrepor)."
  value       = local.cidrs_existentes
}

output "waf_capacidades_aplicadas" {
  value = keys(local.waf_caps)
}

output "senhas_iniciais_clientes" {
  description = "Senha temporária de cada usuário de cliente (troca obrigatória no 1º acesso). Ver com: terraform output -json senhas_iniciais_clientes"
  value       = { for k, p in oci_identity_ui_password.cliente : k => p.password }
  sensitive   = true
}

output "login_console" {
  value = "https://cloud.oracle.com/?region=${var.regiao}"
}
