import React from 'react';

interface Props {
  children: React.ReactNode;
}

interface State {
  error: Error | null;
}

export default class ErrorBoundary extends React.Component<Props, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo) {
    console.error('[mgcode-render]', error, info.componentStack);
  }

  render() {
    if (this.state.error) {
      return (
        <div className="crash-screen">
          <h1>界面渲染出错</h1>
          <p>操作触发了前端异常，已拦截，没有丢失工程数据。</p>
          <pre>{this.state.error.message}</pre>
          <button className="btn primary" onClick={() => window.location.reload()}>
            重新加载界面
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}
