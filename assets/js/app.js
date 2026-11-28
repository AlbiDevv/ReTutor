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

const ROLES = {
  student: { avatar: 'АВ', name: 'Артём Волков', title: 'Ученик' },
  teacher: { avatar: 'ЕС', name: 'Елена Смирнова', title: 'Преподаватель' },
};

const CHOICE_LETTERS = ['А', 'Б', 'В', 'Г'];

const STATUS_PRIORITY = {
  need_attention: 0,
  resolved_with_hint: 1,
  ok: 2,
};

const state = {
  activeRole: 'student',
  teacherSubTab: 'journal',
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

function getActiveTask() {
  return TASKS.find((t) => t.id === state.activeTaskId) || TASKS[0];
}

function formatPrettyMath(raw) {
  if (!raw || !raw.trim()) return '';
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

function closeAllDropdowns() {
  document.getElementById('role-dropdown').classList.add('is-hidden');
  document.getElementById('btn-role-menu').setAttribute('aria-expanded', 'false');
  document.getElementById('presets-dropdown').classList.add('is-hidden');
  document.getElementById('btn-presets-menu').setAttribute('aria-expanded', 'false');
}

// Переключение между экранами Ученика и Преподавателя
function switchRole(role) {
  const target = role === 'teacher' ? 'teacher' : 'student';
  state.activeRole = target;
  closeAllDropdowns();

  const meta = ROLES[target];
  document.getElementById('profile-avatar').textContent = meta.avatar;
  document.getElementById('profile-name').textContent = meta.name;
  document.getElementById('profile-role').textContent = meta.title;

  document.querySelectorAll('[data-switch-role]').forEach((btn) => {
    btn.classList.toggle('is-active', btn.dataset.switchRole === target);
  });

  document.getElementById('view-student').classList.toggle('is-active', target === 'student');
  document.getElementById('view-teacher').classList.toggle('is-active', target === 'teacher');

  if (window.location.hash !== `#${target}`) {
    history.replaceState(null, '', `#${target}`);
  }

  if (target === 'teacher') {
    if (state.teacherSubTab === 'rules') renderErrorRulesView();
    else renderTeacherDashboard();
  } else {
    renderStudentWorkspace();
  }
}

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

// Список заданий ученика
function renderTaskList() {
  const listEl = document.getElementById('task-list');
  document.getElementById('tasks-counter').textContent = String(TASKS.length);

  listEl.innerHTML = TASKS.map((task) => {
    const selected = task.id === state.activeTaskId;
    const status = state.taskProgress[task.id];
    let dotClass = 'dot-idle';
    let dotTitle = 'Не решена';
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
          <span>${escapeHtml(task.ogeLabel.split('/')[0].trim())}</span>
          <span class="status-dot ${dotClass}" title="${dotTitle}"></span>
        </div>
        <div class="task-item-title">${escapeHtml(task.title)}</div>
      </button>
    `;
  }).join('');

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
          <div class="draft-file-sub">Фото приложено к ответу</div>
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

function updatePreviewText() {
  const formatted = formatPrettyMath(state.stepInput);
  document.getElementById('math-preview').textContent = formatted;
}

function renderStudentWorkspace() {
  const task = getActiveTask();
  const taskIdx = Math.max(0, TASKS.findIndex((t) => t.id === task.id)) + 1;

  renderTaskList();

  document.getElementById('active-task-oge').textContent = task.ogeLabel.split('/')[0].trim();
  document.getElementById('task-position-label').textContent = `Задание ${taskIdx} из ${TASKS.length}`;
  document.getElementById('active-task-title').textContent = task.title;
  document.getElementById('active-task-prompt').innerHTML = task.promptHtml;
  document.getElementById('active-task-hint').textContent = task.stepHint;

  const input = document.getElementById('step-input');
  input.value = state.stepInput;
  updatePreviewText();

  const presetsBox = document.getElementById('preset-chips');
  presetsBox.innerHTML = (task.presets || [])
    .map((p) => {
      let dotCls = 'is-err';
      if (p.label.startsWith('Верно')) dotCls = 'is-ok';
      else if (p.label.startsWith('Описка')) dotCls = 'is-warn';
      return `
        <button type="button" class="preset-menu-item preset-btn" data-val="${escapeHtml(p.value)}">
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
      closeAllDropdowns();
      runStepCheck();
    });
  });

  renderDraftPreview();
  renderDiagnosticStage();
}

// Обновление записи Артёма Волкова в журнале группы при проверке шага
function syncStudentAttempt(ruleId, headline, transferOk, isCleanSolve) {
  const task = getActiveTask();
  const idx = state.students.findIndex((s) => s.id === 'st-1');
  const modTitle = OGE_MODULES.find((m) => m.id === task.moduleId)?.shortTitle || 'ОГЭ';
  const entry = {
    id: 'st-1',
    name: ROLES.student.name,
    taskTitle: task.promptText.replace('Найдите область определения функции ', '').slice(0, 42),
    module: modTitle,
    initialStep: formatPrettyMath(state.stepInput) || '—',
    ruleCode: ruleId,
    ruleTitle: headline,
    status: isCleanSolve ? 'ok' : transferOk ? 'resolved_with_hint' : 'need_attention',
    statusLabel: isCleanSolve
      ? 'Решено сам.'
      : transferOk
      ? 'Исправил в разборе'
      : 'Разобрать на уроке',
    transferDone: transferOk,
    hasPhoto: Boolean(state.attachedDraft),
    photoTitle: state.attachedDraft ? state.attachedDraft.title : 'Без вложения',
    draftLines: state.attachedDraft?.lines || [
      task.promptText,
      `Записанный шаг: ${formatPrettyMath(state.stepInput)}`,
    ],
    timeline: [
      `Введён шаг: ${formatPrettyMath(state.stepInput)}`,
      `Итог проверки: ${headline}`,
      transferOk ? 'Похожая задача решена верно' : 'Требуется закрепление правила',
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
    syncStudentAttempt(diag.ruleId, diag.headline, false, true);
  } else if (diag.status === 'misconception' || diag.status === 'clarify') {
    state.taskProgress[task.id] = 'diagnosed';
    state.isomorphicTask = task.generateIsomorphic();
    syncStudentAttempt(diag.ruleId, diag.headline, false, false);
  } else if (diag.status === 'handoff' || diag.status === 'slip') {
    state.taskProgress[task.id] = 'diagnosed';
    state.isomorphicTask = null;
    syncStudentAttempt(diag.ruleId, diag.headline, false, false);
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
        <div class="diag-tag">Верно</div>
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
        <div class="diag-tag">Уточнение шага</div>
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
        <div class="diag-tag">Возможна описка</div>
        <h3 class="diag-title">${escapeHtml(d.headline)}</h3>
        <p class="diag-text">${escapeHtml(d.explanation)}</p>
        <button type="button" id="btn-focus-retry" class="btn btn-secondary">
          Поправить запись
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
        <div class="diag-tag">На проверку преподавателю</div>
        <h3 class="diag-title">${escapeHtml(d.headline)}</h3>
        <p class="diag-text">${escapeHtml(d.explanation)}</p>
      </div>
    `;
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
        ? `<div class="choice-feedback feedback-ok">Верно! Теперь решите похожую задачу ниже, чтобы закрепить правило.</div>`
        : `<div class="choice-feedback feedback-err">${escapeHtml(picked.hint || 'Попробуйте другой вариант.')}</div>`;
    }
  }

  stage.innerHTML = `
    <div class="diag-card tone-rose">
      <div class="diag-tag">Ошибка в переходе</div>
      <h3 class="diag-title">${escapeHtml(d.headline)}</h3>
      <p class="diag-text">${escapeHtml(d.explanation)}</p>

      <div class="peer-box">
        <div class="peer-tag">Разбор на примере одноклассника</div>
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
      ? `<div class="choice-feedback feedback-ok">Отлично! Задача решена верно, правило закреплено.</div>`
      : `<div class="choice-feedback feedback-err">Пока неверно. ${escapeHtml(iso.hint)}</div>`;
  }
  return `
    <div class="isomorphic-box">
      <div class="iso-header">
        <h4>Закрепление · похожая задача</h4>
        <button type="button" id="btn-regen-iso" class="btn-link">Другой вариант</button>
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
        syncStudentAttempt(
          state.diagnosis.ruleId,
          state.diagnosis.headline,
          true,
          state.diagnosis.status === 'correct'
        );
        renderTaskList();
      }
      renderDiagnosticStage();
    });
  }
}

// Единый журнал класса преподавателя
function renderTeacherDashboard() {
  const total = state.students.length;
  const okCount = state.students.filter((s) => s.status === 'ok').length;
  const resolvedCount = state.students.filter((s) => s.status === 'resolved_with_hint').length;
  const attentionCount = state.students.filter((s) => s.status === 'need_attention').length;

  document.getElementById('teacher-summary-line').textContent =
    `Сдали ${total} из 12 учеников (синтетический демо-набор) · ${attentionCount} требуют разбора на уроке`;

  document.getElementById('tab-count-all').textContent = `Все (${total})`;
  document.getElementById('tab-count-att').textContent = `Разобрать на уроке (${attentionCount})`;
  document.getElementById('tab-count-res').textContent = `Исправили (${resolvedCount})`;
  document.getElementById('tab-count-ok').textContent = `Решили сами (${okCount})`;

  const clearFilterBtn = document.getElementById('btn-clear-rule-filter');
  clearFilterBtn.classList.toggle('is-hidden', !state.teacherRuleFilter);

  let rows = [...state.students];
  if (state.teacherFilter !== 'all') {
    rows = rows.filter((s) => s.status === state.teacherFilter);
  }
  if (state.teacherRuleFilter) {
    rows = rows.filter((s) => s.ruleCode === state.teacherRuleFilter);
  }

  rows.sort((a, b) => (STATUS_PRIORITY[a.status] ?? 9) - (STATUS_PRIORITY[b.status] ?? 9));

  document.getElementById('teacher-table-body').innerHTML = rows
    .map((s) => {
      let dotClass = 'dot-solved';
      let stCls = 'st-ok';
      let rowCls = '';
      if (s.status === 'resolved_with_hint') {
        dotClass = 'dot-diagnosed';
        stCls = 'st-warn';
      } else if (s.status === 'need_attention') {
        dotClass = 'dot-danger';
        stCls = 'st-danger';
        rowCls = 'row-attention';
      }

      const transferText = s.transferDone ? 'Выполнено' : 'Ожидается';
      const photoText = s.hasPhoto ? 'Фото есть' : '—';

      return `
        <tr class="${rowCls}">
          <td>
            <div class="cell-main">${escapeHtml(s.name)}</div>
          </td>
          <td>
            <div class="cell-main">${escapeHtml(s.taskTitle)}</div>
            <div class="cell-sub">${escapeHtml(s.module)}</div>
          </td>
          <td><code>${escapeHtml(s.initialStep)}</code></td>
          <td>
            <div class="status-inline ${stCls}">
              <span class="status-dot ${dotClass}"></span>
              <span>${escapeHtml(s.statusLabel)}</span>
            </div>
            <div class="cell-sub">${escapeHtml(s.ruleTitle)}</div>
          </td>
          <td><span class="cell-sub">${transferText}</span></td>
          <td><span class="cell-sub">${photoText}</span></td>
          <td>
            <button class="btn-link" data-open-student="${s.id}">Открыть →</button>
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
      <div class="modal-block-label">Задание и запись ученика</div>
      <div><strong>${escapeHtml(s.taskTitle)}</strong> → <code>${escapeHtml(s.initialStep)}</code></div>
    </div>
    <div class="modal-block">
      <div class="modal-block-label">Черновик (${escapeHtml(s.photoTitle)})</div>
      <div class="draft-notebook-sheet">
        ${s.draftLines.map((l) => `<div>${escapeHtml(l)}</div>`).join('')}
      </div>
    </div>
    <div class="modal-block">
      <div class="modal-block-label">Ход работы</div>
      <ul class="timeline-list">
        ${s.timeline.map((t) => `<li>${escapeHtml(t)}</li>`).join('')}
      </ul>
    </div>
    <div class="modal-actions">
      <button id="btn-modal-reassign" class="btn btn-primary">
        Выдать похожую задачу повторно
      </button>
    </div>
  `;
  document.getElementById('student-modal').classList.remove('is-hidden');
  document.getElementById('btn-modal-reassign').addEventListener('click', () => {
    document.getElementById('student-modal').classList.add('is-hidden');
    showToast(`Ученику ${s.name} отправлена повторная задача на правило`);
  });
}

// Справочник типовых ошибок (внутри кабинета преподавателя)
function renderErrorRulesView() {
  const ruleCounts = {};
  state.students.forEach((s) => {
    if (s.ruleCode && s.ruleCode !== 'STEP_VALID') {
      ruleCounts[s.ruleCode] = (ruleCounts[s.ruleCode] || 0) + 1;
    }
  });

  const grid = document.getElementById('graph-nodes-grid');
  grid.innerHTML = MISCONCEPTION_GRAPH.map((node, idx) => {
    const num = String(idx + 1).padStart(2, '0');
    const cnt = ruleCounts[node.code] || 0;
    return `
      <button class="graph-row-btn ${node.id === state.selectedGraphNodeId ? 'is-active' : ''}" data-graph-id="${node.id}">
        <span class="graph-row-left">
          <span class="graph-row-num">${num}</span>
          <span class="graph-row-title">${escapeHtml(node.title)}</span>
        </span>
        <span class="graph-row-count">${cnt > 0 ? `${cnt} уч.` : '0 уч.'}</span>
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
        <div class="inspector-key">Задача для закрепления</div>
        <div class="inspector-value">${escapeHtml(active.isomorphicRule)}</div>
      </div>
    </div>
    <div class="inspector-actions">
      <button type="button" id="btn-filter-by-rule" class="btn btn-secondary">
        Показать учеников с этой ошибкой в журнале →
      </button>
    </div>
  `;

  document.getElementById('btn-filter-by-rule').addEventListener('click', () => {
    state.teacherRuleFilter = active.code;
    state.teacherFilter = 'all';
    document.querySelectorAll('#teacher-status-filters .u-tab').forEach((b, i) => {
      b.classList.toggle('is-active', i === 0);
    });
    switchTeacherSubTab('journal');
  });
}

function init() {
  // Начальная роль из hash URL (#teacher / #student)
  if (window.location.hash === '#teacher') {
    state.activeRole = 'teacher';
  }

  // Переключение роли через выпадающее меню профиля
  const roleBtn = document.getElementById('btn-role-menu');
  const roleMenu = document.getElementById('role-dropdown');
  roleBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    const opening = roleMenu.classList.contains('is-hidden');
    closeAllDropdowns();
    if (opening) {
      roleMenu.classList.remove('is-hidden');
      roleBtn.setAttribute('aria-expanded', 'true');
    }
  });

  document.querySelectorAll('[data-switch-role]').forEach((btn) => {
    btn.addEventListener('click', () => switchRole(btn.dataset.switchRole));
  });

  document.getElementById('brand-home-link').addEventListener('click', (e) => {
    e.preventDefault();
    switchRole('student');
  });

  // Выпадающее меню готовых тестовых примеров
  const presetsBtn = document.getElementById('btn-presets-menu');
  const presetsMenu = document.getElementById('presets-dropdown');
  presetsBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    const opening = presetsMenu.classList.contains('is-hidden');
    closeAllDropdowns();
    if (opening) {
      presetsMenu.classList.remove('is-hidden');
      presetsBtn.setAttribute('aria-expanded', 'true');
    }
  });

  document.addEventListener('click', closeAllDropdowns);

  // Подвкладки преподавателя
  document.querySelectorAll('.sub-tab').forEach((btn) => {
    btn.addEventListener('click', () => switchTeacherSubTab(btn.dataset.teacherSub));
  });

  // Клавиатура математических символов
  document.getElementById('symbol-toolbar').addEventListener('click', (e) => {
    const btn = e.target.closest('.sym-btn');
    if (!btn) return;
    const input = document.getElementById('step-input');
    const ins = btn.dataset.insert;
    const start = input.selectionStart ?? input.value.length;
    const end = input.selectionEnd ?? input.value.length;
    input.value = input.value.slice(0, start) + ins + input.value.slice(end);
    state.stepInput = input.value;
    updatePreviewText();
    input.focus();
  });

  const stepInput = document.getElementById('step-input');
  stepInput.addEventListener('input', () => {
    state.stepInput = stepInput.value;
    updatePreviewText();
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
      title: `Черновик в тетради · ${task.ogeLabel.split('/')[0].trim()}`,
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
    showToast('Группе ОГЭ-9А отправлена новая подборка по ОДЗ');
  });

  document.getElementById('btn-close-modal').addEventListener('click', () => {
    document.getElementById('student-modal').classList.add('is-hidden');
  });
  document.getElementById('student-modal').addEventListener('click', (e) => {
    if (e.target.id === 'student-modal') {
      document.getElementById('student-modal').classList.add('is-hidden');
    }
  });

  switchRole(state.activeRole);
}

init();
