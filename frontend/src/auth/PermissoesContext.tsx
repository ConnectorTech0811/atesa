import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { obterPermissoesEfetivas, MapaPermissoes } from '../api/gruposApi';
import { useAuth } from './AuthContext';
import { permitido } from './regrasPermissao';

// Funcionalidades e sub-itens existentes no sistema
export const FUNCIONALIDADES = [
  {
    id: 'usuarios',
    label: 'Cadastro de Usuários',
    itens: [
      { id: 'usuarios.criar', label: 'Cadastrar novos usuários' },
      { id: 'usuarios.editar', label: 'Editar dados e perfis de usuários' },
      { id: 'usuarios.inativar', label: 'Inativar e reativar usuários' },
      { id: 'usuarios.resetar_senha', label: 'Forçar troca e resetar senha' },
    ],
  },
  {
    id: 'empresas',
    label: 'Cadastro de Empresas',
    itens: [
      { id: 'empresas.criar', label: 'Cadastrar nova empresa / tomador' },
      { id: 'empresas.editar', label: 'Editar dados e filiais da empresa' },
      { id: 'empresas.historico', label: 'Registrar histórico de contato' },
      { id: 'empresas.inativar', label: 'Inativar e reativar empresas' },
    ],
  },
  {
    id: 'executivo',
    label: 'Painel Executivo / Comercial',
    itens: [
      { id: 'executivo.trabalhos', label: 'Criar e editar oportunidades/trabalhos' },
      { id: 'executivo.contatos', label: 'Registrar contatos e histórico comercial' },
      { id: 'executivo.proposta', label: 'Gerar, pré-visualizar e enviar proposta (E-mail / PDF)' },
      { id: 'executivo.parametros', label: 'Editar parâmetros e margens de cálculo' },
      { id: 'executivo.editar_empresa', label: 'Editar dados da empresa no painel comercial' },
    ],
  },
  {
    id: 'agenda',
    label: 'Agenda de Reuniões',
    itens: [
      { id: 'agenda.criar', label: 'Agendar novas reuniões e compromissos' },
      { id: 'agenda.status', label: 'Alterar status e concluir reunião' },
      { id: 'agenda.cancelar', label: 'Cancelar e remover reuniões' },
    ],
  },
  {
    id: 'permissoes',
    label: 'Permissões e Grupos',
    itens: [
      { id: 'permissoes.grupos_criar', label: 'Criar e excluir grupos de acesso' },
      { id: 'permissoes.grupos_editar', label: 'Editar membros e permissões de grupos' },
      { id: 'permissoes.usuarios_editar', label: 'Configurar permissões individuais de usuários' },
    ],
  },
  {
    id: 'parametro',
    label: 'Módulo Parâmetro (Vagas & Postos)',
    itens: [
      { id: 'parametro.unidades', label: 'Cadastrar e gerenciar postos e unidades' },
      { id: 'parametro.vagas', label: 'Criar, editar e ativar/inativar vagas' },
      { id: 'parametro.escalas', label: 'Gerenciar escalas, plantões e periodicidades' },
      { id: 'parametro.exportar', label: 'Exportar dados de vagas em CSV' },
    ],
  },
  {
    id: 'ra',
    label: 'Módulo R&A (Recrutamento & Admissão)',
    itens: [
      { id: 'ra.candidatos_criar', label: 'Cadastrar novo candidato / cooperado' },
      { id: 'ra.candidatos_avaliar', label: 'Avaliar, aprovar ou reprovar candidatos' },
      { id: 'ra.candidatos_inativar', label: 'Inativar e reativar cooperados' },
      { id: 'ra.vagas_visualizar', label: 'Visualizar vagas e fichas de alocação' },
    ],
  },
  {
    id: 'beneficios',
    label: 'Módulo Benefícios',
    itens: [
      { id: 'beneficios.cooperados', label: 'Visualizar lista e ficha completa de cooperados' },
      { id: 'beneficios.alocar', label: 'Alocar cooperados em vagas disponíveis' },
      { id: 'beneficios.encerrar_alocacao', label: 'Encerrar alocações ativas de cooperados' },
      { id: 'beneficios.descontos', label: 'Configurar descontos fixos e cotas mensais' },
      { id: 'beneficios.documentos', label: 'Validar, rejeitar e visualizar documentos' },
      { id: 'beneficios.whatsapp', label: 'Gerar link e reenviar WhatsApp do Portal do Cooperado' },
      { id: 'beneficios.alertas', label: 'Gerenciar e marcar alertas do sistema' },
    ],
  },
  {
    id: 'esocial',
    label: 'eSocial (Benefícios)',
    itens: [
      { id: 'esocial.enviar', label: 'Enviar, reenviar e retificar eventos (S-2300, S-1200, S-1210)' },
      { id: 'esocial.importar', label: 'Importar e remover planilha de remunerações' },
      { id: 'esocial.configurar', label: 'Alterar a configuração do eSocial (CNPJ, rubricas, ambiente)' },
    ],
  },
  {
    id: 'esocial_folha',
    label: 'eSocial — Área reservada (Folha mensal S-1200/S-1210 e Lotes enviados)',
    itens: [],
  },
  {
    id: 'esocial_fechamento',
    label: 'eSocial — Fechamento da Competência',
    itens: [
      { id: 'esocial_fechamento.reabrir', label: 'Reabrir competência já fechada (S-1298)' },
    ],
  },
  {
    id: 'monitoramento',
    label: 'Módulo de Monitoramento e Supervisão',
    itens: [
      { id: 'monitoramento.dashboard', label: 'Visualizar Dashboard de Monitoramento' },
      { id: 'monitoramento.cooperados', label: 'Consultar listagem e ficha de cooperados' },
      { id: 'monitoramento.apontamentos', label: 'Visualizar apontamentos e atividades do App' },
      { id: 'monitoramento.editar', label: 'Editar apontamentos e registrar ajustes' },
      { id: 'monitoramento.observacoes', label: 'Inserir observações em apontamentos' },
      { id: 'monitoramento.logs', label: 'Consultar logs de auditoria' },
      { id: 'monitoramento.jornadas', label: 'Conferência de jornadas (aba Jornadas)' },
      { id: 'monitoramento.escalas', label: 'Escalas de plantão: lançar escalas, cadastrar pacientes e conferir horas' },
      { id: 'monitoramento.faturamento', label: 'Faturamento: produtividade, processos, comissões, notas fiscais e cobranças' },
    ],
  },
  {
    id: 'financeiro',
    label: 'Financeiro (recebimentos)',
    itens: [
      { id: 'financeiro.recebimentos', label: 'Consultar cobranças, importar retorno bancário e extratos OFX, conciliar' },
      { id: 'financeiro.baixa_manual', label: 'Autorizar baixa manual, vínculo e estorno de recebimentos' },
      { id: 'financeiro.lancamentos', label: 'Lançamentos de cooperados: remuneração, descontos, adiantamentos e bloqueios' },
      { id: 'financeiro.pagamentos', label: 'Fila de pagamentos de cooperados, lotes e confirmações' },
      { id: 'financeiro.excecao_pagamento', label: 'Liberar pagamento por exceção (sem recebimento do cliente) — não vem liberado por padrão' },
      { id: 'financeiro.gestor_nfse', label: 'Gestor financeiro: cancelar e substituir NFS-e emitida — não vem liberado por padrão' },
      { id: 'financeiro.contas_pagar', label: 'Contas a pagar: fornecedores, lançamento, programação e baixa' },
      { id: 'financeiro.contas_aprovar', label: 'Aprovar, rejeitar e estornar baixa de contas a pagar' },
      { id: 'financeiro.consolidacao', label: 'Relatório de consolidação (faturado, recebido, liberado e pago)' },
    ],
  },
  {
    id: 'taxas',
    label: 'Taxas e Impostos',
    itens: [
      { id: 'taxas.visualizar', label: 'Visualizar taxas e tributos configurados' },
      { id: 'taxas.editar', label: 'Editar alíquotas de INSS, ISS, PIS, COFINS e CSLL' },
    ],
  },
  {
    id: 'juridico',
    label: 'Jurídico',
    itens: [
      { id: 'juridico.processos', label: 'Processos, prazos e audiências' },
      { id: 'juridico.contratos', label: 'Contratos de clientes' },
      { id: 'juridico.ocorrencias', label: 'Notificações e ocorrências' },
      { id: 'juridico.dossie', label: 'Dossiê do cooperado (dados pessoais, adesão, documentos e pagamentos — somente leitura)' },
    ],
  },
] satisfies { id: string; label: string; itens: { id: string; label: string }[] }[];

type FuncionalidadeId = string;

interface PermissoesContextType {
  permissoes: MapaPermissoes;
  temPermissao: (funcionalidade: FuncionalidadeId) => boolean;
  recarregar: () => void;
}

const PermissoesContext = createContext<PermissoesContextType | undefined>(undefined);

export const PermissoesProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { usuario } = useAuth();
  const [permissoes, setPermissoes] = useState<MapaPermissoes>({});

  const recarregar = useCallback(async () => {
    if (!usuario || usuario.perfil === 'administrador') { setPermissoes({}); return; }
    try {
      const efetivas = await obterPermissoesEfetivas(usuario.id);
      setPermissoes(efetivas);
    } catch {
      setPermissoes({});
    }
  }, [usuario]);

  useEffect(() => { recarregar(); }, [recarregar]);

  // Mesma regra do servidor (auth/regrasPermissao.ts ↔ backend/shared/src/permissoes.js)
  const temPermissao = (funcionalidade: FuncionalidadeId): boolean => permitido(usuario?.perfil, permissoes, funcionalidade);

  return (
    <PermissoesContext.Provider value={{ permissoes, temPermissao, recarregar }}>
      {children}
    </PermissoesContext.Provider>
  );
};

export const usePermissoes = (): PermissoesContextType => {
  const ctx = useContext(PermissoesContext);
  if (!ctx) throw new Error('usePermissoes deve ser usado dentro de PermissoesProvider');
  return ctx;
};
