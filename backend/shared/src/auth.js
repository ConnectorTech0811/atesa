import { temPermissao } from './permissoes.js';

/**
 * Utilitários de autenticação compartilhados entre todos os microsserviços.
 * Todos os cabeçalhos são injetados pelo API Gateway (injetarIdentidade).
 */

/** Extrai identidade do usuário a partir dos cabeçalhos internos. */
export function obterUsuarioAutenticado(req) {
  const id = req.headers['x-usuario-id'];
  const nomeCodificado = req.headers['x-usuario-nome'];
  if (!id || !nomeCodificado) return null;
  return { id: Number(id), nome: decodeURIComponent(nomeCodificado) };
}

/** Lê o tipo/perfil do usuário autenticado. */
export function obterTipo(req) {
  return req.headers['x-usuario-tipo'] ?? null;
}

/** Lê as permissões repassadas pelo Gateway ou requisição interna */
export function obterPermissoes(req) {
  const permsHeader = req.headers['x-usuario-permissoes'];
  if (!permsHeader) return {};
  try {
    return JSON.parse(decodeURIComponent(permsHeader));
  } catch {
    return {};
  }
}

/**
 * Cria uma função `verificarAcesso` para um módulo específico.
 * Retorna o usuário autenticado ou responde com 403/401 e retorna false.
 *
 * @param {string[]} perfisAutorizados - Ex.: ['administrador', 'ra']
 * @param {string}   nomeModulo        - Usado na mensagem de erro (ex.: 'RA')
 * @param {string}   [moduloId]        - ID da funcionalidade (ex.: 'ra', 'beneficios')
 */
export function criarVerificadorAcesso(perfisAutorizados, nomeModulo, moduloId) {
  return function verificarAcesso(req, res) {
    const usuario = obterUsuarioAutenticado(req);
    if (!usuario) {
      res.status(401).json({ erro: 'Usuário não identificado.' });
      return false;
    }
    const tipo = obterTipo(req);
    if (tipo === 'administrador') return usuario;
    // Com módulo: regra única de Permissões e Grupos (permissoes.js), igual à tela (2026-12-01).
    // Antes o Suporte passava sempre e a lista de perfis liberava quem estava desmarcado no painel.
    if (moduloId) {
      if (temPermissao(req, moduloId)) return usuario;
      res.status(403).json({ erro: `Acesso ao módulo ${nomeModulo} não liberado para seu usuário (Permissões e Grupos).` });
      return false;
    }
    if (perfisAutorizados && perfisAutorizados.length > 0 && (!tipo || !perfisAutorizados.includes(tipo))) {
      res.status(403).json({ erro: `Acesso restrito ao módulo ${nomeModulo}.` });
      return false;
    }
    return usuario;
  };
}
