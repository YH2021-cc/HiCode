import { exitMotion } from '../transitions';
import type { RecentProject } from '../../../shared/types';
import { Icon } from './PackageDrawing';

interface Props {
  project: RecentProject;
  onOpen: (path: string) => void;
  onRemove: (path: string) => void;
}

export default function RecentRow({ project, onOpen, onRemove }: Props) {
  return (
    <div ref={exitMotion} className="recent-entry">
      <button className="recent-open hint-button" data-tip={project.path} onClick={() => onOpen(project.path)}>
        <Icon n="folder" />
        <strong>{project.name}</strong>
        <span>{project.deviceId.split('/').pop()}</span>
        <small>{new Date(project.modified).toLocaleDateString()}</small>
      </button>
      <button className="recent-remove hint-button" data-tip="从最近项目移除" aria-label={'移除最近项目 ' + project.name}
        onClick={() => onRemove(project.path)}>
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
          <path d="M4 6h16M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7m4-7v7" />
        </svg>
      </button>
    </div>
  );
}
