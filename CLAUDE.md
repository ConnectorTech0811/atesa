# Sistema ATESA

Sistema de gestão da cooperativa ATESA: comercial, Parâmetro, RA, Benefícios, Monitoramento/Escalas, Supervisão, Faturamento, Financeiro, eSocial e Jurídico.

Histórico das entregas, regras por módulo e interpretações a confirmar com o cliente:
https://claude.ai/artifact/4UegB1Ty9DgVT8qPdNL4TG

## Estrutura

- `frontend/`: React + Vite (`frontend/src/pages`, `utils`, `auth`).
- `backend/*-service`: serviços Node/Express (regioes, usuarios, empresas, comercial, parametro, ra, beneficios, taxas, supervisao) + `gateway` (local) + `shared`.
- `api/index.js`: entrada única na Vercel (produção). Limite de 15 s por requisição.
- Banco: MySQL na HostGator. Tabelas novas costumam ser criadas no primeiro uso.
- `npm run dev` na raiz sobe tudo; o front roda na porta 8100.
- Testes do supervisao-service: `npm test` em `backend/supervisao-service`.

## Regras de trabalho

- **O banco do `.env` é produção.** Nada de testes de escrita nele, nem com transação e rollback (em 29/10/2026 um teste assim gravou dados reais). Para testar escrita, use MySQL descartável no Docker (porta 3307) com a estrutura copiada.
- O `npm run dev` aponta para esse mesmo banco: subir o servidor local pode criar tabelas em produção.
- eSocial fica na Produção Restrita. Produção só com `ESOCIAL_LIBERAR_PRODUCAO=true`.
- Não invente regra financeira, fiscal, bancária ou de cálculo que a ATESA não confirmou. Quando precisar escolher, registre como "a confirmar".
- Arquivos reais de remessa/retorno bancário, planilhas de cooperados e certificados nunca entram no repositório.

## Permissões

- Regra única em `backend/shared/src/permissoes.js` e espelhada em `frontend/src/auth/regrasPermissao.ts`.
- Toda rota nova que altera dados usa `exigirPermissao('modulo.item')`; todo botão novo usa `temPermissao` com o mesmo item.
- Perfil ou módulo novo: atualizar `MODULOS_PADRAO` nos dois arquivos.

## Pontos de atenção

- Alterações de escala, horário, substituição e ajuste de apontamento passam pela trava de fechamento (`exigirEdicaoLiberada`).
- Rotas de Escalas filtram o cliente pela região da escalista (`permitidosDe(req)`).
- Regras de marcação do App do Cooperado ficam em `frontend/src/pages/regrasJornadaApp.ts`.
- Alíquotas podem estar gravadas como fração (0,0065) ou percentual (0,65): use `frontend/src/utils/aliquotas.ts`.
- `FUNCTION_INVOCATION_TIMEOUT` na Vercel quase sempre é o MySQL da HostGator fora do ar ou sem conexões livres.
