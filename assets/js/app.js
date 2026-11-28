import {
  analyzeStudentStep,
  checkControlAnswer,
} from './math-engine.js';
import {
  INITIAL_STUDENTS,
  MISCONCEPTION_GRAPH,
  OGE_MODULES,
  TASKS,
} from './tasks-data.js';

const state = {
  activeTab: 'student',
  teacherSubTab: 'journal',
  moduleFilter: 'all',
  activeTaskId: TASKS[0].id,
  stepInput: '',
  clarificationChoice: null,
  diagnosis: null,
  selectedCounterexample: null,
  counterexamplePassed: false,
  isomorphicTask: null,
  isoResult: null,
  taskProgress: {},
  attachedDraft: null,
  students: structuredClone(INITIAL_STUDENTS),
  teacherFilter: 'all',
  teacherRuleFilter: null,
  selectedGraphNodeId: MISCONCEPTION_GRAPH[0].id,
};

const CHOICE_LETTERS = ['А', 'Б', 'В', 'Г'];

function getActiveTask() {
  return TASKS.find((t) => t.id === state.activeTaskId) || TASKS[0];
}

function formatPrettyMath(raw) {
  if (!raw || !raw.trim()) return '—';
  return raw
    .replace(/\^2/g, '²')
    .replace(/\^3/g, '³')
    .replace(/sqrt\(/gi, '√(')
    .replace(/>=/g, '≥')
    .replace(/<=/g, '≤')
    .replace(/!=/g, '≠')
    .replace(/;/g, ' или ');
}

function showToast(msg) {
  const el = document.getElementById('toast');
  el.textContent = msg;
  el.classList.remove('is-hidden');
  clearTimeout(showToast._timer);
  showToast._timer = setTimeout(() => el.classList.add('is-hidden'), 3000);
}

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

// Переключение основных ролей: ученик / преподаватель
function switchTab(tabName) {
  state.activeTab = tabName;
  document.querySelectorAll('.nav-tab').forEach((btn) => {
    const active = btn.dataset.tab === tabName;
    btn.classList.toggle('is-active', active);
    btn.setAttribute('aria-selected', String(active));
  });
  document.querySelectorAll('.view-section').forEach((sec) => {
    sec.classList.toggle('is-active', sec.id === `view-${tabName}`);
  });
  if (tabName === 'teacher') {
    if (state.teacherSubTab === 'rules') renderErrorRulesView();
    else renderTeacherDashboard();
  }
}

// Переключение разделов внутри кабинета преподавателя
function switchTeacherSubTab(subName) {
  state.teacherSubTab = subName;
  document.querySelectorAll('.sub-tab').forEach((btn) => {
    btn.classList.toggle('is-active', btn.dataset.teacherSub === subName);
  });
  document.querySelectorAll('.teacher-subpanel').forEach((panel) => {
    panel.classList.toggle('is-active', panel.id === `teacher-sub-${subName}`);
  });
  if (subName === 'rules') renderErrorRulesView();
  else renderTeacherDashboard();
}

// Список заданий в левой панели ученика
function renderTaskList() {
  const listEl = document.getElementById('task-list');
  const counterEl = document.getElementById('tasks-counter');
  const filtered =
    state.moduleFilter === 'all'
      ? TASKS
      : TASKS.filter((t) => t.moduleId === state.moduleFilter);

  counterEl.textContent = String(filtered.length);

  listEl.innerHTML = filtered
    .map((task) => {
      const selected = task.id === state.activeTaskId;
      const status = state.taskProgress[task.id];
      let dotClass = 'dot-idle';
      let dotTitle = 'Не начата';
      if (status === 'solved') {
        dotClass = 'dot-solved';
        dotTitle = 'Закреплено';
      } else if (status === 'diagnosed') {
        dotClass = 'dot-diagnosed';
        dotTitle = 'В разборе';
      }
      return `
        <button class="task-item ${selected ? 'is-selected' : ''}" data-task-id="${task.id}">
          <div class="task-item-meta">
            <span>${escapeHtml(task.ogeLabel)}</span>
            <span class="status-dot ${dotClass}" title="${dotTitle}"></span>
          </div>
          <div class="task-item-title">${escapeHtml(task.title)}</div>
        </button>
      `;
    })
    .join('');

  listEl.querySelectorAll('.task-item').forEach((btn) => {
    btn.addEventListener('click', () => selectTask(btn.dataset.taskId));
  });
}

function selectTask(taskId) {
  state.activeTaskId = taskId;
  state.stepInput = '';
  state.clarificationChoice = null;
  state.diagnosis = null;
  state.selectedCounterexample = null;
  state.counterexamplePassed = false;
  state.isomorphicTask = null;
  state.isoResult = null;
  renderStudentWorkspace();
}

function updateStepper() {
  const stepper = document.getElementById('student-stepper');
  let currentStep = 1;
  if (state.diagnosis) {
    if (state.diagnosis.status === 'correct') {
      currentStep = state.isomorphicTask ? 4 : 2;
    } else if (state.diagnosis.status === 'clarify') {
      currentStep = 2;
    } else if (state.diagnosis.status === 'misconception') {
      currentStep = state.counterexamplePassed ? 4 : 3;
    } else {
      currentStep = 2;
    }
  }
  if (state.isoResult && state.isoResult.ok) currentStep = 5;

  stepper.querySelectorAll('.step-item').forEach((item) => {
    const n = Number(item.dataset.step);
    item.classList.remove('is-current', 'is-done');
    if (n < currentStep) item.classList.add('is-done');
    else if (n === currentStep) item.classList.add('is-current');
  });
}

function renderDraftPreview() {
  const box = document.getElementById('draft-preview-container');
  if (!state.attachedDraft) {
    box.classList.add('is-hidden');
    box.innerHTML = '';
    return;
  }
  box.classList.remove('is-hidden');
  if (state.attachedDraft.dataUrl) {
    box.innerHTML = `
      <div class="draft-img-row">
        <img src="${state.attachedDraft.dataUrl}" alt="Фото черновика" class="draft-img-thumb" />
        <div>
          <div class="draft-file-name">${escapeHtml(state.attachedDraft.title)}</div>
          <div class="draft-file-sub">Файл приложен к попытке</div>
        </div>
      </div>
      <button type="button" id="btn-remove-draft" class="btn-link">Убрать</button>
    `;
  } else {
    box.innerHTML = `
      <div class="draft-notebook-sheet">
        <div class="draft-notebook-meta">${escapeHtml(state.attachedDraft.title)}</div>
        ${state.attachedDraft.lines.map((l) => `<div>${escapeHtml(l)}</div>`).join('')}
      </div>
      <button type="button" id="btn-remove-draft" class="btn-link">Убрать</button>
    `;
  }
  document.getElementById('btn-remove-draft').addEventListener('click', () => {
    state.attachedDraft = null;
    renderDraftPreview();
  });
}

function renderStudentWorkspace() {
  const task = getActiveTask();
  renderTaskList();

  document.getElementById('active-task-oge').textContent = task.ogeLabel;
  document.getElementById('active-task-title').textContent = task.title;
  document.getElementById('active-task-prompt').innerHTML = task.promptHtml;
  document.getElementById('active-task-hint').textContent = task.stepHint;

  const input = document.getElementById('step-input');
  input.value = state.stepInput;
  document.getElementById('math-preview').textContent = formatPrettyMath(state.stepInput);

  const presetsBox = document.getElementById('preset-chips');
  presetsBox.innerHTML = (task.presets || [])
    .map((p) => {
      let dotCls = 'is-err';
      if (p.label.startsWith('Верно')) dotCls = 'is-ok';
      else if (p.label.startsWith('Описка')) dotCls = 'is-warn';
      return `
        <button type="button" class="preset-btn" data-val="${escapeHtml(p.value)}">
          <span class="preset-dot ${dotCls}"></span>
          <span>${escapeHtml(p.label)}</span>
        </button>
      `;
    })
    .join('');

  presetsBox.querySelectorAll('.preset-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.stepInput = btn.dataset.val;
      state.clarificationChoice = null;
      runStepCheck();
    });
  });

  renderDraftPreview();
  renderDiagnosticStage();
  updateStepper();
}

// Добавление текущей попытки в сводку группы
function syncDemoStudentEntry(ruleId, headline, transferOk, isCleanSolve) {
  const task = getActiveTask();
  const idx = state.students.findIndex((s) => s.id === 'st-demo-live');
  const entry = {
    id: 'st-demo-live',
    name: 'Текущий ученик (проба)',
    taskTitle: task.promptText.slice(0, 42) + (task.promptText.length > 42 ? '…' : ''),
    module: OGE_MODULES.find((m) => m.id === task.moduleId)?.shortTitle || 'ОГЭ',
    initialStep: formatPrettyMath(state.stepInput),
    ruleCode: ruleId,
    ruleTitle: headline,
    status: isCleanSolve ? 'ok' : transferOk ? 'resolved_with_hint' : 'need_attention',
    statusLabel: isCleanSolve
      ? 'Без ошибок'
      : transferOk
      ? 'Закреплено в разборе'
      : 'В процессе разбора',
    transferDone: transferOk,
    hasPhoto: Boolean(state.attachedDraft),
    photoTitle: state.attachedDraft ? state.attachedDraft.title : 'Без вложения',
    draftLines: state.attachedDraft?.lines || [
      task.promptText,
      `Шаг в решении: ${formatPrettyMath(state.stepInput)}`,
    ],
    timeline: [
      `Исходный шаг: ${formatPrettyMath(state.stepInput)}`,
      `Диагностика: ${headline}`,
      transferOk ? 'Контрольная задача решена верно' : 'Ожидается контрольный перенос',
    ],
  };
  if (idx >= 0) state.students[idx] = entry;
  else state.students.unshift(entry);
}

function runStepCheck() {
  const task = getActiveTask();
  const diag = analyzeStudentStep(task, state.stepInput, state.clarificationChoice);
  state.diagnosis = diag;
  state.selectedCounterexample = null;
  state.counterexamplePassed = false;
  state.isoResult = null;

  if (diag.status === 'correct') {
    state.taskProgress[task.id] = 'solved';
    state.isomorphicTask = task.generateIsomorphic();
    syncDemoStudentEntry(diag.ruleId, diag.headline, false, true);
  } else if (diag.status === 'misconception' || diag.status === 'clarify') {
    state.taskProgress[task.id] = 'diagnosed';
    state.isomorphicTask = task.generateIsomorphic();
    syncDemoStudentEntry(diag.ruleId, diag.headline, false, false);
  } else if (diag.status === 'handoff' || diag.status === 'slip') {
    state.taskProgress[task.id] = 'diagnosed';
    state.isomorphicTask = null;
    syncDemoStudentEntry(diag.ruleId, diag.headline, false, false);
  }

  renderStudentWorkspace();
}

function renderDiagnosticStage() {
  const stage = document.getElementById('diagnostic-stage');
  const d = state.diagnosis;
  if (!d) {
    stage.innerHTML = '';
    return;
  }

  if (d.status === 'correct') {
    stage.innerHTML = `
      <div class="diag-card tone-emerald">
        <div class="diag-tag">Шаг выполнен верно</div>
        <h3 class="diag-title">${escapeHtml(d.headline)}</h3>
        <p class="diag-text">${escapeHtml(d.explanation)}</p>
        ${renderIsomorphicBox()}
      </div>
    `;
    bindIsomorphicHandlers();
    return;
  }

  if (d.status === 'clarify') {
    stage.innerHTML = `
      <div class="diag-card tone-amber">
        <div class="diag-tag">Уточнение логики шага</div>
        <h3 class="diag-title">${escapeHtml(d.headline)}</h3>
        <p class="diag-text">${escapeHtml(d.explanation)}</p>
        <div class="choice-list">
          ${d.clarificationOptions
            .map(
              (opt, i) => `
              <button type="button" class="choice-btn" data-clarify-id="${opt.id}">
                <span class="choice-letter">${CHOICE_LETTERS[i] || i + 1}</span>
                <span>${escapeHtml(opt.label)}</span>
              </button>`
            )
            .join('')}
        </div>
      </div>
    `;
    stage.querySelectorAll('[data-clarify-id]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.clarificationChoice = btn.dataset.clarifyId;
        runStepCheck();
      });
    });
    return;
  }

  if (d.status === 'slip') {
    stage.innerHTML = `
      <div class="diag-card tone-amber">
        <div class="diag-tag">Возможная описка</div>
        <h3 class="diag-title">${escapeHtml(d.headline)}</h3>
        <p class="diag-text">${escapeHtml(d.explanation)}</p>
        <button type="button" id="btn-focus-retry" class="btn btn-secondary">
          Поправить запись в поле ввода
        </button>
      </div>
    `;
    document.getElementById('btn-focus-retry').addEventListener('click', () => {
      document.getElementById('step-input').focus();
    });
    return;
  }

  if (d.status === 'handoff') {
    stage.innerHTML = `
      <div class="diag-card">
        <div class="diag-tag">Передано преподавателю</div>
        <h3 class="diag-title">${escapeHtml(d.headline)}</h3>
        <p class="diag-text">${escapeHtml(d.explanation)}</p>
        <button type="button" id="btn-go-teacher" class="btn btn-secondary">
          Открыть в журнале группы
        </button>
      </div>
    `;
    document.getElementById('btn-go-teacher').addEventListener('click', () => {
      switchTab('teacher');
    });
    return;
  }

  const cxList = (d.counterexamples || [])
    .map((cx, i) => {
      let cls = 'choice-btn';
      if (state.selectedCounterexample === cx.id) {
        cls += cx.correct ? ' is-correct' : ' is-wrong';
      }
      return `
        <button type="button" class="${cls}" data-cx-id="${cx.id}">
          <span class="choice-letter">${CHOICE_LETTERS[i] || i + 1}</span>
          <span>${escapeHtml(cx.label)}</span>
        </button>
      `;
    })
    .join('');

  let cxFeedback = '';
  if (state.selectedCounterexample) {
    const picked = d.counterexamples.find((c) => c.id === state.selectedCounterexample);
    if (picked) {
      cxFeedback = picked.correct
        ? `<div class="choice-feedback feedback-ok">Верный контрпример. Ниже открыта новая задача для закрепления правила.</div>`
        : `<div class="choice-feedback feedback-err">Не подходит: ${escapeHtml(picked.hint || 'попробуйте другое значение.')}</div>`;
    }
  }

  stage.innerHTML = `
    <div class="diag-card tone-rose">
      <div class="diag-tag">Обнаружена типовая ошибка</div>
      <h3 class="diag-title">${escapeHtml(d.headline)}</h3>
      <p class="diag-text">${escapeHtml(d.explanation)}</p>

      <div class="peer-box">
        <div class="peer-tag">Обратный тьюторинг · разбор рассуждения одноклассника</div>
        <p class="peer-quote">${escapeHtml(d.peerReasoning)}</p>
      </div>

      <div class="choice-question">${escapeHtml(d.counterexampleQuestion)}</div>
      <div class="choice-list">${cxList}</div>
      ${cxFeedback}

      ${state.counterexamplePassed ? renderIsomorphicBox() : ''}
    </div>
  `;

  stage.querySelectorAll('[data-cx-id]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const cxId = btn.dataset.cxId;
      state.selectedCounterexample = cxId;
      const picked = d.counterexamples.find((c) => c.id === cxId);
      state.counterexamplePassed = Boolean(picked && picked.correct);
      renderDiagnosticStage();
      updateStepper();
    });
  });

  if (state.counterexamplePassed) {
    bindIsomorphicHandlers();
  }
}

function renderIsomorphicBox() {
  const iso = state.isomorphicTask;
  if (!iso) return '';
  let statusHtml = '';
  if (state.isoResult) {
    statusHtml = state.isoResult.ok
      ? `<div class="choice-feedback feedback-ok">Правило перенесено на новую задачу без подсказок — отметка сохранена в журнале группы.</div>`
      : `<div class="choice-feedback feedback-err">Пока неверно. ${escapeHtml(iso.hint)}</div>`;
  }
  return `
    <div class="isomorphic-box">
      <div class="iso-header">
        <h4>Контрольный перенос · новая задача на это же правило</h4>
        <button type="button" id="btn-regen-iso" class="btn-link">Заменить вариант</button>
      </div>
      <div class="math-canvas iso-prompt">${iso.promptHtml}</div>
      <div class="input-row">
        <input id="iso-answer-input" type="text" class="math-input" placeholder="${escapeHtml(iso.placeholder)}" />
        <button type="button" id="btn-check-iso" class="btn btn-primary">Проверить ответ</button>
      </div>
      ${statusHtml}
    </div>
  `;
}

function bindIsomorphicHandlers() {
  const regen = document.getElementById('btn-regen-iso');
  const check = document.getElementById('btn-check-iso');
  if (regen) {
    regen.addEventListener('click', () => {
      const task = getActiveTask();
      let next = task.generateIsomorphic();
      if (state.isomorphicTask && next.promptText === state.isomorphicTask.promptText) {
        next = task.generateIsomorphic();
      }
      state.isomorphicTask = next;
      state.isoResult = null;
      renderDiagnosticStage();
    });
  }
  if (check) {
    check.addEventListener('click', () => {
      const val = document.getElementById('iso-answer-input').value;
      const res = checkControlAnswer(state.isomorphicTask, val);
      state.isoResult = res;
      if (res.ok) {
        const task = getActiveTask();
        state.taskProgress[task.id] = 'solved';
        syncDemoStudentEntry(
          state.diagnosis.ruleId,
          state.diagnosis.headline,
          true,
          state.diagnosis.status === 'correct'
        );
        renderTaskList();
      }
      renderDiagnosticStage();
      updateStepper();
    });
  }
}

// Сводка и журнал преподавателя
function renderTeacherDashboard() {
  const total = state.students.length;
  const okCount = state.students.filter((s) => s.status === 'ok').length;
  const resolvedCount = state.students.filter((s) => s.status === 'resolved_with_hint').length;
  const attentionStudents = state.students.filter((s) => s.status === 'need_attention');

  document.getElementById('teacher-kpis').innerHTML = `
    <div class="summary-card">
      <div class="summary-icon ic-indigo" aria-hidden="true">
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
          <polyline points="14 2 14 8 20 8" />
          <line x1="16" y1="13" x2="8" y2="13" />
          <line x1="16" y1="17" x2="8" y2="17" />
        </svg>
      </div>
      <div>
        <div class="summary-label">Сдали домашнее задание</div>
        <div class="summary-val">${total} из 12</div>
        <div class="summary-sub">Группа ОГЭ-9А · Алгебра</div>
      </div>
    </div>

    <div class="summary-card">
      <div class="summary-icon ic-emerald" aria-hidden="true">
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
          <path d="M22 11.08V12a10 10 0 1 1-5.93-9.14" />
          <polyline points="22 4 12 14.01 9 11.01" />
        </svg>
      </div>
      <div>
        <div class="summary-label">Усвоили правило</div>
        <div class="summary-val">${resolvedCount + okCount} учеников</div>
        <div class="summary-sub">${resolvedCount} после разбора, ${okCount} сразу</div>
      </div>
    </div>

    <div class="summary-card">
      <div class="summary-icon ic-rose" aria-hidden="true">
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
          <circle cx="12" cy="12" r="10" />
          <line x1="12" y1="8" x2="12" y2="12" />
          <line x1="12" y1="16" x2="12.01" y2="16" />
        </svg>
      </div>
      <div>
        <div class="summary-label">Разобрать в начале урока</div>
        <div class="summary-val">${attentionStudents.length} ученика</div>
        <div class="summary-sub">Повтор ошибки или не завершён тест</div>
      </div>
    </div>
  `;

  const clearFilterBtn = document.getElementById('btn-clear-rule-filter');
  clearFilterBtn.classList.toggle('is-hidden', !state.teacherRuleFilter);

  const ruleCounts = {};
  state.students.forEach((s) => {
    if (s.ruleCode && s.ruleCode !== 'STEP_VALID') {
      ruleCounts[s.ruleCode] = (ruleCounts[s.ruleCode] || 0) + 1;
    }
  });
  const topRules = MISCONCEPTION_GRAPH.map((g) => ({
    ...g,
    count: ruleCounts[g.code] || 0,
  }))
    .filter((r) => r.count > 0)
    .sort((a, b) => b.count - a.count)
    .slice(0, 5);

  const maxCount = Math.max(1, ...topRules.map((r) => r.count));
  const chartBox = document.getElementById('group-misconception-chart');
  chartBox.innerHTML = topRules
    .map((r) => {
      const pct = Math.round((r.count / maxCount) * 100);
      const selected = state.teacherRuleFilter === r.code;
      return `
        <div class="rule-row ${selected ? 'is-active' : ''}" data-rule-filter="${r.code}">
          <div class="rule-row-top">
            <span class="rule-row-title">${escapeHtml(r.title)}</span>
            <span class="rule-row-count">${r.count} уч.</span>
          </div>
          <div class="bar-track">
            <div class="bar-fill" style="width:${pct}%"></div>
          </div>
        </div>
      `;
    })
    .join('');

  chartBox.querySelectorAll('[data-rule-filter]').forEach((row) => {
    row.addEventListener('click', () => {
      const code = row.dataset.ruleFilter;
      state.teacherRuleFilter = state.teacherRuleFilter === code ? null : code;
      renderTeacherDashboard();
    });
  });

  document.getElementById('attention-badge').textContent = String(attentionStudents.length);
  document.getElementById('attention-list').innerHTML =
    attentionStudents.length === 0
      ? `<div class="cell-sub">Все ученики успешно завершили контрольные задания.</div>`
      : attentionStudents
          .map(
            (s) => `
          <div class="attention-row">
            <div class="attention-left">
              <span class="status-dot dot-danger"></span>
              <div>
                <div class="attention-name">${escapeHtml(s.name)}</div>
                <div class="attention-reason">${escapeHtml(s.ruleTitle)} · ${escapeHtml(s.statusLabel)}</div>
              </div>
            </div>
            <button class="btn btn-secondary" data-open-student="${s.id}">Открыть</button>
          </div>
        `
          )
          .join('');

  let rows = state.students;
  if (state.teacherFilter !== 'all') {
    rows = rows.filter((s) => s.status === state.teacherFilter);
  }
  if (state.teacherRuleFilter) {
    rows = rows.filter((s) => s.ruleCode === state.teacherRuleFilter);
  }

  document.getElementById('teacher-table-body').innerHTML = rows
    .map((s) => {
      let dotClass = 'dot-solved';
      if (s.status === 'resolved_with_hint') dotClass = 'dot-diagnosed';
      else if (s.status === 'need_attention') dotClass = 'dot-danger';

      const transferText = s.transferDone ? 'Выполнен' : 'Ожидается';
      const photoText = s.hasPhoto ? 'Приложен' : '—';

      return `
        <tr>
          <td>
            <div class="cell-main">${escapeHtml(s.name)}</div>
            <div class="status-inline">
              <span class="status-dot ${dotClass}"></span>
              <span>${escapeHtml(s.statusLabel)}</span>
            </div>
          </td>
          <td>
            <div class="cell-main">${escapeHtml(s.taskTitle)}</div>
            <div class="cell-sub">${escapeHtml(s.module)}</div>
          </td>
          <td><code>${escapeHtml(s.initialStep)}</code></td>
          <td>${escapeHtml(s.ruleTitle)}</td>
          <td><span class="status-inline">${transferText}</span></td>
          <td><span class="cell-sub">${photoText}</span></td>
          <td>
            <button class="btn-link" data-open-student="${s.id}">Разбор →</button>
          </td>
        </tr>
      `;
    })
    .join('');

  document.querySelectorAll('[data-open-student]').forEach((btn) => {
    btn.addEventListener('click', () => openStudentModal(btn.dataset.openStudent));
  });
}

function openStudentModal(studentId) {
  const s = state.students.find((x) => x.id === studentId);
  if (!s) return;
  document.getElementById('modal-student-module').textContent = s.module;
  document.getElementById('modal-student-name').textContent = s.name;
  document.getElementById('modal-student-body').innerHTML = `
    <div class="modal-block">
      <div class="modal-block-label">Задание и исходный шаг</div>
      <div><strong>${escapeHtml(s.taskTitle)}</strong> → <code>${escapeHtml(s.initialStep)}</code></div>
    </div>
    <div class="modal-block">
      <div class="modal-block-label">Черновик (${escapeHtml(s.photoTitle)})</div>
      <div class="draft-notebook-sheet">
        ${s.draftLines.map((l) => `<div>${escapeHtml(l)}</div>`).join('')}
      </div>
    </div>
    <div class="modal-block">
      <div class="modal-block-label">История попыток</div>
      <ul class="timeline-list">
        ${s.timeline.map((t) => `<li>${escapeHtml(t)}</li>`).join('')}
      </ul>
    </div>
    <div class="modal-actions">
      <button id="btn-modal-reassign" class="btn btn-primary">
        Назначить повторный контрольный перенос
      </button>
    </div>
  `;
  document.getElementById('student-modal').classList.remove('is-hidden');
  document.getElementById('btn-modal-reassign').addEventListener('click', () => {
    document.getElementById('student-modal').classList.add('is-hidden');
    showToast(`Ученику ${s.name} назначена повторная контрольная задача`);
  });
}

// База правил графа ошибок (подвкладка внутри кабинета преподавателя)
function renderErrorRulesView() {
  const grid = document.getElementById('graph-nodes-grid');
  grid.innerHTML = MISCONCEPTION_GRAPH.map((node, idx) => {
    const num = String(idx + 1).padStart(2, '0');
    return `
      <button class="graph-row-btn ${node.id === state.selectedGraphNodeId ? 'is-active' : ''}" data-graph-id="${node.id}">
        <span class="graph-row-num">${num}</span>
        <span class="graph-row-title">${escapeHtml(node.title)}</span>
      </button>
    `;
  }).join('');

  grid.querySelectorAll('[data-graph-id]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.selectedGraphNodeId = btn.dataset.graphId;
      renderErrorRulesView();
    });
  });

  const active =
    MISCONCEPTION_GRAPH.find((n) => n.id === state.selectedGraphNodeId) ||
    MISCONCEPTION_GRAPH[0];
  const mod = OGE_MODULES.find((m) => m.id === active.moduleId);

  document.getElementById('graph-inspector').innerHTML = `
    <div class="inspector-header">
      <h2>${escapeHtml(active.title)}</h2>
      <span class="inspector-code">${escapeHtml(active.code)}</span>
    </div>
    <div class="inspector-table">
      <div class="inspector-row">
        <div class="inspector-key">Раздел курса ОГЭ</div>
        <div class="inspector-value">${escapeHtml(mod ? `${mod.title} (${mod.ogeSection})` : 'ОГЭ · Алгебра')}</div>
      </div>
      <div class="inspector-row">
        <div class="inspector-key">Какую запись ловит</div>
        <div class="inspector-value mono">${escapeHtml(active.trigger)}</div>
      </div>
      <div class="inspector-row">
        <div class="inspector-key">Что уточняет сервис</div>
        <div class="inspector-value">${escapeHtml(active.clarification)}</div>
      </div>
      <div class="inspector-row">
        <div class="inspector-key">Пример-опровержение</div>
        <div class="inspector-value">${escapeHtml(active.counterexample)}</div>
      </div>
      <div class="inspector-row">
        <div class="inspector-key">Похожая задача после разбора</div>
        <div class="inspector-value">${escapeHtml(active.isomorphicRule)}</div>
      </div>
    </div>
  `;

  document.getElementById('modules-overview-grid').innerHTML = OGE_MODULES.map(
    (m) => `
    <div class="surface module-card">
      <div class="module-meta">${escapeHtml(m.ogeSection)}</div>
      <h3>${escapeHtml(m.title)}</h3>
      <p>${escapeHtml(m.description)}</p>
    </div>
  `
  ).join('');
}

function init() {
  document.querySelectorAll('.nav-tab').forEach((btn) => {
    btn.addEventListener('click', () => switchTab(btn.dataset.tab));
  });

  document.querySelectorAll('.sub-tab').forEach((btn) => {
    btn.addEventListener('click', () => switchTeacherSubTab(btn.dataset.teacherSub));
  });

  document.querySelectorAll('#module-filters .u-tab').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.moduleFilter = btn.dataset.module;
      document
        .querySelectorAll('#module-filters .u-tab')
        .forEach((b) => b.classList.toggle('is-active', b === btn));
      const firstMatch =
        state.moduleFilter === 'all'
          ? TASKS[0]
          : TASKS.find((t) => t.moduleId === state.moduleFilter);
      if (firstMatch) selectTask(firstMatch.id);
      else renderTaskList();
    });
  });

  document.getElementById('symbol-toolbar').addEventListener('click', (e) => {
    const btn = e.target.closest('.sym-btn');
    if (!btn) return;
    const input = document.getElementById('step-input');
    const ins = btn.dataset.insert;
    const start = input.selectionStart ?? input.value.length;
    const end = input.selectionEnd ?? input.value.length;
    input.value = input.value.slice(0, start) + ins + input.value.slice(end);
    state.stepInput = input.value;
    document.getElementById('math-preview').textContent = formatPrettyMath(state.stepInput);
    input.focus();
  });

  const stepInput = document.getElementById('step-input');
  stepInput.addEventListener('input', () => {
    state.stepInput = stepInput.value;
    document.getElementById('math-preview').textContent = formatPrettyMath(state.stepInput);
  });
  stepInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      state.clarificationChoice = null;
      runStepCheck();
    }
  });

  document.getElementById('btn-check-step').addEventListener('click', () => {
    state.clarificationChoice = null;
    runStepCheck();
  });

  document.getElementById('btn-attach-sample-draft').addEventListener('click', () => {
    const task = getActiveTask();
    state.attachedDraft = {
      title: `Черновик ученика · ${task.ogeLabel}`,
      lines: [
        task.promptText,
        `Шаг в тетради: ${state.stepInput ? formatPrettyMath(state.stepInput) : 'x² − 16 > 0 → x > 4'}`,
        'Проверка знаков на числовой прямой: (−∞; −4) ∪ (4; +∞)',
      ],
      dataUrl: null,
    };
    renderDraftPreview();
    showToast('Образец черновика прикреплён');
  });

  document.getElementById('draft-file-input').addEventListener('change', (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      state.attachedDraft = {
        title: file.name,
        lines: [],
        dataUrl: reader.result,
      };
      renderDraftPreview();
      showToast(`Файл ${file.name} прикреплён`);
    };
    reader.readAsDataURL(file);
  });

  document.querySelectorAll('#teacher-status-filters .u-tab').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.teacherFilter = btn.dataset.status;
      document
        .querySelectorAll('#teacher-status-filters .u-tab')
        .forEach((b) => b.classList.toggle('is-active', b === btn));
      renderTeacherDashboard();
    });
  });

  document.getElementById('btn-clear-rule-filter').addEventListener('click', () => {
    state.teacherRuleFilter = null;
    renderTeacherDashboard();
  });

  document.getElementById('btn-assign-group-check').addEventListener('click', () => {
    showToast('Группе ОГЭ-9А назначен повторный срез по теме ОДЗ');
  });

  // Модалка «Как работает проверка»
  document.getElementById('btn-open-guide').addEventListener('click', () => {
    document.getElementById('guide-modal').classList.remove('is-hidden');
  });
  document.getElementById('btn-close-guide').addEventListener('click', () => {
    document.getElementById('guide-modal').classList.add('is-hidden');
  });
  document.getElementById('guide-modal').addEventListener('click', (e) => {
    if (e.target.id === 'guide-modal') {
      document.getElementById('guide-modal').classList.add('is-hidden');
    }
  });

  // Модалка ученика
  document.getElementById('btn-close-modal').addEventListener('click', () => {
    document.getElementById('student-modal').classList.add('is-hidden');
  });
  document.getElementById('student-modal').addEventListener('click', (e) => {
    if (e.target.id === 'student-modal') {
      document.getElementById('student-modal').classList.add('is-hidden');
    }
  });

  // Кнопка «Заново» на карточке задачи
  document.getElementById('btn-reset-demo').addEventListener('click', () => {
    state.stepInput = '';
    state.clarificationChoice = null;
    state.diagnosis = null;
    state.selectedCounterexample = null;
    state.counterexamplePassed = false;
    state.isomorphicTask = null;
    state.isoResult = null;
    state.attachedDraft = null;
    renderStudentWorkspace();
    showToast('Поле и разбор задачи очищены');
  });

  renderStudentWorkspace();
}

init();
