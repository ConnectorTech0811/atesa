import { useEffect, useState } from 'react';
import { obterContextoApontamento } from '../api/apontamentoInternoApi';

/**
 * Menu Apontamento (2026-12-17): aparece para o cooperado interno liberado no Cadastro de Usuários
 * e para quem ajusta marcações (gestor da área, Raquel, Edilaine, Administrador).
 * Consulta uma vez por usuário logado; falha de rede simplesmente esconde o item.
 */
const cache = new Map<number, Promise<boolean>>();

export function useMenuApontamento(usuarioId: number | undefined): boolean {
  const [visivel, setVisivel] = useState(false);
  useEffect(() => {
    if (!usuarioId) { setVisivel(false); return; }
    let ativo = true;
    if (!cache.has(usuarioId)) {
      cache.set(usuarioId, obterContextoApontamento()
        .then((c) => c.habilitado || c.podeGerenciar)
        .catch(() => { cache.delete(usuarioId); return false; }));
    }
    cache.get(usuarioId)!.then((v) => { if (ativo) setVisivel(v); });
    return () => { ativo = false; };
  }, [usuarioId]);
  return visivel;
}

/** Depois de alterar a liberação no Cadastro de Usuários, o menu é recalculado na próxima navegação. */
export function limparCacheMenuApontamento() {
  cache.clear();
}
