import { Component } from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';
import { Button } from './Button';

export class ErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, errorMessage: '' };
  }

  static getDerivedStateFromError(error) {
    return {
      hasError: true,
      errorMessage: error?.message || 'অপ্রত্যাশিত একটি ত্রুটি ঘটেছে।',
    };
  }

  componentDidCatch(error, errorInfo) {
    if (import.meta.env.DEV) {
      console.error('UI ErrorBoundary caught an error:', error, errorInfo);
    }
  }

  handleReset = () => {
    this.setState({ hasError: false, errorMessage: '' });
  };

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-[60vh] flex items-center justify-center p-6">
          <div className="card-surface max-w-md w-full p-8 text-center space-y-4">
            <div className="mx-auto h-12 w-12 rounded-2xl bg-danger/10 text-danger flex items-center justify-center">
              <AlertTriangle className="h-6 w-6" aria-hidden="true" />
            </div>
            <h2 className="text-xl font-semibold text-ink">কিছু একটা সমস্যা হয়েছে</h2>
            <p className="text-sm text-ink-muted">{this.state.errorMessage}</p>
            <div className="flex items-center justify-center gap-3 pt-2">
              <Button variant="primary" onClick={this.handleReset}>
                <RotateCcw className="h-4 w-4" />
                আবার চেষ্টা করুন
              </Button>
            </div>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
