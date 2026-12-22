# Infraestrutura OCI das cooperativas (produção)

**Uma VM nova** com as 3 cooperativas. O **balanceador separa cada cooperativa pelo domínio**, e cada uma tem banco, arquivos e senha próprios. Tudo fica num compartimento e numa rede **novos**, apartados do que já existe na conta.

```
Internet ─► WAF ─► Load Balancer (1 IP público)
                     ├─ atesa.*        ─► VM:8081  container ATESA        ─► MySQL atesa-mysql
                     ├─ goldcooper.*   ─► VM:8082  container Goldcooper   ─► MySQL goldcooper-mysql
                     └─ deltacooper.*  ─► VM:8083  container Deltacooper  ─► MySQL deltacooper-mysql
```

## Acesso do cliente (ambiente "abaixo" da conta da ConnectorTech)

```
Conta OCI da ConnectorTech (paga a Oracle; Pay As You Go)
└─ cooperativas-prod      só ConnectorTech: VM única, LB, WAF, rede, Vault (senhas)
   ├─ atesa               cliente ATESA: banco, backups, arquivos, métricas (somente leitura)
   ├─ goldcooper          cliente Goldcooper: só o dele
   └─ deltacooper         cliente Deltacooper: só o dele
```

- Cada cooperativa tem o grupo `<coop>-cliente`, com **somente leitura** no próprio compartimento. O cliente vê o estado do banco, os backups, as métricas e os arquivos, e baixa os arquivos dele. Ele **não** vê a VM, o LB, o WAF, as senhas nem as outras cooperativas, e não altera nada.
- Para liberar o acesso, preencha `usuarios_cliente` (nome e e-mail) e `emails_alerta_cliente` na cooperativa e rode o `apply`. A pessoa recebe uma senha temporária (`terraform output -json senhas_iniciais_clientes`) e troca no primeiro acesso. Recomenda-se ativar o MFA.
- Conta-filha (Organization Management) **não** é possível em Pay As You Go: o limite é 0. Exigiria contrato anual (Universal Credits) e não permite dividir a VM entre contas.

## Manutenção: o que afeta quem

| Ação | Afeta |
|---|---|
| Publicar versão, reiniciar ou parar o container da ATESA | **só a ATESA** (o LB tira só ela; as outras seguem) |
| `em_manutencao = true` na ATESA | **só os domínios da ATESA** recebem a página "Sistema em manutenção" |
| Restaurar backup, trocar senha ou manutenção do MySQL da ATESA | **só a ATESA** |
| Falha da aplicação da ATESA | **só a ATESA** (alerta `atesa-fora-do-ar`) |
| Reiniciar/atualizar o Linux, redimensionar ou falha da VM | **as 3**: fazer de madrugada. Só uma 2ª VM elimina isso |
| ATESA consumindo CPU/memória demais | as 3 ficam lentas: por isso cada container tem limite (ver "Na VM") |

## Separação do que já existe na conta

- Compartimento novo `cooperativas-prod`; nada fora dele é alterado.
- Rede nova `10.10.0.0/16`, sem ligação com a rede existente. **O `plan` lê todas as redes da conta e para com erro se houver sobreposição.**
- A lista de segurança padrão da OCI (SSH aberto para a internet) é esvaziada; o acesso só passa pelos NSGs: internet → LB (80/443) → VM (8081-8099); VM → MySQL (3306); SSH só pelo Bastion.
- O Terraform só gerencia o que ele criou. VM, bancos e buckets têm `prevent_destroy`, então um `terraform destroy` falha de propósito.
- Incluir a Goldcooper ou a Deltacooper é acrescentar uma entrada em `cooperativas`: o plan mostra só os recursos novos dela.

## O que é criado

- **Compartilhado:** VM E5.Flex 2 OCPU / 16 GB / 100 GB Balanced, Oracle Linux 9 com Docker, sem IP público, backup Silver. Load Balancer 10 Mbps, WAF (OWASP, limite por IP, manutenção por cooperativa), Vault, Bastion, logs, alertas e orçamento.
- **Por cooperativa:** MySQL HeatWave MySQL.2 (50 GB com expansão automática, backup diário de 14 dias + PITR, proteção contra exclusão, sem HeatWave cluster). Buckets `<coop>-arquivos` (com versões) e `<coop>-backups` (Archive após 30 dias). Senha do MySQL no Vault. Backend set, verificação de saúde e listener com os domínios da cooperativa. Alertas `<coop>-fora-do-ar` e `<coop>-mysql-cpu-alta`.
- Tag de custo `custos.cooperativa`: banco e buckets com o nome da cooperativa; VM, LB e rede como COMPARTILHADO.

**Custo (preços de 07/12/2026):** só a ATESA ≈ US$ 130/mês. Com as 3 ≈ **US$ 246,67/mês (R$ 1.356,70)**. Some ~US$ 9 (LB) e ~US$ 5 (WAF) se a conta já usar os gratuitos.

## Passo a passo

1. Instalar as ferramentas: `brew install oci-cli hashicorp/tap/terraform`
2. Gerar a chave de API com `oci setup config` e colar a chave pública em *Console → Perfil → API keys → Add API key* (usuário administrador).
3. Verificar a conta, **somente leitura**: `./verificar-conta.sh DEFAULT sa-saopaulo-1`. O script mostra Pay As You Go, limites, o que já existe e conflito de rede.
4. Gerar a chave SSH e preencher as variáveis:
   ```
   ssh-keygen -t ed25519 -f ~/.ssh/coop-oci
   cd producao && cp terraform.tfvars.example terraform.tfvars
   ```
   Preencher no `terraform.tfvars`: domínio da ATESA, IP do escritório, e-mails.
5. Gerar o plano:
   ```
   terraform init && terraform plan -out prod.tfplan
   ```
   Conferir que tudo está como `+ create`, **sem nenhum** `~ update` ou `- destroy`. Só então rodar `terraform apply prod.tfplan`. A primeira execução espera 3 minutos pela propagação do compartimento e da tag.
6. Confirmar os e-mails de assinatura dos alertas e anotar `ip_publico_balanceador`.

Teste antes de mexer no DNS: `curl -H "Host: atesa.dominio.com.br" http://<ip_publico_balanceador>/api/health`

## Na VM (publicação das cooperativas: etapa seguinte)

- Uma pasta por cooperativa em `/opt/cooperativas/<coop>`, cada uma com seu `docker compose`, `.env` e banco.
- A porta publicada é a da cooperativa (8081 ATESA, 8082 Goldcooper, 8083 Deltacooper), e `/api/health` precisa responder nela.
- Limite por container (`cpus` e `mem_limit` no compose), por exemplo 0,6 CPU e 4 GB para cada uma, para uma cooperativa não derrubar as outras.
- As atualizações de segurança do Linux são só **baixadas**. A aplicação e o reinício ficam numa janela combinada, porque afetam as 3.

## Manutenção de uma cooperativa

1. `em_manutencao = true` na cooperativa, e `terraform apply`. Só os domínios dela mostram a página de manutenção.
2. Fazer a manutenção (parar ou atualizar o container dela, restaurar o banco dela).
3. `em_manutencao = false`, e `terraform apply`.

Para uma atualização rápida (reiniciar o container), nem é preciso o passo 1: o LB percebe e tira só ela por alguns segundos.

## Cuidados

- `terraform.tfstate` contém as senhas do MySQL. Não vai para o git (ver `.gitignore`) e deve ficar em local seguro; o ideal é guardar o estado num bucket.
- Domínios só são apontados para o LB na virada, depois da aplicação publicada e dos dados migrados da HostGator.
- O WAF começa em `waf_modo = "registrar"`. Revisar os logs com uploads de planilha, CNAB e PDF e passar para `"bloquear"` antes da virada.
- As chaves OWASP do WAF são filtradas pelas existentes na OCI: conferir a saída `waf_capacidades_aplicadas`.
- A página de manutenção usa a condição do WAF `i_equals(http.request.host, ...)`: testar uma vez antes da virada.
