/**
 * Клиентский прототип модуля нормализации и пошаговой диагностики
 * алгебраических выражений (ReTutor Step Engine).
 *
 * Работает как в браузере (ES module), так и в автотестах Node.js.
 */

export function normalizeExpression(raw) {
  if (!raw || typeof raw !== 'string') return '';
  return raw
    .trim()
    .toLowerCase()
    .replace(/\s+/g, '')
    .replace(/[−–—]/g, '-')
    .replace(/×|·/g, '*')
    .replace(/÷|:/g, '/')
    .replace(/²/g, '^2')
    .replace(/³/g, '^3')
    .replace(/√\(/g, 'sqrt(')
    .replace(/≠/g, '!=')
    .replace(/≤/g, '<=')
    .replace(/≥/g, '>=')
    .replace(/или|or|∪/g, ';')
    .replace(/и|and|∩/g, '&')
    .replace(/,/g, '.');
}

/**
 * Разбор набора простых неравенств вида x>4, x<-4, x!=3, 4<x и т.п.
 * Возвращает отсортированную каноническую сигнатуру или null.
 */
export function parseInequalityClause(clause) {
  const clean = clause.replace(/[()]/g, '');
  // Вариант: x op num
  let m = clean.match(/^([a-z])(<=|>=|!=|<|>|=)(-?\d+(?:\.\d+)?)$/);
  if (m) {
    return { varName: m[1], op: m[2], value: Number(m[3]) };
  }
  // Вариант: num op x -> разворачиваем к x
  m = clean.match(/^(-?\d+(?:\.\d+)?)(<=|>=|!=|<|>|=)([a-z])$/);
  if (m) {
    const flip = { '<': '>', '>': '<', '<=': '>=', '>=': '<=', '=': '=', '!=': '!=' };
    return { varName: m[3], op: flip[m[2]], value: Number(m[1]) };
  }
  return null;
}

/**
 * Преобразует строку вида "x < -4; x > 4" или "(-inf; -4) ; (4; +inf)"
 * в канонический список условий для сравнения множеств.
 */
export function parseConditionSet(raw) {
  const norm = normalizeExpression(raw);
  if (!norm) return null;

  const parts = norm.split(';').map((s) => s.trim()).filter(Boolean);
  const parsed = [];
  for (const p of parts) {
    const item = parseInequalityClause(p);
    if (!item) return null;
    parsed.push(item);
  }
  parsed.sort((a, b) => (a.value - b.value) || a.op.localeCompare(b.op));
  return parsed;
}

export function conditionSetsEqual(aRaw, bRaw) {
  const a = parseConditionSet(aRaw);
  const b = parseConditionSet(bRaw);
  if (!a || !b || a.length !== b.length) return false;
  return a.every(
    (item, idx) =>
      item.varName === b[idx].varName &&
      item.op === b[idx].op &&
      Math.abs(item.value - b[idx].value) < 1e-9
  );
}

/**
 * Сравнение численных ответов (допускает списки корней через ";" или ",",
 * обыкновенные дроби a/b и десятичные числа).
 */
export function parseNumericValue(token) {
  const clean = normalizeExpression(token).replace(/^[a-z]=/, '');
  if (!clean) return null;
  if (/^-?\d+(\.\d+)?$/.test(clean)) {
    return Number(clean);
  }
  const frac = clean.match(/^(-?\d+)\/(-?\d+)$/);
  if (frac && Number(frac[2]) !== 0) {
    return Number(frac[1]) / Number(frac[2]);
  }
  return null;
}

export function checkControlAnswer(task, userInput) {
  if (!userInput || !String(userInput).trim()) {
    return { ok: false, reason: 'empty' };
  }

  const raw = String(userInput).trim();
  if (task.answerType === 'condition_set') {
    const matched = (task.acceptedAnswers || []).some((ans) =>
      conditionSetsEqual(raw, ans)
    );
    if (matched) return { ok: true };
    const normUser = normalizeExpression(raw);
    const normAccepted = (task.acceptedAnswers || []).map(normalizeExpression);
    return { ok: normAccepted.includes(normUser) };
  }

  if (task.answerType === 'numeric_set') {
    const splitVals = (s) =>
      String(s)
        .replace(/или/gi, ';')
        .split(/[;,]/)
        .map((x) => parseNumericValue(x))
        .filter((v) => v !== null)
        .sort((a, b) => a - b);

    const userVals = splitVals(raw);
    const targetVals = splitVals(task.canonicalAnswer);
    if (userVals.length > 0 && userVals.length === targetVals.length) {
      const allClose = userVals.every((v, i) => Math.abs(v - targetVals[i]) < 1e-6);
      if (allClose) return { ok: true };
    }
    return { ok: false };
  }

  if (task.answerType === 'numeric') {
    const u = parseNumericValue(raw);
    const t = parseNumericValue(task.canonicalAnswer);
    if (u !== null && t !== null && Math.abs(u - t) < 1e-6) {
      return { ok: true };
    }
  }

  const normUser = normalizeExpression(raw);
  const accepted = [task.canonicalAnswer, ...(task.acceptedAnswers || [])].map(
    normalizeExpression
  );
  return { ok: accepted.includes(normUser) };
}

/**
 * Основной диагностический анализатор шага ученика.
 * Возвращает:
 *  - status: 'correct' | 'clarify' | 'misconception' | 'slip' | 'handoff'
 *  - ruleId: идентификатор узла графа заблуждений
 *  - headline, explanation, needClarification, misconceptionData
 */
export function analyzeStudentStep(task, rawStep, clarificationChoice = null) {
  const norm = normalizeExpression(rawStep);
  if (!norm) {
    return {
      status: 'handoff',
      ruleId: 'EMPTY_INPUT',
      headline: 'Шаг не указан',
      explanation: 'Введите алгебраический переход в формульное поле или выберите один из типовых шагов для проверки.',
    };
  }

  // 1. Проверка корректного ответа/шага
  const isCorrect = (task.validSteps || []).some((valid) => {
    if (task.answerType === 'condition_set' && conditionSetsEqual(norm, valid)) {
      return true;
    }
    return normalizeExpression(valid) === norm;
  });

  if (isCorrect) {
    return {
      status: 'correct',
      ruleId: 'STEP_VALID',
      headline: 'Переход математически равносилен',
      explanation: task.validFeedback || 'Шаг выполнен корректно: равносильность преобразования и область допустимых значений сохранены.',
    };
  }

  // 2. Поиск по графу типовых заблуждений и описок задачи
  for (const branch of task.diagnosticRules || []) {
    const matched = (branch.patterns || []).some((pat) => {
      if (task.answerType === 'condition_set' && conditionSetsEqual(norm, pat)) {
        return true;
      }
      return normalizeExpression(pat) === norm;
    });

    if (matched) {
      // Проверка необходимости уточняющего вопроса (например, при x > 4 неизвестно: потеря ветви или неверное действие)
      if (branch.requiresClarification && !clarificationChoice) {
        return {
          status: 'clarify',
          ruleId: branch.ruleId,
          headline: 'Требуется уточнение промежуточного шага',
          explanation: branch.clarificationPrompt,
          clarificationOptions: branch.clarificationOptions,
        };
      }

      // Если ученик уже ответил на уточняющий вопрос и выбрал конкретную причину
      if (branch.requiresClarification && clarificationChoice) {
        const chosen = (branch.clarificationOptions || []).find(
          (o) => o.id === clarificationChoice
        );
        if (chosen && chosen.routeTo === 'handoff') {
          return {
            status: 'handoff',
            ruleId: 'AMBIGUOUS_HANDOFF',
            headline: 'Случай передан преподавателю',
            explanation: 'Запись допускает нестандартную трактовку. Исходный шаг и ответ ученика сохранены в сводке преподавателя для личного разбора.',
          };
        }
        if (chosen && chosen.targetRule) {
          return {
            status: chosen.kind || 'misconception',
            ruleId: chosen.targetRule.ruleId,
            headline: chosen.targetRule.headline,
            explanation: chosen.targetRule.explanation,
            peerReasoning: chosen.targetRule.peerReasoning,
            counterexampleQuestion: chosen.targetRule.counterexampleQuestion,
            counterexamples: chosen.targetRule.counterexamples,
          };
        }
      }

      return {
        status: branch.kind || 'misconception',
        ruleId: branch.ruleId,
        headline: branch.headline,
        explanation: branch.explanation,
        peerReasoning: branch.peerReasoning,
        counterexampleQuestion: branch.counterexampleQuestion,
        counterexamples: branch.counterexamples,
      };
    }
  }

  // 3. Проверка чистой арифметической описки (если числовой шаблон близкий, но отличается коэффициент)
  if (task.slipRegex && task.slipRegex.test(norm)) {
    return {
      status: 'slip',
      ruleId: 'ARITHMETIC_SLIP',
      headline: 'Вероятна вычислительная описка',
      explanation: 'Структура перехода соответствует правилу, но допущена неточность в числе или корне. Перепроверьте арифметику строки без полного диалога.',
    };
  }

  // 4. Нестандартный / неопознанный случай -> честная передача педагогу
  return {
    status: 'handoff',
    ruleId: 'UNCLASSIFIED_HANDOFF',
    headline: 'Передано преподавателю для очного разбора',
    explanation: 'Данная форма записи не входит в шаблонный набор модуля. Шаг, ответ и прикреплённый фото-черновик сохранены в карточке ученика.',
  };
}
