import { Router } from 'express';
import { pool } from '../config/database.js';
import {
  buscarEmpresaCompletaPorId,
  atualizarEmpresa,
  atualizarRegiaoEmpresa,
  atualizarTelefoneEmpresa,
  buscarEmpresaPorId,
  buscarEmpresasPorDominioEmail,
  buscarEmpresasPorNomeParecido,
  inserirEmpresa,
  listarEmpresas,
  listarEmpresasPorCriador,
  listarEmpresasPorExecutivo,
  obterMetricasExecutivo,
  verificarEmailDuplicado,
  verificarTelefoneDuplicado,
} from '../repositories/empresasRepository.js';
import { adicionarHistorico, listarHistoricoPorEmpresa } from '../repositories/historicoRepository.js';
import { escolherExecutivo } from '../repositories/rodizioRepository.js';
import { buscarRegiao } from '../clients/regioesServiceClient.js';
import { listarExecutivosPorRegiao } from '../clients/usuariosServiceClient.js';
import { validarCnpj } from '../utils/validarCnpj.js';
import { validarCpf } from '../utils/validarCpf.js';
import { exigirPermissao } from '../../../shared/src/permissoes.js';

const STATUS_HISTORICO_CONSULTOR = [
  'apresentacao_enviada',
  'ligacao',
  'visita_agendada',
  'visita_cancelada',
];

const router = Router();

/** Lê a identidade do usuário autenticado a partir dos cabeçalhos confiáveis
 * injetados pelo gateway (com base no token JWT já verificado). O corpo da
 * requisição nunca é usado para isso, então o usuário não pode forjar quem
 * fez o registro. */
function obterUsuarioAutenticado(req) {
  const id = req.headers['x-usuario-id'];
  const nomeCodificado = req.headers['x-usuario-nome'];
  const tipo = req.headers['x-usuario-tipo'];
  const regiaoId = req.headers['x-usuario-regiao-id'];
  if (!id || !nomeCodificado) return null;
  return {
    id: Number(id),
    nome: decodeURIComponent(nomeCodificado),
    tipo: tipo || null,
    regiaoId: regiaoId ? Number(regiaoId) : null,
  };
}

router.get('/empresas', async (req, res) => {
  const id = req.headers['x-usuario-id'];
  const tipo = req.headers['x-usuario-tipo'];
  const nomeCodificado = req.headers['x-usuario-nome'];
  const nome = nomeCodificado ? decodeURIComponent(nomeCodificado) : '';
  try {
    let empresas;
    if (tipo === 'administrador' || !id) {
      empresas = await listarEmpresas();
    } else if (tipo === 'executivo_contas' || tipo === 'consultor') {
      empresas = await listarEmpresasPorCriador(Number(id), nome);
    } else {
      empresas = await listarEmpresas();
    }
    res.json(empresas);
  } catch (erro) {
    console.error(erro);
    res.status(500).json({ erro: 'Erro ao listar empresas.' });
  }
});

/** Lista as empresas atribuídas ao executivo logado. Admin vê todas. */
router.get('/empresas/executivo', async (req, res) => {
  const id = req.headers['x-usuario-id'];
  const tipo = req.headers['x-usuario-tipo'];
  if (!id) return res.status(401).json({ erro: 'Usuário não identificado.' });
  try {
    const empresas = tipo === 'administrador'
      ? await listarEmpresas()
      : await listarEmpresasPorExecutivo(Number(id));
    res.json(empresas);
  } catch (erro) {
    console.error(erro);
    res.status(500).json({ erro: 'Erro ao listar empresas do executivo.' });
  }
});

/** Verifica se já existe empresa cadastrada com o mesmo domínio de e-mail. */
router.get('/empresas/verificar-dominio', async (req, res) => {
  const dominio = req.query.dominio;
  if (!dominio || String(dominio).trim().length < 3) return res.json([]);
  try {
    const encontradas = await buscarEmpresasPorDominioEmail(String(dominio).trim().toLowerCase());
    res.json(encontradas);
  } catch (erro) {
    console.error(erro);
    res.status(500).json({ erro: 'Erro ao verificar domínio.' });
  }
});

/** Métricas agregadas do painel executivo: KPIs, funil, distribuição de status. */
router.get('/empresas/metricas', async (req, res) => {
  const id = req.headers['x-usuario-id'];
  const tipo = req.headers['x-usuario-tipo'];
  if (!id) return res.status(401).json({ erro: 'Usuário não identificado.' });
  try {
    const dados = await obterMetricasExecutivo(Number(id), tipo === 'administrador');
    res.json(dados);
  } catch (erro) {
    console.error(erro);
    res.status(500).json({ erro: 'Erro ao obter métricas.' });
  }
});

/** Busca fonética/fuzzy por nome, usada para alertar sobre possível duplicidade antes de salvar. */
router.get('/empresas/buscar', async (req, res) => {
  const nome = req.query.nome;
  if (!nome || String(nome).trim().length < 3) {
    return res.json([]);
  }
  try {
    const encontradas = await buscarEmpresasPorNomeParecido(nome);
    res.json(encontradas);
  } catch (erro) {
    console.error(erro);
    res.status(500).json({ erro: 'Erro ao buscar empresas parecidas.' });
  }
});

router.post('/empresas', exigirPermissao('empresas.criar'), async (req, res) => {
  const {
    cooperativa,
    consultorNome,
    nomeEmpresa,
    cnpj,
    cpf,
    cep,
    rua,
    numero,
    complemento,
    bairro,
    cidade,
    uf,
    emailEmpresa,
    telefoneEmpresa,
    whatsapp,
    representante,
    regiaoId,
    dataPrimeiroContato,
  } = req.body ?? {};

  if (!cooperativa || !nomeEmpresa || !whatsapp || !emailEmpresa) {
    return res.status(400).json({
      erro: 'Preencha os campos obrigatórios: nome da empresa, WhatsApp e e-mail.',
    });
  }

  let cnpjLimpo = null;
  if (cnpj) {
    cnpjLimpo = String(cnpj).replace(/[.\-\/\s]/g, '').toUpperCase();
    if (!validarCnpj(cnpjLimpo)) {
      return res.status(400).json({ erro: 'CNPJ inválido.' });
    }
  }

  let cpfLimpo = null;
  if (cpf) {
    cpfLimpo = String(cpf).replace(/\D/g, '');
    if (!validarCpf(cpfLimpo)) {
      return res.status(400).json({ erro: 'CPF inválido.' });
    }
  }

  // Validação de chaves únicas: e-mail e telefone não podem se repetir
  const emailExistente = await verificarEmailDuplicado(emailEmpresa);
  if (emailExistente) {
    return res.status(409).json({ erro: `E-mail já cadastrado para a empresa "${emailExistente.nome_empresa}".`, campo: 'email' });
  }
  if (telefoneEmpresa) {
    const telExistente = await verificarTelefoneDuplicado(telefoneEmpresa);
    if (telExistente) {
      return res.status(409).json({ erro: `Telefone já cadastrado para a empresa "${telExistente.nome_empresa}".`, campo: 'telefone' });
    }
  }

  // 1. Identificação do criador e verificação se atua como executivo
  const usuarioAutenticado = obterUsuarioAutenticado(req);
  let criadorEhExecutivo = false;
  let criadorNome = usuarioAutenticado?.nome ?? consultorNome ?? null;
  let criadorRegiaoId = usuarioAutenticado?.regiaoId ?? null;

  if (usuarioAutenticado?.id) {
    try {
      const [userRows] = await pool.query(
        'SELECT id, nome, tipo_usuario, eh_executivo, regiao_id FROM usuarios WHERE id = ?',
        [usuarioAutenticado.id]
      );
      if (userRows.length > 0) {
        const u = userRows[0];
        criadorEhExecutivo = u.tipo_usuario === 'executivo_contas' || Boolean(u.eh_executivo);
        if (u.nome) criadorNome = u.nome;
        if (u.regiao_id) criadorRegiaoId = u.regiao_id;
      }
    } catch (errUser) {
      console.error('[Empresas] Erro ao consultar dados do criador:', errUser);
    }
  }

  const regiaoIdFinal = regiaoId ? Number(regiaoId) : (criadorRegiaoId ? Number(criadorRegiaoId) : null);
  let regiao = null;
  let executivosDisponiveis = [];

  if (regiaoIdFinal) {
    try {
      regiao = await buscarRegiao(regiaoIdFinal);
      executivosDisponiveis = await listarExecutivosPorRegiao(regiaoIdFinal);
    } catch (erroReg) {
      console.error('[Empresas] Erro ao validar região/executivos:', erroReg);
    }
  }

  let executivo = null;
  let listaParaRodizio = [];

  if (criadorEhExecutivo && usuarioAutenticado?.id) {
    // 1. Se o criador for Executivo de Contas ou consultor executivo, ele próprio é o executivo da empresa.
    executivo = { id: usuarioAutenticado.id, nome: criadorNome };
  } else {
    // 2. Se não for executivo, define pelo rodízio regional ou geral
    listaParaRodizio = executivosDisponiveis;

    if (usuarioAutenticado?.id && listaParaRodizio.length > 0) {
      const filtradaSemCriador = listaParaRodizio.filter(e => e.id !== usuarioAutenticado.id);
      if (filtradaSemCriador.length > 0) {
        listaParaRodizio = filtradaSemCriador;
      }
    }

    if (listaParaRodizio.length === 0) {
      const [todosExecs] = await pool.query(
        `SELECT id, nome FROM usuarios WHERE ativo = TRUE AND (tipo_usuario = 'executivo_contas' OR (tipo_usuario = 'consultor' AND eh_executivo = TRUE)) ORDER BY criado_em ASC`
      );
      if (todosExecs.length > 0) {
        const semCriador = usuarioAutenticado?.id ? todosExecs.filter(e => e.id !== usuarioAutenticado.id) : todosExecs;
        listaParaRodizio = semCriador.length > 0 ? semCriador : todosExecs;
      }
    }
  }

  // 2. Transação para inserção atômica da empresa e incremento de rodízio (se aplicável)
  const conexao = await pool.getConnection();
  try {
    await conexao.beginTransaction();

    if (!executivo && listaParaRodizio.length > 0) {
      const regiaoParaRodizio = regiaoIdFinal || 1;
      executivo = await escolherExecutivo(conexao, regiaoParaRodizio, listaParaRodizio);
    }

    const id = await inserirEmpresa(conexao, {
      cooperativa,
      consultorNome,
      nomeEmpresa,
      cnpj: cnpjLimpo,
      cpf: cpfLimpo,
      cep,
      rua,
      numero,
      complemento,
      bairro,
      cidade,
      uf,
      emailEmpresa,
      telefoneEmpresa: telefoneEmpresa || null,
      whatsapp: whatsapp || null,
      representante,
      regiaoId: regiao ? regiao.id : (regiaoIdFinal ?? null),
      regiaoNome: regiao?.nome ?? null,
      dataPrimeiroContato: dataPrimeiroContato || null,
      executivoId: executivo?.id ?? null,
      executivoNome: executivo?.nome ?? null,
      criadoPorId: usuarioAutenticado?.id ?? null,
      criadoPorNome: criadorNome,
    });

    await conexao.commit();
    res.status(201).json({ id, executivoNome: executivo?.nome ?? null });
  } catch (erro) {
    await conexao.rollback();
    if (erro.code === 'ER_DUP_ENTRY') {
      // Determina qual campo duplicou para dar mensagem mais precisa
      const msg = /cpf/i.test(erro.sqlMessage ?? '')
        ? 'Já existe uma empresa cadastrada com este CPF.'
        : /cnpj/i.test(erro.sqlMessage ?? '')
          ? 'Já existe uma empresa cadastrada com este CNPJ.'
          : 'Já existe uma empresa com este CNPJ ou CPF.';
      return res.status(409).json({ erro: msg });
    }
    if (erro.code === 'ER_BAD_NULL_ERROR') {
      return res.status(500).json({ erro: `Campo obrigatório no banco de dados não preenchido: ${erro.sqlMessage}. Execute a migração SQL para tornar os campos opcionais.` });
    }
    if (erro.code === 'ER_NO_SUCH_TABLE' || erro.code === 'ER_BAD_FIELD_ERROR') {
      return res.status(500).json({ erro: `Estrutura do banco desatualizada: ${erro.sqlMessage}. Execute as migrações SQL pendentes.` });
    }
    console.error('[POST /empresas]', erro.code, erro.sqlMessage, erro);
    res.status(500).json({ erro: 'Erro ao cadastrar empresa.' });
  } finally {
    conexao.release();
  }
});

// Edição da empresa: Cadastro de Empresas (todos os campos, 2026-11-27) e Painel Executivo (parte dos campos).
// Campo não enviado mantém o valor atual — o Painel Executivo não manda WhatsApp, CPF, consultor nem região
// (2026-12-01: a versão de 27/11 exigia WhatsApp e apagava esses campos). Devolve a empresa atualizada.
// Trocar a região não refaz o rodízio: o executivo de contas continua o mesmo.
router.put('/empresas/:id', exigirPermissao('empresas.editar', 'executivo.editar_empresa'), async (req, res) => {
  const d = req.body ?? {};
  const veio = (k) => Object.prototype.hasOwnProperty.call(d, k) && d[k] !== undefined;
  const texto = (v) => (v === undefined || v === null || String(v).trim() === '' ? null : String(v).trim());
  try {
    const atual = await buscarEmpresaCompletaPorId(req.params.id);
    if (!atual) return res.status(404).json({ erro: 'Empresa não encontrada.' });
    const valor = (k, coluna) => (veio(k) ? texto(d[k]) : (atual[coluna] ?? null));

    const nomeEmpresa = valor('nomeEmpresa', 'nome_empresa');
    const emailEmpresa = valor('emailEmpresa', 'email_empresa');
    const whatsapp = valor('whatsapp', 'whatsapp');
    if (!nomeEmpresa || !emailEmpresa) return res.status(400).json({ erro: 'Nome da empresa e e-mail são obrigatórios.' });
    if (veio('whatsapp') && !whatsapp) return res.status(400).json({ erro: 'Informe o WhatsApp.' });

    let cnpj = atual.cnpj ?? null;
    if (veio('cnpj')) {
      cnpj = texto(d.cnpj) ? String(d.cnpj).replace(/[.\-\/\s]/g, '').toUpperCase() : null;
      if (cnpj && !validarCnpj(cnpj)) return res.status(400).json({ erro: 'CNPJ inválido.' });
    }
    let cpf = atual.cpf ?? null;
    if (veio('cpf')) {
      cpf = texto(d.cpf) ? String(d.cpf).replace(/\D/g, '') : null;
      if (cpf && !validarCpf(cpf)) return res.status(400).json({ erro: 'CPF inválido.' });
    }
    if (veio('cnpj') && veio('cpf') && cnpj && cpf) return res.status(400).json({ erro: 'Informe CNPJ ou CPF, não os dois.' });

    // Unicidade de e-mail/telefone, excluindo a própria empresa
    const emailExistente = await verificarEmailDuplicado(emailEmpresa, req.params.id);
    if (emailExistente) {
      return res.status(409).json({ erro: `E-mail já cadastrado para a empresa "${emailExistente.nome_empresa}".`, campo: 'email' });
    }
    const telefoneEmpresa = valor('telefoneEmpresa', 'telefone_empresa');
    if (veio('telefoneEmpresa') && telefoneEmpresa) {
      const telExistente = await verificarTelefoneDuplicado(telefoneEmpresa, req.params.id);
      if (telExistente) {
        return res.status(409).json({ erro: `Telefone já cadastrado para a empresa "${telExistente.nome_empresa}".`, campo: 'telefone' });
      }
    }
    let regiao = null;
    if (veio('regiaoId') && d.regiaoId !== null && d.regiaoId !== '' && Number(d.regiaoId) !== Number(atual.regiao_id ?? 0)) {
      regiao = await buscarRegiao(Number(d.regiaoId)).catch(() => null);
      if (!regiao) return res.status(400).json({ erro: 'Região/filial não encontrada.' });
    }
    const dataPrimeiroContato = veio('dataPrimeiroContato')
      ? (texto(d.dataPrimeiroContato)?.slice(0, 10) ?? null)
      : (atual.data_primeiro_contato ? String(atual.data_primeiro_contato).slice(0, 10) : null);

    await atualizarEmpresa(req.params.id, {
      consultorNome: valor('consultorNome', 'consultor_nome'),
      nomeEmpresa,
      cnpj,
      cpf,
      cep: valor('cep', 'cep'),
      rua: valor('rua', 'rua'),
      numero: valor('numero', 'numero'),
      complemento: valor('complemento', 'complemento'),
      bairro: valor('bairro', 'bairro'),
      cidade: valor('cidade', 'cidade'),
      uf: valor('uf', 'uf')?.toUpperCase().slice(0, 2) ?? null,
      emailEmpresa,
      telefoneEmpresa,
      whatsapp,
      representante: valor('representante', 'representante'),
      dataPrimeiroContato,
      status: veio('status') && texto(d.status) ? texto(d.status) : atual.status,
    });
    if (regiao) await atualizarRegiaoEmpresa(req.params.id, regiao.id, regiao.nome);
    res.json(await buscarEmpresaCompletaPorId(req.params.id));
  } catch (erro) {
    if (erro.code === 'ER_DUP_ENTRY') {
      return res.status(409).json({ erro: 'Já existe uma empresa com este CNPJ/CPF.' });
    }
    console.error('[PUT /empresas/:id]', erro.code, erro.sqlMessage, erro);
    res.status(500).json({ erro: 'Erro ao atualizar empresa.' });
  }
});

// Edição rápida pelo card: telefone e/ou região (filial cadastrada errada).
// Trocar a região não refaz o rodízio: o executivo de contas continua o mesmo.
router.patch('/empresas/:id', exigirPermissao('empresas.editar'), async (req, res) => {
  const { telefoneEmpresa, regiaoId } = req.body ?? {};
  const trocarRegiao = regiaoId !== undefined && regiaoId !== null && regiaoId !== '';
  if (!telefoneEmpresa && !trocarRegiao) return res.status(400).json({ erro: 'Informe o telefone ou a região.' });

  try {
    const empresa = await buscarEmpresaPorId(req.params.id);
    if (!empresa) return res.status(404).json({ erro: 'Empresa não encontrada.' });
    if (telefoneEmpresa) {
      const telExistente = await verificarTelefoneDuplicado(telefoneEmpresa, req.params.id);
      if (telExistente) {
        return res.status(409).json({ erro: `Telefone já cadastrado para a empresa "${telExistente.nome_empresa}".`, campo: 'telefone' });
      }
      await atualizarTelefoneEmpresa(req.params.id, telefoneEmpresa);
    }
    if (trocarRegiao) {
      const regiao = await buscarRegiao(Number(regiaoId)).catch(() => null);
      if (!regiao) return res.status(400).json({ erro: 'Região/filial não encontrada.' });
      await atualizarRegiaoEmpresa(req.params.id, regiao.id, regiao.nome);
    }
    res.json({ ok: true });
  } catch (erro) {
    console.error(erro);
    res.status(500).json({ erro: 'Erro ao atualizar empresa.' });
  }
});

router.get('/empresas/:id/historico', async (req, res) => {
  try {
    const empresa = await buscarEmpresaPorId(req.params.id);
    if (!empresa) return res.status(404).json({ erro: 'Empresa não encontrada.' });

    const historico = await listarHistoricoPorEmpresa(req.params.id);
    res.json(historico);
  } catch (erro) {
    console.error(erro);
    res.status(500).json({ erro: 'Erro ao listar histórico.' });
  }
});

router.post('/empresas/:id/historico', exigirPermissao('empresas.historico'), async (req, res) => {
  const { status, dataRegistro, observacoes } = req.body ?? {};

  if (!status || !STATUS_HISTORICO_CONSULTOR.includes(status)) {
    return res.status(400).json({ erro: 'Status inválido. Use: apresentacao_enviada, ligacao, visita_agendada ou visita_cancelada.' });
  }
  if (!dataRegistro || !observacoes) {
    return res.status(400).json({ erro: 'Informe a data e as observações.' });
  }

  const usuario = obterUsuarioAutenticado(req);
  if (!usuario) {
    return res.status(401).json({ erro: 'Usuário não identificado.' });
  }

  try {
    const empresa = await buscarEmpresaPorId(req.params.id);
    if (!empresa) return res.status(404).json({ erro: 'Empresa não encontrada.' });

    const id = await adicionarHistorico(req.params.id, {
      status,
      dataRegistro,
      observacoes,
      registradoPorId: usuario.id,
      registradoPorNome: usuario.nome,
    });
    res.status(201).json({ id });
  } catch (erro) {
    console.error(erro);
    res.status(500).json({ erro: 'Erro ao registrar histórico.' });
  }
});

router.delete('/empresas/:id', async (req, res) => {
  const solicitanteTipo = req.headers['x-usuario-tipo'];
  if (solicitanteTipo !== 'administrador') {
    return res.status(403).json({ erro: 'Apenas administradores podem excluir empresas permanentemente.' });
  }

  const empresaId = req.params.id;
  const existente = await buscarEmpresaPorId(empresaId).catch(() => null);
  if (!existente) return res.status(404).json({ erro: 'Empresa não encontrada.' });

  try {
    const { excluirEmpresaDefinitivo } = await import('../repositories/empresasRepository.js');
    await excluirEmpresaDefinitivo(empresaId);
    res.json({ ok: true, mensagem: 'Empresa e todo o seu histórico foram permanentemente excluídos do banco de dados.' });
  } catch (erro) {
    console.error(erro);
    res.status(500).json({ erro: 'Erro ao excluir empresa permanentemente.' });
  }
});

export default router;
