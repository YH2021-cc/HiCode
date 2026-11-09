import { useEffect, useMemo, useState } from 'react';
import hljs from 'highlight.js/lib/core';
import c from 'highlight.js/lib/languages/c';
import type { GuiFile } from '../../../shared/types';

hljs.registerLanguage('c', c);

interface Props {
  files: GuiFile[];
}

export default function CodeView({ files }: Props) {
  const [active, setActive] = useState<string | null>(null);

  useEffect(() => {
    if (files.length === 0) return;
    if (active && files.some((f) => f.path === active)) return;
    const preferred = files.find((f) => f.path === 'Core/Src/main.c') ?? files[0];
    setActive(preferred?.path ?? null);
  }, [files, active]);

  const current = files.find((f) => f.path === active) ?? files[0];

  const html = useMemo(() => {
    if (!current) return '';
    return hljs.highlight(current.content, { language: 'c' }).value;
  }, [current]);

  if (!current) {
    return (
      <div className="empty">
        当前配置存在错误，代码预览已暂停。
        <br />
        请先在问题列表中修复配置。
      </div>
    );
  }

  return (
    <div className="code-view">
      <div className="code-tabs">
        {files.map((f) => (
          <button
            key={f.path}
            className={`code-tab ${f.path === current.path ? 'active' : ''}`}
            onClick={() => setActive(f.path)}
            title={f.path}
          >
            {f.path.split('/').pop()}
          </button>
        ))}
      </div>
      <pre className="code-pre">
        <code dangerouslySetInnerHTML={{ __html: html }} />
      </pre>
    </div>
  );
}
