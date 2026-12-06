interface Props {
  theme: 'dark' | 'light';
  onToggle: (theme: 'dark' | 'light') => void;
}

export default function ThemeToggle({ theme, onToggle }: Props) {
  const next = theme === 'dark' ? 'light' : 'dark';
  return (
    <button
      className="icon-btn"
      data-tip={theme === 'dark' ? '切换到浅色主题' : '切换到深色主题'}
      aria-label="切换主题"
      onClick={() => onToggle(next)}
    >
      {theme === 'dark' ? '☀' : '☾'}
    </button>
  );
}
