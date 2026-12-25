import { memo } from 'react';
import type { TFunction } from 'i18next';

export interface HistoryFiltersProps {
  inputValue: string;
  onInputChange: (e: React.ChangeEvent<HTMLInputElement>) => void;
  t: TFunction;
}

export const HistoryFilters = memo(({ inputValue, onInputChange, t }: HistoryFiltersProps) => {
  return (
    <div className="history-search-container">
      <span className="codicon codicon-search history-search-icon" aria-hidden="true"></span>
      <input
        type="text"
        className="history-search-input"
        placeholder={t('history.searchPlaceholder')}
        value={inputValue}
        onChange={onInputChange}
      />
    </div>
  );
});

HistoryFilters.displayName = 'HistoryFilters';
