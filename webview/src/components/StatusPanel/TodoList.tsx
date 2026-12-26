import { CodiconSvg } from '../CodiconSvg';
import { memo } from 'react';
import { useTranslation } from 'react-i18next';
import type { TodoItem } from '../../types';
import { statusClassMap, statusIconMap } from './types';

interface TodoListProps {
  todos: TodoItem[];
}

const TodoList = memo(({ todos }: TodoListProps) => {
  const { t } = useTranslation();

  if (todos.length === 0) {
    return <div className="status-panel-empty">{t('statusPanel.noTodos')}</div>;
  }

  const completedCount = todos.filter((todo) => todo.status === 'completed').length;
  const inProgressCount = todos.filter((todo) => todo.status === 'in_progress').length;
  const totalCount = todos.length;
  const percent = totalCount > 0 ? Math.round((completedCount / totalCount) * 100) : 0;

  return (
    <div className="sp-pop-shell">
      <div className="sp-pop-head">
        <div className="sp-pop-head-left">
          <span className="sp-pop-dot sp-pop-dot--todo" />
          <span className="sp-pop-title">{t('statusPanel.tasksTab')}</span>
          <span className="sp-pop-badge">{completedCount} / {totalCount}</span>
        </div>
        {inProgressCount > 0 && (
          <span className="sp-pop-meta">{inProgressCount} {t('common.running', { defaultValue: '进行中' })}</span>
        )}
      </div>

      <div className="sp-progress-wrap">
        <div className="sp-progress-track">
          <div className="sp-progress-fill" style={{ width: `${percent}%` }} />
        </div>
        <span className="sp-progress-pct">{percent}%</span>
      </div>

      <div className="status-panel-todo-list">
        {todos.map((todo, index) => {
          const status = todo.status ?? 'pending';
          const statusClass = statusClassMap[status] ?? '';
          const iconClass = statusIconMap[status] ?? '';
          const hasBlockedBy = todo.blockedBy && todo.blockedBy.length > 0;

          return (
            <div key={todo.id ?? index} className={`status-panel-todo-item ${statusClass}`}>
              <div className={`status-panel-todo-icon ${statusClass}`}>
                <span className={`codicon ${iconClass}`} />
              </div>
              <div className="status-panel-todo-content">
                {todo.content}
                {hasBlockedBy && (
                  <span className="status-panel-todo-blocked" data-tooltip={t('statusPanel.blockedBy', { ids: todo.blockedBy!.join(', ') })}>
                    {' '}<CodiconSvg name="circle-slash" className="codicon codicon-circle-slash" />{todo.blockedBy!.map((id) => `#${id}`).join(',')}
                  </span>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
});

TodoList.displayName = 'TodoList';

export default TodoList;
