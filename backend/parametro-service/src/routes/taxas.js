import { Router } from 'express';
import { criarVerificadorAcesso } from '../../../shared/src/auth.js';
import { temPermissao } from '../../../shared/src/permissoes.js';
import {
  listarParametros,
  atualizarParametros,
  listarTodasCargos,
  substituirCargosDaCooperativa,
} from '../repositories/taxasRepository.js';

const router = Router();

const soAdmin = criarVerificadorAcesso(
  ['administrador', 'faturamento', 'financeiro'],
  'Taxas e Impostos',
  'taxas'
);

// ── GET /taxas ────────────────────────────────────────────────────────────
router.get(['/taxas', '/'], async (req, res) => {
  try {
    const [parametros, cargos] = await Promise.all([
      listarParametros(),
      listarTodasCargos(),
    ]);
    res.json({ parametros, cargos });
  } catch (e) {
    console.error('GET /taxas:', e);
    res.status(500).json({ erro: 'Erro ao carregar taxas e impostos.' });
  }
});

// ── PUT /taxas/parametros ─────────────────────────────────────────────────
router.put(['/taxas/parametros', '/parametros'], async (req, res) => {
  const usuario = soAdmin(req, res);
  if (!usuario) return;
  // Item "Editar alíquotas" de Permissões e Grupos (2026-12-01)
  if (!temPermissao(req, 'taxas.editar')) return res.status(403).json({ erro: 'Seu usuário não tem permissão para editar taxas e impostos.' });
  try {
    await atualizarParametros(req.body);
    res.json({ ok: true });
  } catch (e) {
    console.error('PUT /taxas/parametros:', e);
    res.status(500).json({ erro: 'Erro ao salvar parâmetros.' });
  }
});

// ── PUT /taxas/cargos/:cooperativa ───────────────────────────────────────
router.put(['/taxas/cargos/:cooperativa', '/cargos/:cooperativa'], async (req, res) => {
  const usuario = soAdmin(req, res);
  if (!usuario) return;
  // Item "Editar alíquotas" de Permissões e Grupos (2026-12-01)
  if (!temPermissao(req, 'taxas.editar')) return res.status(403).json({ erro: 'Seu usuário não tem permissão para editar taxas e impostos.' });
  const { cooperativa } = req.params;
  const { cargos } = req.body; // string[]
  if (!Array.isArray(cargos)) {
    return res.status(400).json({ erro: 'Campo "cargos" deve ser um array de strings.' });
  }
  try {
    await substituirCargosDaCooperativa(cooperativa, cargos);
    res.json({ ok: true });
  } catch (e) {
    console.error('PUT /taxas/cargos:', e);
    res.status(500).json({ erro: 'Erro ao salvar lista de cargos.' });
  }
});

export default router;
