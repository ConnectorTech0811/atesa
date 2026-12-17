// Horário de trabalho dos cooperados internos (Apontamento interno, 2026-12-17).
// Usado pelo Cadastro de Usuários (usuarios-service) e pelas marcações (supervisao-service).
const pad = (n) => String(n).padStart(2, '0');

/** 'HH:MM' ou 'HH:MM:SS' → minutos desde 00:00; null se inválido. */
export function horaParaMin(valor) {
  const m = /^(\d{1,2}):(\d{2})(?::(\d{2}))?$/.exec(String(valor ?? '').trim());
  if (!m) return null;
  const h = Number(m[1]); const min = Number(m[2]);
  if (h > 23 || min > 59) return null;
  return h * 60 + min;
}

/**
 * Valida o horário do cadastro. Os 4 horários são obrigatórios (o almoço também, pedido da ATESA
 * em 2026-12-17) e o almoço fica dentro do expediente.
 * Retorna { ok, erro?, horario } com valores 'HH:MM' ou null.
 */
export function validarHorarioCadastro(h = {}) {
  const norm = (v) => {
    const s = String(v ?? '').trim();
    if (!s) return null;
    const min = horaParaMin(s);
    return min === null ? undefined : `${pad(Math.floor(min / 60))}:${pad(min % 60)}`;
  };
  const horario = {
    entrada: norm(h.entrada), saida_almoco: norm(h.saida_almoco),
    retorno_almoco: norm(h.retorno_almoco), saida: norm(h.saida),
  };
  if (Object.values(horario).some((v) => v === undefined)) return { ok: false, erro: 'Horário inválido: use o formato HH:MM.' };
  if (!horario.entrada || !horario.saida_almoco || !horario.retorno_almoco || !horario.saida) {
    return { ok: false, erro: 'Informe os 4 horários: entrada, saída para o almoço, retorno do almoço e fim do expediente.' };
  }
  const e = horaParaMin(horario.entrada); const s = horaParaMin(horario.saida);
  if (s <= e) return { ok: false, erro: 'O fim do expediente deve ser depois da entrada.' };
  const sa = horaParaMin(horario.saida_almoco); const ra = horaParaMin(horario.retorno_almoco);
  if (!(e < sa && sa < ra && ra < s)) return { ok: false, erro: 'O almoço deve começar depois da entrada e terminar antes do fim do expediente.' };
  return { ok: true, horario };
}

