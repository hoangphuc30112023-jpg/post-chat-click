import { Component, type ErrorInfo, type ReactNode } from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';

interface Props {
  children: ReactNode;
  resetKey?: string;
}

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends Component<Props, State> {
  state: State = { hasError: false, message: '' };

  static getDerivedStateFromError(error: Error): State {
    return { hasError: true, message: error?.message || 'Đã xảy ra lỗi hiển thị.' };
  }

  componentDidUpdate(prevProps: Props) {
    if (this.state.hasError && prevProps.resetKey !== this.props.resetKey) {
      this.setState({ hasError: false, message: '' });
    }
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('[UI ErrorBoundary]', error, info);
  }

  render() {
    if (this.state.hasError) {
      const isChunkError = /dynamically imported module|Loading chunk|Importing a module script/i.test(this.state.message);
      return (
        <div
          className="card"
          style={{
            maxWidth: 480,
            margin: '40px auto',
            textAlign: 'center',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            gap: 12,
            padding: 24,
          }}
        >
          <AlertTriangle size={32} color="#f59e0b" />
          <div style={{ fontWeight: 700, fontSize: 16 }}>
            {isChunkError ? 'Ứng dụng vừa có bản cập nhật mới' : 'Mục này vừa gặp sự cố nhỏ'}
          </div>
          <div style={{ fontSize: 13, color: 'var(--text-secondary)' }}>
            {isChunkError
              ? 'Vui lòng tải lại trang để đồng bộ phiên bản mới nhất.'
              : 'Bạn có thể bấm thử lại hoặc chuyển sang tab khác mà không mất dữ liệu.'}
          </div>
          <button
            className="btn"
            onClick={() => {
              if (isChunkError) {
                window.location.reload();
              } else {
                this.setState({ hasError: false, message: '' });
              }
            }}
          >
            <RotateCcw size={14} /> {isChunkError ? 'Tải lại trang' : 'Thử lại ngay'}
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}
